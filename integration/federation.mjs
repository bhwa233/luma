import { sign } from "node:crypto";
import assert from "node:assert/strict";
const base = process.env.LUMA_TEST_URL;
if (!base?.startsWith("http://127.0.0.1:") || !globalThis.fixtureKey)
  throw Error("local test only");
const call = async (cookie, action, body = {}, expected = 200) => {
  const r = await fetch(
    base + "/api/" + (action === "register" ? action : "identity/" + action),
    {
      method: "POST",
      headers: {
        "x-luma": "1",
        "content-type": "application/json",
        origin: base,
        cookie,
      },
      body: JSON.stringify(body),
    },
  );
  const b = await r.json();
  assert.equal(r.status, expected, action + " " + b.error);
  return {
    ...b,
    cookie: r.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; "),
  };
};
const encode = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const google = async (cookie, intent, expected = 200) => {
  const state = await call(cookie, "status");
  const iat = Math.floor(Date.now() / 1000);
  const payload =
    encode({ alg: "RS256", kid: "fixture" }) +
    "." +
    encode({
      iat,
      exp: iat + 300,
      nonce: state.nonce,
      iss: "https://accounts.google.com",
      aud: "local-tests.invalid",
      sub: "fake-google-id",
      email: "alias@example.org",
      email_verified: true,
      name: "Alias",
    });
  const token =
    payload +
    "." +
    sign("sha256", Buffer.from(payload), globalThis.fixtureKey).toString(
      "base64url",
    );
  return call(
    cookie + "; " + state.cookie,
    "google",
    { token, intent },
    expected,
  );
};
const inbox = (email) =>
  fetch(base + "/test-inbox?email=" + email).then((r) => r.json());
const email = "primary@example.org";
const { cookie } = await call("", "register", {
  name: "Owner",
  email,
  password: process.env.LUMA_TEST_KEY,
});
await google(cookie, "link", 400);
await call(cookie, "proof-send");
await call(cookie, "proof", { otp: await inbox(email) });
await google(cookie, "link");
const owner = await call(cookie, "status");
assert.equal(owner.user.email, email);
assert.equal(owner.linked, true);
const social = await google("", "login");
assert.equal((await call(social.cookie, "status")).user.id, owner.user.id);
await call(cookie, "unlink");
await google("", "login", 400);
const guest = "guest@example.org";
const { code } = await call(cookie, "invite", { email: guest });
await call("", "send", { email: guest, invite: code });
const member = await call("", "otp", {
  email: guest,
  invite: code,
  otp: await inbox(guest),
});
const account = await call(member.cookie, "status");
assert.equal(account.admin, false);
await call(member.cookie, "users", {}, 400);
await call(cookie, "suspend", { id: account.user.id, disabled: true });
assert.ok(!(await call(member.cookie, "status")).user);
await call(cookie, "suspend", { id: account.user.id, disabled: false });
console.log(
  "Local signed Google identity, cross-email link and login, invitation, OTP and suspension passed",
);
const next = "new-primary@example.org";
await call(cookie, "email-send", { email: next });
await call(cookie, "email-change", { email: next, otp: await inbox(next) });
const updated = await call(cookie, "status");
assert.equal(updated.user.id, owner.user.id);
assert.equal(updated.user.email, next);
console.log("Google unlink and double mailbox verification passed");
