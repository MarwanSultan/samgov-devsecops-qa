import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runStage } from "./run-stage.mjs";

test("records elapsed time and the command outcome for a container stage", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "samgov-stage-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  let now = 1000;

  const result = await runStage({
    id: "api-tests",
    name: "API test execution",
    command: "docker",
    args: ["compose", "run"],
    workspace,
    clock: () => (now += 250),
    runner: (command, args) => {
      assert.equal(command, "docker");
      assert.deepEqual(args, ["compose", "run"]);
      return { status: 0, signal: null };
    }
  });

  const record = JSON.parse(
    await readFile(path.join(workspace, "reports/dashboard/stages/api-tests.json"), "utf8")
  );
  assert.equal(result.exitCode, 0);
  assert.equal(record.status, "SUCCESS");
  assert.equal(record.durationMs, 250);
});

test("records failed commands before returning a failing exit code", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "samgov-stage-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));

  const result = await runStage({
    id: "security-audit",
    name: "Security audit",
    command: "docker",
    workspace,
    runner: () => ({ status: 1, signal: null })
  });

  assert.equal(result.status, "FAILURE");
  assert.equal(result.exitCode, 1);
});
