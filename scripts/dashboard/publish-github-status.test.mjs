import assert from "node:assert/strict";
import test from "node:test";
import { publishGithubStatus } from "./publish-github-status.mjs";

const statusEnvironment = {
  GITHUB_TOKEN: "test-token",
  GITHUB_REPOSITORY: "MarwanSultan/samgov-devsecops-qa",
  GITHUB_SHA: "a".repeat(40),
  GITHUB_STATUS_STATE: "success",
  GITHUB_STATUS_CONTEXT: "jenkins/samgov-devsecops-qa",
  GITHUB_STATUS_TARGET_URL: "https://jenkins.example/job/sam/42/",
  GITHUB_STATUS_DESCRIPTION: "Tests and quality gates passed"
};

test("publishes the status for the selected GitHub commit without exposing the token", async () => {
  let requestUrl;
  let requestOptions;

  await publishGithubStatus({
    env: statusEnvironment,
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return { ok: true, status: 201 };
    }
  });

  assert.equal(
    requestUrl,
    `https://api.github.com/repos/${statusEnvironment.GITHUB_REPOSITORY}/statuses/${statusEnvironment.GITHUB_SHA}`
  );
  assert.equal(requestOptions.headers.Authorization, "Bearer test-token");
  assert.equal(requestOptions.headers["X-GitHub-Api-Version"], "2022-11-28");
  assert.deepEqual(JSON.parse(requestOptions.body), {
    state: "success",
    context: "jenkins/samgov-devsecops-qa",
    target_url: statusEnvironment.GITHUB_STATUS_TARGET_URL,
    description: "Tests and quality gates passed"
  });
});

test("rejects malformed commit identifiers and reports API failures without response bodies", async () => {
  await assert.rejects(
    publishGithubStatus({
      env: { ...statusEnvironment, GITHUB_SHA: "not-a-sha" },
      fetchImpl: async () => ({ ok: true, status: 201 })
    }),
    /GITHUB_SHA must be a full commit SHA/
  );

  await assert.rejects(
    publishGithubStatus({
      env: statusEnvironment,
      fetchImpl: async () => ({ ok: false, status: 403, text: async () => "sensitive response" })
    }),
    (error) => {
      assert.equal(error.message, "GitHub commit status request failed with HTTP 403");
      assert.equal(error.message.includes("sensitive response"), false);
      assert.equal(error.message.includes("test-token"), false);
      return true;
    }
  );
});
