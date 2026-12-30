import { createHash, randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
const photon = httpServer((req, res) => {
  if (req.url === "/route") {
    res.end(
      JSON.stringify({
        trip: { legs: [{ shape: "??AA" }], summary: { length: 2, time: 480 } },
      }),
    );
    return;
  }
  const q = new URL(req.url, "http://localhost").searchParams.get("q");
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      features:
        q === "湖滨"
          ? [
              {
                geometry: { coordinates: [120.16, 30.26] },
                properties: {
                  name: "湖滨",
                  city: "杭州",
                  osm_type: "N",
                  osm_id: 123,
                },
              },
            ]
          : [],
    }),
  );
}).listen(0, "127.0.0.1");
await once(photon, "listening");
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = String(listener.address().port);
listener.close();
const cwd = "apps/worker",
  bin = "node_modules/wrangler/bin/wrangler.js";
const state = mkdtempSync(join(tmpdir(), "luma-integration-"));
process.env.LUMA_TEST_STATE = state;
const common = ["--local", "--persist-to", state];
process.env.LUMA_TEST_KEY = randomBytes(32).toString("base64url");
process.env.LUMA_TEST_URL = "http://127.0.0.1:" + port;
let worker;
try {
  if (process.env.LUMA_CASE === "legacy") {
    const execute = (...args) =>
      execFileSync(
        process.execPath,
        [bin, "d1", "execute", "DB", ...common, ...args],
        { cwd, stdio: "pipe" },
      );
    process.env.LUMA_TEST_LEGACY = randomBytes(32).toString("hex");
    const hash = createHash("sha256")
      .update(JSON.stringify(process.env.LUMA_TEST_LEGACY))
      .digest("hex");
    execute("--file", "migrations/0001_control.sql");
    execute("--file", "migrations/0002_activity.sql");
    execute(
      "--command",
      "INSERT INTO sessions VALUES ('old',9999999999999); INSERT INTO api_tokens(hash,created) VALUES('" +
        hash +
        "',1);",
    );
    execute("--file", "migrations/0003_accounts.sql");
    execute("--file", "migrations/0004_scopes.sql");
    execute("--file", "migrations/0005_keys_and_accent.sql");
    execute("--file", "migrations/0006_change_groups.sql");
    execute("--file", "migrations/0007_identity.sql");
    execute("--file", "migrations/0008_account_security.sql");
  } else
    execFileSync(
      process.execPath,
      [bin, "d1", "migrations", "apply", "DB", ...common],
      { cwd, stdio: "pipe" },
    );
  const federation = process.env.LUMA_CASE === "federation";
  let fixture = [];
  if (federation) {
    const { generateKeyPairSync } = await import("node:crypto");
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = {
      ...pair.publicKey.export({ format: "jwk" }),
      alg: "RS256",
      kid: "fixture",
      use: "sig",
    };
    globalThis.fixtureKey = pair.privateKey;
    fixture = [
      "../../integration/account-worker.mjs",
      "--config",
      "wrangler.jsonc",
      "--var",
      "GOOGLE_CLIENT_ID:local-tests.invalid",
      "--var",
      "LOCAL_TEST_JWK:" + Buffer.from(JSON.stringify(jwk)).toString("base64"),
    ];
  }
  worker = spawn(
    process.execPath,
    [
      bin,
      "dev",
      ...fixture,
      ...common,
      "--port",
      port,
      "--var",
      "LUMA_WEBHOOK_URL:disabled",
      "--var",
      "LUMA_VALHALLA_URL:http://127.0.0.1:" + photon.address().port + "/route",
      "--var",
      "LUMA_PHOTON_URL:http://127.0.0.1:" + photon.address().port + "/api/",
      "--var",
      "LUMA_TOKEN_KEY:" + randomBytes(32).toString("hex"),
      "--var",
      "BETTER_AUTH_SECRET:" + randomBytes(36).toString("hex"),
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
  if (federation) await import("./federation.mjs");
  else if (process.env.LUMA_CASE === "workspace-login") await import("./workspace-login.mjs");
  else if (process.env.LUMA_CASE === "account-browser")
    await import("./account-browser.mjs");
  else if (process.env.LUMA_CASE === "identity") await import("./identity.mjs");
  else if (process.env.LUMA_CASE === "coverage") await import("./coverage.mjs");
  else if (process.env.LUMA_CASE === "clipper")
    await import("./web-clipper.mjs");
  else if (process.env.LUMA_CASE) await import("./accounts.mjs");
  else await import("./cloud.mjs");
} finally {
  photon.close();
  if (worker && worker.exitCode === null) {
    worker.kill();
    await once(worker, "exit");
  }
  rmSync(state, { recursive: true, force: true });
}
