import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  escapePgpassField,
  isWithinDirectory,
  parseSupabaseDatabaseUrl,
} from "../scripts/supabase-migration-backup.mjs";

test("parse les identifiants PostgreSQL sans afficher ni altérer les caractères encodés", () => {
  const parsed = parseSupabaseDatabaseUrl(
    "postgresql://db%20user:p%3Aa%5Css@db.example.test:5432/postgres?sslmode=require",
  );

  assert.deepEqual(parsed, {
    host: "db.example.test",
    port: "5432",
    username: "db user",
    password: "p:a\\ss",
    database: "postgres",
    sslMode: "require",
    sslRootCert: "",
    options: "",
  });
});

test("refuse les URLs sans TLS, les schémas non PostgreSQL et le pooler transaction", () => {
  assert.throws(() => parseSupabaseDatabaseUrl("mysql://user:pass@db.example.test/db"), /protocole/);
  assert.throws(() => parseSupabaseDatabaseUrl("postgres://user:pass@db.example.test/db?sslmode=disable"), /SSL est obligatoire/);
  assert.throws(() => parseSupabaseDatabaseUrl("postgres://user:pass@db.example.test:6543/db"), /pooler transaction/);
});

test("échappe les deux séparateurs du fichier pgpass et rejette les retours à la ligne", () => {
  assert.equal(escapePgpassField("a:b\\c"), "a\\:b\\\\c");
  assert.throws(() => escapePgpassField("secret\nmalicious"), /retours à la ligne/);
});

test("détecte le dépôt lui-même et ses sous-dossiers comme destinations interdites", () => {
  assert.equal(isWithinDirectory("/project", "/project"), true);
  assert.equal(isWithinDirectory("/project", "/project/backups"), true);
  assert.equal(isWithinDirectory("/project", "/project-backups"), false);
  assert.equal(isWithinDirectory("/project", "/safe/backups"), false);
});

test("crée et vérifie une archive avec des exécutables PostgreSQL simulés", async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), "mgs-backup-test-"));
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  const binDir = join(tempDir, "bin");
  const backupDir = join(tempDir, "backups");
  const scriptPath = fileURLToPath(new URL("../scripts/supabase-migration-backup.mjs", import.meta.url));
  await mkdir(binDir, { mode: 0o700 });
  await mkdir(backupDir, { mode: 0o700 });

  await writeFile(join(binDir, "pg_dump"), `#!/usr/bin/env node
import { existsSync, statSync, writeFileSync } from "node:fs";
if (process.env.SUPABASE_DB_URL || process.env.PGPASSWORD) process.exit(10);
if (!process.env.PGPASSFILE || !existsSync(process.env.PGPASSFILE)) process.exit(11);
if ((statSync(process.env.PGPASSFILE).mode & 0o777) !== 0o600) process.exit(12);
if (process.argv.includes("--version")) {
  console.log("pg_dump (PostgreSQL) simulated");
  process.exit(0);
}
const fileIndex = process.argv.indexOf("--file");
if (fileIndex < 0) process.exit(13);
writeFileSync(process.argv[fileIndex + 1], "simulated custom archive");
`, { mode: 0o700 });
  await writeFile(join(binDir, "pg_restore"), `#!/usr/bin/env node
import { readFileSync } from "node:fs";
if (process.env.SUPABASE_DB_URL || process.env.PGPASSWORD) process.exit(15);
const archive = process.argv.at(-1);
if (process.argv[2] !== "--list" || !readFileSync(archive, "utf8").startsWith("simulated custom archive")) process.exit(14);
`, { mode: 0o700 });
  await chmod(join(binDir, "pg_dump"), 0o700);
  await chmod(join(binDir, "pg_restore"), 0o700);

  const env = {
    ...process.env,
    PATH: `${binDir}:${process.env.PATH}`,
    SUPABASE_DB_URL: "postgresql://backup_user:backup-test-only@db.example.test:5432/postgres?sslmode=require",
    MGS_SUPABASE_BACKUP_DIR: backupDir,
  };
  const backup = spawnSync(process.execPath, [scriptPath, "backup"], { env, encoding: "utf8" });
  assert.equal(backup.status, 0, backup.stderr);
  assert.equal(backup.stdout.includes("backup-test-only"), false);

  const files = await readdir(backupDir);
  const archiveName = files.find((name) => name.endsWith(".dump"));
  assert.ok(archiveName);
  const archive = join(backupDir, archiveName);
  const manifest = JSON.parse(await readFile(`${archive}.manifest.json`, "utf8"));
  const archiveBytes = await readFile(archive);
  assert.equal(manifest.sha256, createHash("sha256").update(archiveBytes).digest("hex"));
  assert.equal(manifest.pg_dump_version, "pg_dump (PostgreSQL) simulated");
  assert.equal((await stat(archive)).mode & 0o777, 0o600);
  assert.equal((await stat(`${archive}.manifest.json`)).mode & 0o777, 0o600);

  const verify = spawnSync(process.execPath, [scriptPath, "verify", archive], { env, encoding: "utf8" });
  assert.equal(verify.status, 0, verify.stderr);
  assert.match(verify.stdout, /manifeste et SHA-256 conformes/);
});
