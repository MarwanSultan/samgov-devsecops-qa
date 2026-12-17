import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { recordStage } from "./record-stage.mjs";

export async function runStage({
  id,
  name,
  command,
  args = [],
  workspace = process.cwd(),
  runner = spawnSync,
  clock = Date.now,
  environment = process.env
}) {
  if (!/^[a-z0-9-]+$/.test(id ?? "") || !name || !command) {
    throw new Error("Stage id, name, and command are required");
  }

  const started = clock();
  let result;
  let executionError;
  try {
    result = runner(command, args, { stdio: "inherit", env: environment });
    executionError = result.error;
  } catch (error) {
    executionError = error;
  }
  const completed = clock();
  const status = executionError
    ? "FAILURE"
    : result.status === 0
      ? "SUCCESS"
      : result.signal
        ? "ABORTED"
        : "FAILURE";
  const record = await recordStage({
    id,
    name,
    status,
    startedAt: started,
    completedAt: completed,
    workspace
  });

  if (executionError) throw executionError;
  return { ...record, exitCode: result.status ?? 1 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [id, name, command, ...args] = process.argv.slice(2);
  const result = await runStage({ id, name, command, args });
  process.exitCode = result.exitCode;
}
