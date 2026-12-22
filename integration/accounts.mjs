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
if (process.env.LUMA_CASE === "race") {
  assert.equal(await mode(), "register");
  const results = await Promise.all(
    [1, 2].map((i) => request("register", { ...creds, email: i + email })),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  for (const r of results) {
    assert.equal(
      (await request("account", null, cookie(r))).status,
      r.ok ? 200 : 401,
    );
    if (!r.ok) assert.equal(cookie(r), "");
  }
  assert.equal(await mode(), "login");
  assert.equal((await request("auth/sign-up/email", creds)).status, 401);
  assert.equal((await request("login", { key: password })).status, 400);
  console.log(
    "Concurrent first owner, closed signup and legacy key rejection confirmed",
  );
} else {
  assert.equal(await mode(), "migration");
  assert.equal((await request("register", creds)).status, 409);
  const admin = (command, input) =>
    execFileSync(process.execPath, ["owner.mjs", command, "--local", email,...command==="bind"?["--bind-tokens"]:[]], {
      cwd: "apps/worker",
      input,
    });
  admin("bind", password);
  assert.equal(await mode(), "login");
  const first = await request("login", creds);
  assert.equal(first.status, 200);
  const {items}=await (await request("tokens",null,cookie(first))).json()
  assert.equal(items.length,1)
  const legacy=items[0]
  assert.equal(legacy.stored,false)
  assert.equal(legacy.level,"read")
  assert.equal(legacy.hash,undefined)
  const useKey=key=>fetch(base+"/api/v1/list_resources",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:"{}"})
  assert.equal((await useKey(process.env.LUMA_TEST_LEGACY)).status,200)
  const rotated=await (await request("tokens/"+legacy.id,{action:"rotate",revision:legacy.revision,expires:null},cookie(first))).json()
  assert.equal((await useKey(process.env.LUMA_TEST_LEGACY)).status,401)
  assert.equal((await useKey(rotated.key)).status,200)
  console.log("Existing key still usable and hash-only until regenerated")
  admin("reset", password + "2");
  assert.equal((await request("account", null, cookie(first))).status, 401);
  assert.equal((await request("login", creds)).status, 401);
  assert.equal(
    (await request("login", { ...creds, password: password + "2" })).status,
    200,
  );
  console.log(
    "Legacy instance locked, operator binding and password reset confirmed",
  );
}
