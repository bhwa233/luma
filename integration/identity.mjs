import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const {
  LUMA_TEST_URL: base,
  LUMA_TEST_KEY: password,
  LUMA_TEST_STATE: state,
} = process.env;
if (!base?.startsWith("http://127.0.0.1:") || !state)
  throw Error("Run via integration/run.mjs");
const email = "owner@example.org";
const request = (path, body, cookie = "") =>
  fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "X-Luma": "1",
      "content-type": "application/json",
      origin: base,
      cookie,
    },
    body: body && JSON.stringify(body),
  });
const creds = { email, password, name: "Owner" };
const cookie = (res) =>
  res.headers
    .getSetCookie()
    .map((v) => v.split(";")[0])
    .join("; ");
const mode = async () => (await (await request("auth/status")).json()).mode;
import { randomUUID, createHash } from "node:crypto";
const session = cookie(await request("register", creds));
const api = async (path, b = {}, token = "", status = 200) => {
  const res = await fetch(base + "/api/identity/" + path, {
    method: "POST",
    headers: {
      "x-luma": "1",
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : { cookie: session }),
    },
    body: JSON.stringify(b),
  });
  const data = await res.json().catch(() => null);
  assert.equal(
    res.status,
    status,
    path + " " + JSON.stringify(data)?.slice(0, 90),
  );
  return data;
};
assert.equal((await api("status")).admin, true);
assert.ok((await api("invite", { email: "friend@example.org" })).code);
const verifier = randomUUID() + randomUUID();
const challenge = createHash("sha256").update(verifier).digest("base64url");
const grant = await api("authorize", { challenge, client_id: "pocket" });
const arg = {
  code: grant.code,
  grant_type: "authorization_code",
  client_id: "pocket",
  code_verifier: verifier,
};
await api(
  "token",
  { ...arg, code_verifier: verifier.split("").reverse().join("") },
  "",
  401,
);
const t = await api("token", arg);
await api("token", arg, "", 401);
const call = (op, b = {}, status = 200) =>
  api("collection/" + op, b, t.access_token, status);
assert.deepEqual(await call("list_resources"), []);
const collection = {
  capturedAt: new Date().toISOString(),
  source: "Pocket",
  folder: "",
  memo: "",
  tags: ["阅读", "书单"],
  starred: false,
  archived: false,
  trashed: false,
};
const note = { title: "Test", text: "abc https://example.org/test", mutationId: randomUUID() };
await call("create_note", note, 400);
const saved = await call("create_note", { ...note, collection });
assert.equal((await call("list_resources")).length, 1);
assert.equal((await call("list_resources"))[0].link, undefined);
const [clip] = await call("list_resources", { includeLinks: true });
assert.equal(clip.link, "https://example.org/test");
assert.deepEqual(clip.collection.tags, collection.tags);
const doc = await call("read_resource", { id: saved.id });
const update = {
  id: saved.id,
  expectedRevision: doc.revision,
  mutationId: randomUUID(),
  collection: { ...collection, starred: true },
};
await call("update_resource", { ...update, parent: null }, 400);
await call("update_resource", {...update, title:"Edited",collectionText:"new body https://example.org/a https://example.org/b"});
const changed=await call("read_resource",{id:saved.id});
assert.equal(changed.title,"Edited");
assert.equal(changed.collection.original,note.text);
const [summary]=await call("list_resources",{includeLinks:true});
assert.equal(summary.linkCount,2);
assert.equal(summary.collection.original,undefined);
await call("update_resource",{...update,expectedRevision:changed.revision,mutationId:randomUUID()});
assert.equal((await call("read_resource",{id:saved.id})).collection.original,note.text);
assert.deepEqual(await call("preview",{id:saved.id}),{});
await call("preview",{id:"not-a-clip"},404);
await call("read_resource", { id: "not-a-clip" }, 404);
const rotated = await api("token", {
  grant_type: "refresh_token",
  client_id: "pocket",
  refresh_token: t.refresh_token,
});
await call("list_resources", {}, 401);
assert.equal(
  (await api("collection/list_resources", {}, rotated.access_token))[0]
    .collection.starred,
  true,
);
await api("revoke", { id: t.device });
await api("collection/list_resources", {}, rotated.access_token, 401);
console.log("Identity PKCE, scoped clips, rotation and revocation passed");

// Exercise the real Better Auth authorization server, including its signed consent query.
const oauth = base + "/api/auth/oauth2/";
const redirect_uri = "dev.bhwa.pocket:/callback";
const authorize = new URL(oauth + "authorize");
authorize.search = new URLSearchParams({
  client_id: "pocket",
  response_type: "code",
  redirect_uri,
  scope: "openid email offline_access collection",
  code_challenge: challenge,
  code_challenge_method: "S256",
  state: verifier,
  prompt: "consent",
});
const authz = await fetch(authorize, {
  headers: { accept: "text/html" },
  redirect: "manual",
});
assert.equal(authz.status, 302, await authz.text());
const page = new URL(authz.headers.get("location"), base);
assert.ok(
  page.searchParams.has("sig"),
  page.pathname + " " + page.searchParams.get("error_description"),
);
const grantRes = await request(
  "auth/oauth2/consent",
  { accept: true, oauth_query: page.search.slice(1) },
  session,
);
const granted = await grantRes.json();
assert.ok(granted.url, JSON.stringify(granted));
const callback = new URL(granted.url);
assert.equal(callback.searchParams.get("state"), verifier);
const tokenEndpoint = async (params, expected = 200) => {
  const res = await fetch(oauth + "token", {
    method: "POST",
    body: new URLSearchParams({ client_id: "pocket", ...params }),
  });
  const json = await res.json();
  assert.equal(res.status, expected, json.error_description);
  return json;
};
const exchange = {
  grant_type: "authorization_code",
  redirect_uri,
  code: callback.searchParams.get("code"),
  code_verifier: verifier,
};
const tokens = await tokenEndpoint(exchange);
assert.match(exchange.code, /^[a-zA-Z0-9]{32}$/);
assert.equal(tokens.email, email);
assert.ok(
  tokens.access_token.startsWith("la_") &&
    tokens.refresh_token.startsWith("lr_") &&
    tokens.id_token,
);
assert.equal(
  (await api("collection/list_resources", {}, tokens.access_token)).length,
  1,
);
const refreshed = await tokenEndpoint({
  grant_type: "refresh_token",
  refresh_token: tokens.refresh_token,
});
assert.equal(refreshed.sub, tokens.sub);
await api("collection/list_resources", {}, tokens.access_token, 401);
assert.equal(
  (await api("collection/list_resources", {}, refreshed.access_token)).length,
  1,
);
assert.ok((await api("status")).devices.some((d) => d.id === "oauth:pocket"));
await api("revoke", { id: "oauth:pocket" });
await api("collection/list_resources", {}, refreshed.access_token, 401);
await tokenEndpoint(
  { grant_type: "refresh_token", refresh_token: refreshed.refresh_token },
  400,
);
await tokenEndpoint(exchange, 400);
console.log("OAuth 2.1, OIDC, Pocket data and revocation passed");
const sid = (await api("status")).sid;
await api("setup", {}, "", 400);
await api("users");
assert.equal((await request("auth/sign-up/email", creds)).status, 401);
assert.equal(
  (await request("auth/passkey/generate-register-options", null, session))
    .status,
  403,
);
assert.equal(
  (await request("auth/passkey/generate-authenticate-options", null)).status,
  200,
);
const execute = (sql) =>
  execFileSync(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      "--local",
      "--persist-to",
      state,
      "--command",
      sql,
    ],
    { cwd: "apps/worker", stdio: "pipe" },
  );
assert.match(sid, /^[a-zA-Z0-9_-]+$/);
execute(
  `INSERT INTO identity_proof(sid,email_until) VALUES('${sid}',${Date.now() + 300000})`,
);
const setup = await api("setup");
const secret = new URL(setup.uri).searchParams.get("secret");
const { createHmac } = await import("node:crypto");
const bits = [...secret.replaceAll("=", "")]
  .map((c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  )
  .join("");
const otpKey = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2)));
const counter = Buffer.alloc(8);
counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
const digest = createHmac("sha1", otpKey).update(counter).digest();
const code = String(
  (digest.readUInt32BE(digest[19] & 15) & 2147483647) % 1000000,
).padStart(6, "0");
const { codes } = await api("enable", { code });
assert.equal(codes.length, 8);
const second = cookie(await request("login", creds));
assert.ok(second);
assert.equal((await request("account", null, second)).status, 401);
assert.equal(
  (await request("identity/status", {}, second).then((r) => r.json())).mfa,
  true,
);
assert.equal(
  (
    await request(
      "identity/authorize",
      { challenge, client_id: "pocket" },
      second,
    )
  ).status,
  401,
);
assert.equal((await request("identity/factor", { code }, second)).status, 400);
assert.equal(
  (await request("identity/factor", { code: codes[0] }, second)).status,
  200,
);
assert.equal((await request("account", null, second)).status, 200);
console.log("TOTP, recovery and session isolation passed");
const ticket = await request("identity/handoff", {}, second).then((r) =>
  r.json(),
);
assert.ok(ticket.token);
assert.equal((await request("identity/redeem", ticket)).status, 200);
assert.equal((await request("identity/redeem", ticket)).status, 401);
console.log("Workspace handoff and replay rejection passed");
