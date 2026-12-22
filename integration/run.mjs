import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:net";
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = String(listener.address().port);
listener.close();
const cwd = "apps/worker",
  bin = "node_modules/wrangler/bin/wrangler.js";
const state = mkdtempSync(join(tmpdir(), "luma-integration-"));
const common = ["--local", "--persist-to", state];
process.env.LUMA_TEST_KEY = randomBytes(32).toString("base64url");
process.env.LUMA_TEST_URL = "http://127.0.0.1:" + port;
let worker;
try {
  execFileSync(
    process.execPath,
    [bin, "d1", "migrations", "apply", "DB", ...common],
    { cwd, stdio: "pipe" },
  );
  worker = spawn(
    process.execPath,
    [
      bin,
      "dev",
      ...common,
      "--port",
      port,
      "--var",
      "OWNER_KEY:" + process.env.LUMA_TEST_KEY,
    ],
    { cwd, stdio: ["ignore", "ignore", "pipe"] },
  );
  worker.stderr.on("data", (d) =>
    process.stderr.write(
      d.toString().replaceAll(process.env.LUMA_TEST_KEY, "[hidden]"),
    ),
  );
  for (let n = 0; n < 120; n++) {
    if (
      await fetch(process.env.LUMA_TEST_URL + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    if (worker.exitCode !== null || n === 119)
      throw Error("本地 Worker 启动失败");
    await sleep(250);
  }
  await import("./cloud.mjs");
} finally {
  if (worker && worker.exitCode === null) {
    worker.kill();
    await once(worker, "exit");
  }
  rmSync(state, { recursive: true, force: true });
}
