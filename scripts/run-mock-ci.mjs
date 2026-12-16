import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const externalMock = process.env.MOCK_SERVER_EXTERNAL === "true";
const mockBaseUrl = externalMock ? "http://mock:4010" : "http://127.0.0.1:4010";
const playwrightCli = fileURLToPath(new URL("../node_modules/@playwright/test/cli.js", import.meta.url));

const result = spawnSync(process.execPath, [playwrightCli, "test"], {
  stdio: "inherit",
  env: {
    ...process.env,
    SAM_ENV: "mock",
    SAM_API_BASE_URL: mockBaseUrl,
    SAM_UI_BASE_URL: mockBaseUrl,
    SAM_API_KEY_MODE: "header",
    MOCK_SERVER_EXTERNAL: externalMock ? "true" : "false"
  }
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
