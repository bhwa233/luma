import { QueryClient } from "@tanstack/react-query";
import { createAuthClient } from "better-auth/react";
import { emailOTPClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";

export const cache = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
// Keep registration behind the existing Worker invitation checks. All other
// Better Auth paths are served from an explicit allowlist.
export const client = createAuthClient({
  plugins: [passkeyClient(), emailOTPClient()],
  fetchOptions: {
    headers: { "X-Luma": "1" },
    customFetchImpl: async (input, init) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        location.origin,
      );
      const action = (
        {
          "/api/auth/email-otp/send-verification-otp": "send",
          "/api/auth/sign-in/email-otp": "otp",
        } as Record<string, string>
      )[url.pathname];
      if (!action) return fetch(input, init);
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body));
      body.invite = headers.get("X-Invite") ?? "";
      headers.delete("X-Invite");
      const r = await fetch("/api/identity/" + action, {
        ...init,
        headers,
        body: JSON.stringify(body),
      });
      if (r.ok) return r;
      return Response.json(
        { message: (await r.json()).error },
        { status: r.status },
      );
    },
  },
});
