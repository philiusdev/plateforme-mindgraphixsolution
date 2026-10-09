import { COMMANDES_AUTORISEES } from "./policy.mjs";

export function construireArgumentsConteneur({ requestId, workspace, command, args }) {
  if (typeof requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(requestId)) {
    throw new Error("Identifiant d'execution invalide.");
  }
  if (typeof workspace !== "string" || !workspace.startsWith("/")) {
    throw new Error("Espace de travail du projet invalide.");
  }
  if (!COMMANDES_AUTORISEES.has(command)) throw new Error("Programme terminal non autorise.");
  if (!Array.isArray(args) || args.length > 32 ||
      !args.every((arg) => typeof arg === "string" && arg.length <= 1_000 && !arg.includes("\0"))) {
    throw new Error("Arguments de commande invalides.");
  }

  return [
    "run", "--rm",
    "--name", `mgs-site-${requestId}`,
    "--pull=never",
    "--network=none",
    "--memory=768m",
    "--memory-swap=768m",
    "--cpus=1",
    "--pids-limit=64",
    "--ulimit", "nofile=1024:1024",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--user=1000:1000",
    "--workdir=/workspace/project",
    "--mount", `type=bind,src=${workspace},dst=/workspace/project`,
    "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777",
    "--tmpfs=/home/node:rw,noexec,nosuid,nodev,size=64m,mode=0700,uid=1000,gid=1000",
    "--env=CI=1",
    "--env=HOME=/home/node",
    "--env=NPM_CONFIG_CACHE=/tmp/npm-cache",
    "mgs-site-project-runner:22",
    command,
    ...args,
  ];
}
