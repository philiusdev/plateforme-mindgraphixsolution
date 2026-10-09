import assert from "node:assert/strict";
import test from "node:test";

import { optionsDockerRootlessValides } from "./docker-daemon.mjs";

test("le daemon est rootless uniquement si Docker le declare explicitement", () => {
  assert.equal(optionsDockerRootlessValides('["name=seccomp,profile=builtin","name=rootless"]'), true);
  assert.equal(optionsDockerRootlessValides('["name=rootless,uid=1000"]'), true);
  assert.equal(optionsDockerRootlessValides('["name=seccomp,profile=builtin","name=cgroupns"]'), false);
  assert.equal(optionsDockerRootlessValides('["name=not-rootless"]'), false);
  assert.equal(optionsDockerRootlessValides("not-json"), false);
});
