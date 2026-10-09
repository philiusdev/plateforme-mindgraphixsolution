import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";

import { declencherWorkflowSite, lireResultatWorkflow } from "./github-actions.ts";

const REQUEST_ID = "123e4567-e89b-42d3-a456-426614174001";
const RESULT = {
  status: 0,
  stdout: "ok\n",
  stderr: "",
  timed_out: false,
  output_truncated: false,
  files_loaded: 2,
  network: "disabled",
  secrets_injected: false,
};

test("workflow dispatch contains no snapshot ticket or signing secret", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(init.body);
    return new Response(null, { status: 204 });
  };
  try {
    await declencherWorkflowSite({
      owner: "mgs",
      repository: "platform",
      token: "test-token",
      workflow: "site-runner.yml",
      ref: "master",
      inputs: {
        request_id: REQUEST_ID,
        command: "npm",
        args_json: JSON.stringify(["test"]),
      },
    });
    assert.deepEqual(Object.keys(requestBody).sort(), ["inputs", "ref"]);
    assert.deepEqual(Object.keys(requestBody.inputs).sort(), ["args_json", "command", "request_id"]);
    assert.equal(JSON.stringify(requestBody).includes("ticket"), false);
    assert.equal(JSON.stringify(requestBody).includes("secret"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function stubFetch(
  archiveUrl,
  files = { "mgs-site-runner-result.json": strToU8(JSON.stringify(RESULT)) },
  archive = zipSync(files),
) {
  const urls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    if (url.pathname.endsWith("/actions/runs/7/artifacts")) {
      return Response.json({
        artifacts: [{
          name: `mgs-site-runner-${REQUEST_ID}`,
          expired: false,
          archive_download_url: archiveUrl,
        }],
      });
    }
    if (url.href === archiveUrl) return new Response(archive);
    throw new Error(`Unexpected request ${url}`);
  };
  return {
    urls,
    restore: () => { globalThis.fetch = originalFetch; },
  };
}

test("workflow result reads only the expected bounded artifact", async () => {
  const archiveUrl = "https://api.github.com/repos/mgs/platform/actions/artifacts/9/zip";
  const stub = stubFetch(archiveUrl);
  try {
    const result = await lireResultatWorkflow({
      owner: "mgs",
      repository: "platform",
      token: "test-token",
      runId: 7,
      requestId: REQUEST_ID,
    });
    assert.deepEqual(result, RESULT);
    assert.equal(stub.urls.length, 2);
  } finally {
    stub.restore();
  }
});

test("workflow result rejects artifact URLs outside GitHub's API", async () => {
  const stub = stubFetch("https://attacker.example/result.zip");
  try {
    await assert.rejects(lireResultatWorkflow({
      owner: "mgs",
      repository: "platform",
      token: "test-token",
      runId: 7,
      requestId: REQUEST_ID,
    }), /pas autorisee/);
    assert.equal(stub.urls.length, 1);
  } finally {
    stub.restore();
  }
});

test("workflow result rejects ZIP bombs and unexpected files before extraction", async () => {
  const validArchive = zipSync({
    "mgs-site-runner-result.json": strToU8(JSON.stringify(RESULT)),
  });
  const centralDirectory = Buffer.from(validArchive).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.notEqual(centralDirectory, -1);
  const oversizedArchive = Uint8Array.from(validArchive);
  new DataView(oversizedArchive.buffer).setUint32(centralDirectory + 24, 2 * 1024 * 1024, true);

  const oversized = stubFetch(
    "https://api.github.com/repos/mgs/platform/actions/artifacts/9/zip",
    undefined,
    oversizedArchive,
  );
  try {
    await assert.rejects(lireResultatWorkflow({
      owner: "mgs",
      repository: "platform",
      token: "test-token",
      runId: 7,
      requestId: REQUEST_ID,
    }), /archive de resultat .* invalide/);
  } finally {
    oversized.restore();
  }

  const unexpected = stubFetch(
    "https://api.github.com/repos/mgs/platform/actions/artifacts/9/zip",
    {
      "mgs-site-runner-result.json": strToU8(JSON.stringify(RESULT)),
      "untrusted.txt": strToU8("unexpected"),
    },
  );
  try {
    await assert.rejects(lireResultatWorkflow({
      owner: "mgs",
      repository: "platform",
      token: "test-token",
      runId: 7,
      requestId: REQUEST_ID,
    }), /archive de resultat .* invalide/);
  } finally {
    unexpected.restore();
  }
});
