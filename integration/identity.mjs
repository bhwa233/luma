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
  starred: false,
  archived: false,
  trashed: false,
};
const note = { title: "Test", text: "abc", mutationId: randomUUID() };
await call("create_note", note, 400);
const saved = await call("create_note", { ...note, collection });
assert.equal((await call("list_resources")).length, 1);
const doc = await call("read_resource", { id: saved.id });
const update = {
  id: saved.id,
  expectedRevision: doc.revision,
  mutationId: randomUUID(),
  collection: { ...collection, starred: true },
};
await call("update_resource", { ...update, parent: null }, 400);
await call("update_resource", update);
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
