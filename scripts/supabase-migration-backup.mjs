import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDir, "..");
const defaultBackupDir = resolve(homedir(), ".local", "state", "mgs-supabase-backups");
const allowedSslModes = new Set(["require", "verify-ca", "verify-full"]);
const maxStderrLength = 8_000;

export function parseSupabaseDatabaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("SUPABASE_DB_URL doit être une URL PostgreSQL valide.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("SUPABASE_DB_URL doit utiliser le protocole postgres:// ou postgresql://.");
  }

  const credentials = {
    host: url.hostname,
    port: url.port || "5432",
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    sslMode: url.searchParams.get("sslmode") || "require",
    sslRootCert: url.searchParams.get("sslrootcert") || "",
    options: url.searchParams.get("options") || "",
  };

  if (!credentials.host || !credentials.username || !credentials.password || !credentials.database) {
    throw new Error("SUPABASE_DB_URL doit contenir l'hôte, l'utilisateur, le mot de passe et la base.");
  }
  if (!allowedSslModes.has(credentials.sslMode)) {
    throw new Error("SSL est obligatoire : utilisez sslmode=require, verify-ca ou verify-full.");
  }
  if (credentials.port === "6543") {
    throw new Error("Le port 6543 correspond au pooler transaction Supabase, incompatible avec pg_dump. Utilisez l'URL directe ou un pooler en mode session.");
  }
  for (const field of Object.values(credentials)) {
    if (/[\r\n]/.test(field)) {
      throw new Error("SUPABASE_DB_URL contient un caractère de contrôle non pris en charge.");
    }
  }

  return credentials;
}

export function escapePgpassField(value) {
  if (/[\r\n]/.test(value)) {
    throw new Error("Les champs du fichier pgpass ne peuvent pas contenir de retours à la ligne.");
  }
  return value.replaceAll("\\", "\\\\").replaceAll(":", "\\:");
}

export function isWithinDirectory(parent, candidate) {
  const relativePath = relative(resolve(parent), resolve(candidate));
  return relativePath === "" || (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
}

function runCommand(command, args, options = {}) {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(command, args, {
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (options.captureStdout) stdout = `${stdout}${chunk}`.slice(-maxStderrLength);
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-maxStderrLength);
    });
    child.once("error", (error) => {
      if (error.code === "ENOENT") {
        rejectCommand(new Error(`${command} est introuvable. Installez les outils PostgreSQL client et réessayez.`));
      } else {
        rejectCommand(new Error(`Impossible de lancer ${command}: ${error.message}`));
      }
    });
    child.once("close", (code) => {
      if (code === 0) {
        resolveCommand((options.captureStdout ? stdout : stderr).trim());
      } else {
        rejectCommand(new Error(`${command} a échoué (code ${code ?? "inconnu"}).${stderr.trim() ? ` Détail: ${stderr.trim()}` : ""}`));
      }
    });
  });
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  const { createReadStream } = await import("node:fs");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

async function prepareBackupDirectory(requestedDir) {
  const outputDir = resolve(requestedDir);
  if (isWithinDirectory(repositoryRoot, outputDir)) {
    throw new Error("Le dossier de sauvegarde doit être situé hors du dépôt.");
  }

  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  const actualDir = await realpath(outputDir);
  if (isWithinDirectory(repositoryRoot, actualDir)) {
    throw new Error("Le dossier de sauvegarde résout vers le dépôt; choisissez un dossier externe.");
  }
  const info = await stat(actualDir);
  if (!info.isDirectory()) {
    throw new Error("Le chemin de sauvegarde doit être un dossier.");
  }
  if ((info.mode & 0o077) !== 0) {
    throw new Error("Le dossier de sauvegarde doit être privé (permissions 700). Créez un dossier dédié puis relancez.");
  }

  return actualDir;
}

function childEnvironment(credentials, pgpassPath) {
  const env = { ...process.env, PGPASSFILE: pgpassPath, PGSSLMODE: credentials.sslMode };
  delete env.SUPABASE_DB_URL;
  delete env.MGS_SUPABASE_BACKUP_DIR;
  delete env.PGPASSWORD;
  if (credentials.sslRootCert) env.PGSSLROOTCERT = credentials.sslRootCert;
  if (credentials.options) env.PGOPTIONS = credentials.options;
  return env;
}

function utilityEnvironmentWithoutCredentials() {
  const env = { ...process.env };
  delete env.SUPABASE_DB_URL;
  delete env.MGS_SUPABASE_BACKUP_DIR;
  delete env.PGPASSWORD;
  delete env.PGPASSFILE;
  return env;
}

async function writePgpass(credentials, pgpassPath) {
  const line = [
    credentials.host,
    credentials.port,
    credentials.database,
    credentials.username,
    credentials.password,
  ].map(escapePgpassField).join(":");
  await writeFile(pgpassPath, `${line}\n`, { mode: 0o600, flag: "wx" });
  await chmod(pgpassPath, 0o600);
}

async function checkArchive(archivePath, env) {
  await runCommand("pg_restore", ["--list", archivePath], { env });
}

async function createBackup() {
  const connectionUrl = process.env.SUPABASE_DB_URL;
  if (!connectionUrl) {
    throw new Error("Définissez SUPABASE_DB_URL dans l'environnement avant de lancer la sauvegarde. Sa valeur ne sera pas affichée.");
  }
  const credentials = parseSupabaseDatabaseUrl(connectionUrl);
  const backupDir = await prepareBackupDirectory(process.env.MGS_SUPABASE_BACKUP_DIR || defaultBackupDir);
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const suffix = randomBytes(4).toString("hex");
  const archiveName = `supabase-${stamp}-${suffix}.dump`;
  const archivePath = resolve(backupDir, archiveName);
  const partialPath = `${archivePath}.partial`;
  const manifestPath = `${archivePath}.manifest.json`;
  const partialManifestPath = `${manifestPath}.partial`;
  const tempDir = await mkdtemp(resolve(tmpdir(), "mgs-pgpass-"));
  const pgpassPath = resolve(tempDir, "pgpass");
  let published = false;

  try {
    process.umask(0o077);
    await writePgpass(credentials, pgpassPath);
    const env = childEnvironment(credentials, pgpassPath);
    const version = await runCommand("pg_dump", ["--version"], { env, captureStdout: true });
    await runCommand("pg_dump", [
      "--format=custom",
      "--no-owner",
      "--file",
      partialPath,
      "--host",
      credentials.host,
      "--port",
      credentials.port,
      "--username",
      credentials.username,
      "--dbname",
      credentials.database,
    ], { env });
    await chmod(partialPath, 0o600);
    await checkArchive(partialPath, env);

    const fileInfo = await stat(partialPath);
    if (fileInfo.size === 0) {
      throw new Error("pg_dump a produit une archive vide; aucune sauvegarde n'a été publiée.");
    }
    const manifest = {
      format: "postgresql-custom",
      format_version: 1,
      created_at: new Date().toISOString(),
      archive: archiveName,
      size_bytes: fileInfo.size,
      sha256: await sha256File(partialPath),
      pg_dump_version: version,
      notes: [
        "Archive PostgreSQL uniquement; les octets Supabase Storage et les secrets/configurations de projet doivent être exportés séparément.",
        "Les propriétaires PostgreSQL sont omis; les ACL et politiques RLS sont conservées. Les rôles PostgreSQL globaux ne sont pas inclus.",
      ],
    };
    await writeFile(partialManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    await chmod(partialManifestPath, 0o600);
    await rename(partialPath, archivePath);
    await rename(partialManifestPath, manifestPath);
    published = true;

    console.log(`Sauvegarde vérifiée : ${archivePath}`);
    console.log(`Manifeste SHA-256 : ${manifest.sha256}`);
  } finally {
    if (!published) {
      await rm(partialPath, { force: true });
      await rm(partialManifestPath, { force: true });
      await rm(archivePath, { force: true });
      await rm(manifestPath, { force: true });
    }
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function verifyBackup(archiveArgument) {
  if (!archiveArgument) {
    throw new Error("Usage : npm run supabase:backup:verify -- /chemin/vers/archive.dump");
  }
  const archivePath = resolve(archiveArgument);
  const archiveInfo = await lstat(archivePath);
  if (!archiveInfo.isFile()) {
    throw new Error("Le chemin d'archive doit désigner un fichier ordinaire, pas un lien symbolique.");
  }
  await checkArchive(archivePath, utilityEnvironmentWithoutCredentials());

  const digest = await sha256File(archivePath);
  const manifestPath = `${archivePath}.manifest.json`;
  let manifestStatus = "manifeste absent";
  try {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (manifest.archive !== basename(archivePath) || manifest.size_bytes !== archiveInfo.size || manifest.sha256 !== digest) {
      throw new Error("Le manifeste ne correspond pas à cette archive (taille ou SHA-256 différent).");
    }
    manifestStatus = "manifeste et SHA-256 conformes";
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  console.log(`Archive PostgreSQL lisible par pg_restore : ${archivePath}`);
  console.log(`SHA-256 : ${digest} (${manifestStatus})`);
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === "backup") {
    await createBackup();
  } else if (action === "verify") {
    await verifyBackup(args[0]);
  } else {
    throw new Error("Usage : node scripts/supabase-migration-backup.mjs <backup|verify> [archive.dump]");
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (fileURLToPath(import.meta.url) === invokedPath) {
  main().catch((error) => {
    console.error(`Échec : ${error.message}`);
    process.exitCode = 1;
  });
}
