import path from "node:path";
import { pathToFileURL } from "node:url";

const repositoryPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const allowedStates = new Set(["error", "failure", "pending", "success"]);

export async function publishGithubStatus({
  env = process.env,
  fetchImpl = fetch
} = {}) {
  const token = env.GITHUB_TOKEN;
  const repository = env.GITHUB_REPOSITORY;
  const sha = env.GITHUB_SHA;
  const state = env.GITHUB_STATUS_STATE;
  const context = env.GITHUB_STATUS_CONTEXT;
  const targetUrl = env.GITHUB_STATUS_TARGET_URL;
  const description = env.GITHUB_STATUS_DESCRIPTION;

  if (!token) throw new Error("GITHUB_TOKEN is required");
  if (!repositoryPattern.test(repository ?? "")) {
    throw new Error("GITHUB_REPOSITORY must be in owner/repository format");
  }
  if (!/^[a-f0-9]{40,64}$/i.test(sha ?? "")) {
    throw new Error("GITHUB_SHA must be a full commit SHA");
  }
  if (!allowedStates.has(state)) throw new Error("GITHUB_STATUS_STATE is invalid");
  if (!context || context.length > 100) throw new Error("GITHUB_STATUS_CONTEXT is invalid");
  if (!targetUrl || !description || description.length > 140) {
    throw new Error("GitHub status target URL or description is invalid");
  }

  const response = await fetchImpl(
    `https://api.github.com/repos/${repository}/statuses/${sha}`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      body: JSON.stringify({
        state,
        context,
        target_url: targetUrl,
        description
      })
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub commit status request failed with HTTP ${response.status}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await publishGithubStatus();
}
