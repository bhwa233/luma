// Run from apps/worker with D1 operator credentials, during maintenance.
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
const [action, scope, raw, ...extra] = process.argv.slice(2);
if (
  !["bind", "reset"].includes(action) ||
  !["--local", "--remote"].includes(scope) ||
  process.stdin.isTTY ||
  extra.some((s) => s !== "--bind-tokens" || action !== "bind")
)
  throw Error(
    "Pipe password to node owner.mjs bind|reset --local|--remote EMAIL [--bind-tokens]",
  );
const email = z.string().trim().email().max(254).parse(raw).toLowerCase();
const password = (await text(process.stdin)).replace(/\r?\n$/, "");
if (password.length < 12 || password.length > 128 || /[\r\n]/.test(password))
  throw Error("Use 12 to 128 characters");
const hash = await hashPassword(password);
const dir = mkdtempSync(join(tmpdir(), "luma-owner-"));
const file = join(dir, "owner.sql");
const quote = (value) => "'" + String(value).replaceAll("'", "''") + "'";
const fields = [
  crypto.randomUUID(),
  email,
  hash,
  action,
  Number(extra.length > 0),
  new Date().toISOString(),
];
writeFileSync(
  file,
  "INSERT INTO owner_setup VALUES(" + fields.map(quote).join(",") + ");",
  { mode: 0o600 },
);
try {
  const local =
    scope === "--local" && process.env.LUMA_TEST_STATE
      ? ["--persist-to", process.env.LUMA_TEST_STATE]
      : [];
  execFileSync(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      scope,
      ...local,
      "--file",
      file,
      "--yes",
    ],
    { stdio: "pipe" },
  );
  console.log("Owner operation complete");
} catch {
  throw Error(
    "D1 owner operation failed. Verify migrations, deployment target and account ownership.",
  );
} finally {
  unlinkSync(file);
  rmdirSync(dir);
}
