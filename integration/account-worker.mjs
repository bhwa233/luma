// Local entry only. The production Worker never imports this fixture.
import app from "../apps/worker/src/index";
export {
  WorkspaceDO,
  LumaSession,
  LumaPlanning,
} from "../apps/worker/src/index";
const original = globalThis.fetch;
const mail = new Map();
let keys;
globalThis.fetch = (url, ...args) =>
  String(url?.url ?? url) === "https://www.googleapis.com/oauth2/v3/certs"
    ? Promise.resolve(Response.json({ keys }))
    : original(url, ...args);
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (
      url.hostname !== "127.0.0.1" ||
      env.GOOGLE_CLIENT_ID !== "local-tests.invalid"
    )
      return new Response(null, { status: 403 });
    keys = [JSON.parse(atob(env.LOCAL_TEST_JWK))];
    if (url.pathname === "/test-inbox")
      return Response.json(mail.get(url.searchParams.get("email")) ?? null);
    return app.fetch(
      request,
      {
        ...env,
        ACCOUNT_MAIL: {
          send: async ({ to, text }) => {
            const otp = text.match(/\b\d{6}\b/);
            if (otp) mail.set(to, otp[0]);
          },
        },
      },
      ctx,
    );
  },
};
