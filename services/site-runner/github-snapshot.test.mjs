import assert from "node:assert/strict";
import test from "node:test";

import { GitHubSnapshotError, chargerSnapshotGitHub } from "./github-snapshot.ts";

const SITE_ID = "123e4567-e89b-42d3-a456-426614174000";
const BRANCH = `mgs/development/${SITE_ID}/test`;

function withGitHub(files, { truncated = false } = {}) {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    requests.push({ url, options });
    if (url.pathname.endsWith("/git/trees/" + encodeURIComponent(BRANCH))) {
      return Response.json({
        truncated,
        tree: files.map((file, index) => ({
          path: file.path,
          type: "blob",
          size: Buffer.byteLength(file.content),
          sha: `blob-${index}`,
        })),
      });
    }
    const match = url.pathname.match(/\/git\/blobs\/blob-(\d+)$/);
    if (match) {
      const file = files[Number(match[1])];
      return Response.json({
        encoding: "base64",
        content: Buffer.from(file.content).toString("base64"),
      });
    }
    throw new Error(`Unexpected GitHub URL ${url}`);
  };
  return {
    requests,
    restore: () => { globalThis.fetch = originalFetch; },
  };
}

test("GitHub snapshot loads only safe, bounded UTF-8 source", async () => {
  const stub = withGitHub([
    { path: "package.json", content: '{"scripts":{"test":"node test.js"}}' },
    { path: "src/test.js", content: "console.log('ok')" },
  ]);
  try {
    const files = await chargerSnapshotGitHub({
      owner: "mgs",
      repository: "site",
      branch: BRANCH,
      token: "github-read-token",
    });
    assert.deepEqual(files, [
      { path: "package.json", content: '{"scripts":{"test":"node test.js"}}' },
      { path: "src/test.js", content: "console.log('ok')" },
    ]);
    assert.ok(stub.requests.every(({ url }) => url.origin === "https://api.github.com"));
    assert.ok(stub.requests.every(({ options }) =>
      options.headers.Authorization === "Bearer github-read-token",
    ));
  } finally {
    stub.restore();
  }
});

test("GitHub snapshot omits .env.example without requesting its contents", async () => {
  const stub = withGitHub([
    { path: ".env.example", content: "TOKEN=example-placeholder" },
    { path: "package.json", content: '{"scripts":{"test":"node test.js"}}' },
  ]);
  try {
    const files = await chargerSnapshotGitHub({
      owner: "mgs",
      repository: "site",
      branch: BRANCH,
      token: "github-read-token",
    });
    assert.deepEqual(files, [
      { path: "package.json", content: '{"scripts":{"test":"node test.js"}}' },
    ]);
    assert.equal(stub.requests.length, 2);
    assert.equal(stub.requests.some(({ url }) => url.pathname.endsWith("/git/blobs/blob-0")), false);
  } finally {
    stub.restore();
  }
});

test("GitHub snapshot refuses sensitive paths before requesting blobs", async () => {
  const stub = withGitHub([{ path: ".env.production", content: "TOKEN=hidden" }]);
  try {
    await assert.rejects(
      chargerSnapshotGitHub({
        owner: "mgs",
        repository: "site",
        branch: BRANCH,
        token: "token",
      }),
      (error) => error instanceof GitHubSnapshotError && error.status === 409,
    );
    assert.equal(stub.requests.length, 1);
  } finally {
    stub.restore();
  }
});

test("GitHub snapshot refuses probable secrets in source", async () => {
  const stub = withGitHub([{
    path: "src/config.ts",
    content: 'STRIPE_SECRET_KEY = "sk_test_0123456789abcdef"',
  }]);
  try {
    await assert.rejects(
      chargerSnapshotGitHub({
        owner: "mgs",
        repository: "site",
        branch: BRANCH,
        token: "token",
      }),
      (error) => error instanceof GitHubSnapshotError && /secret probable/.test(error.message),
    );
  } finally {
    stub.restore();
  }
});

test("GitHub snapshot rejects incomplete or excessive trees", async () => {
  const truncated = withGitHub([], { truncated: true });
  try {
    await assert.rejects(
      chargerSnapshotGitHub({
        owner: "mgs",
        repository: "site",
        branch: BRANCH,
        token: "token",
      }),
      (error) => error instanceof GitHubSnapshotError && error.status === 409,
    );
  } finally {
    truncated.restore();
  }

  const oversized = withGitHub([{ path: "large.txt", content: "x".repeat(512 * 1024 + 1) }]);
  try {
    await assert.rejects(
      chargerSnapshotGitHub({
        owner: "mgs",
        repository: "site",
        branch: BRANCH,
        token: "token",
      }),
      (error) => error instanceof GitHubSnapshotError && error.status === 409,
    );
    assert.equal(oversized.requests.length, 1);
  } finally {
    oversized.restore();
  }
});
