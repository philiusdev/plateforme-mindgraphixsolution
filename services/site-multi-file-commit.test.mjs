import assert from "node:assert/strict";
import test from "node:test";

import {
  creerEntreesArbreCommit,
  verifierFichiersCommit,
} from "./site-multi-file-commit.ts";

test("grouped commits accept ten unique regular source files within the total size bound", () => {
  const files = Array.from({ length: 10 }, (_, index) => ({
    path: `src/file-${index}.ts`,
    content: "x".repeat(10 * 1024),
    sha: `${index}`.repeat(40),
  }));
  assert.deepEqual(verifierFichiersCommit(files), {
    valid: true,
    totalBytes: 100 * 1024,
  });
});

test("grouped commits reject empty, excessive, duplicated, traversal, and conflicting paths", () => {
  assert.equal(verifierFichiersCommit([]).valid, false);
  assert.deepEqual(verifierFichiersCommit([
    { path: "src/no-sha.ts", content: "code", sha: null },
  ]), { valid: true, totalBytes: 4 });
  assert.equal(verifierFichiersCommit(Array.from({ length: 11 }, (_, index) => ({
    path: `src/file-${index}.ts`,
    content: "code",
    sha: "a".repeat(40),
  }))).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/app.ts", content: "one", sha: "a".repeat(40) },
    { path: "src/app.ts", content: "two", sha: "b".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "../outside.ts", content: "code", sha: "a".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/widget", content: "file", sha: "a".repeat(40) },
    { path: "src/widget/main.ts", content: "child", sha: "b".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/widget", content: "file", sha: "a".repeat(40) },
    { path: "src/widget!", content: "sibling", sha: "b".repeat(40) },
    { path: "src/widget/main.ts", content: "child", sha: "c".repeat(40) },
  ]).valid, false);
});

test("grouped commits reject sensitive, oversized, binary, and secret-like files", () => {
  assert.equal(verifierFichiersCommit([
    { path: ".env.production", content: "value", sha: "a".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/large.ts", content: "x".repeat(512 * 1024 + 1), sha: "a".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/binary.ts", content: "a\0b", sha: "a".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/config.ts", content: 'const token = "ghp_123456789012345678901234567890123456";', sha: "a".repeat(40) },
  ]).valid, false);
  assert.equal(verifierFichiersCommit([
    { path: "src/one.ts", content: "x".repeat(256 * 1024), sha: "a".repeat(40) },
    { path: "src/two.ts", content: "x".repeat(256 * 1024 + 1), sha: "b".repeat(40) },
  ]).valid, false);
});

test("git tree entries only write regular files with their supplied contents", () => {
  assert.deepEqual(creerEntreesArbreCommit([
    { path: "src/app.ts", content: "export {};", sha: "a".repeat(40) },
  ]), [{
    path: "src/app.ts",
    mode: "100644",
    type: "blob",
    content: "export {};",
  }]);
});
