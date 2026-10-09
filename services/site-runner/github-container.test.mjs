import assert from "node:assert/strict";
import test from "node:test";

import { construireArgumentsConteneur } from "./github-container.mjs";

const request = {
  requestId: "123e4567-e89b-42d3-a456-426614174001",
  workspace: "/tmp/mgs-site-test",
  command: "node",
  args: ["--version"],
};

test("project Docker arguments enforce a networkless resource-limited sandbox", () => {
  const args = construireArgumentsConteneur(request);
  const joined = args.join(" ");

  for (const restriction of [
    "--network=none",
    "--memory=768m",
    "--memory-swap=768m",
    "--cpus=1",
    "--pids-limit=64",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--user=1000:1000",
  ]) assert.ok(args.includes(restriction), `missing ${restriction}`);
  assert.match(joined, /type=bind,src=\/tmp\/mgs-site-test,dst=\/workspace\/project/);
  assert.doesNotMatch(joined, /docker\.sock|--privileged|--network=host/);
  assert.deepEqual(args.slice(-2), ["node", "--version"]);
});

test("project Docker arguments reject invalid executables and input", () => {
  assert.throws(() => construireArgumentsConteneur({ ...request, command: "sh" }), /non autorise/);
  assert.throws(() => construireArgumentsConteneur({ ...request, args: ["\0"] }), /Arguments/);
  assert.throws(() => construireArgumentsConteneur({ ...request, workspace: "relative" }), /travail/);
});
