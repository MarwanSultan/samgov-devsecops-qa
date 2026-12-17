import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const allowedStatuses = new Set(["ABORTED", "FAILURE", "SKIPPED", "SUCCESS", "UNSTABLE"]);

export async function recordStage({
  id,
  name,
  status,
  startedAt,
  completedAt,
  workspace = process.cwd()
}) {
  if (!/^[a-z0-9-]+$/.test(id ?? "") || !name || !allowedStatuses.has(status)) {
    throw new Error("Stage id, name, or status is invalid");
  }
  if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt)) {
    throw new Error("Stage timestamps must be finite numbers");
  }

  const record = {
    id,
    name,
    status,
    durationMs: Math.max(0, completedAt - startedAt),
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date(completedAt).toISOString()
  };
  const stageDirectory = path.join(workspace, "reports", "dashboard", "stages");
  await mkdir(stageDirectory, { recursive: true });
  await writeFile(path.join(stageDirectory, `${id}.json`), `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [id, name, status, started, completed] = process.argv.slice(2);
  const startedAt = Number(started);
  const completedAt = Number(completed);
  await recordStage({ id, name, status, startedAt, completedAt });
}
