import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { createECDH, randomBytes } from "node:crypto";
import { Notifications } from "../apps/worker/src/notifications";
import type { Env } from "../apps/worker/src/env";
import type { Resource } from "../packages/contracts/src/index";

test("模拟投递渠道，失败仅重试该设备，已读和登出阻止后续推送", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE jobs(id TEXT PRIMARY KEY,due INTEGER,attempt INTEGER DEFAULT 0)",
  );
  const sql = {
    exec: (stmt: string, ...params: string[]) => {
      if (stmt.startsWith("CREATE ")) {
        db.exec(stmt);
        return { toArray: () => [] };
      }
      const rows = db.prepare(stmt).all(...params);
      return { toArray: () => rows };
    },
  } as unknown as SqlStorage;
  const vapid = createECDH("prime256v1"),
    client = createECDH("prime256v1");
  let email = 0,
    push = 0;
  const env = {
    VAPID_SUBJECT: "mailto:owner@example.com",
    VAPID_PUBLIC_KEY: vapid.generateKeys().toString("base64url"),
    VAPID_PRIVATE_KEY: vapid.getPrivateKey().toString("base64url"),
    MAIL_FROM: "luma@example.com",
    MAIL_TO: "owner@example.com",
    MAIL: {
      send: async () => {
        email++;
      },
    },
  } as unknown as Env;
  const endpoint = "https://fcm.googleapis.com/fcm/send/test";
  const source: Resource = {
    id: "page",
    title: "Page",
    parent: null,
    revision: 0,
    kind: "note",
    doc: { type: "doc" },
    reminders: [{ id: "task", title: "Review", due: 42 }],
  };
  const channels = new Notifications(sql, env, () => source);
  const subscribe = {
    action: "subscribe",
    subscription: {
      endpoint,
      keys: {
        auth: randomBytes(16).toString("base64url"),
        p256dh: client.generateKeys().toString("base64url"),
      },
    },
  };
  channels.configure({ action: "email", enabled: true }, "session");
  channels.configure(subscribe, "session");
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(null, { status: ++push === 1 ? 503 : 201 });
  try {
    channels.schedule(source);
    const key = "notice:page:task:42";
    await expect(channels.deliver(key)).rejects.toThrow("retry");
    await channels.deliver(key);
    channels.schedule(source);
    await channels.deliver(key);
    expect({ email, push }).toEqual({ email: 1, push: 2 });
    channels.disconnect("session", null);
    expect(
      await channels
        .configure({ action: "status", endpoint }, "session")
        .json(),
    ).toMatchObject({ push: false });
    channels.schedule(
      { ...source, reminders: [{ ...source.reminders![0], read: true }] },
      source,
    );
    expect(db.prepare("SELECT id FROM jobs").all()).toHaveLength(0);
  } finally {
    globalThis.fetch = original;
    db.close();
  }
});
