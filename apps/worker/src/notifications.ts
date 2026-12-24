import { buildPushPayload } from "@block65/webcrypto-web-push";
import { digest, remindersOf, type Resource } from "@luma/contracts";
import { z } from "zod";
import type { Env } from "./env";

const endpoint = z
  .string()
  .url()
  .max(2048)
  .refine((s) => {
    const url = new URL(s);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      [
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
      ].includes(url.hostname)
    );
  });
const subscription = z.object({
  endpoint,
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    auth: z.string().base64url().length(22),
    p256dh: z.string().base64url().length(87),
  }),
});
const preference = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), endpoint: z.string().optional() }),
  z.object({ action: z.literal("email"), enabled: z.boolean() }),
  z.object({ action: z.literal("remove"), endpoint }),
  z.object({ action: z.literal("subscribe"), subscription }),
]);
export class Notifications {
  constructor(
    private sql: SqlStorage,
    private env: Env,
    private read: (id: string) => Resource | undefined,
  ) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS notification_devices(id TEXT PRIMARY KEY,body TEXT,session TEXT);CREATE TABLE IF NOT EXISTS notification_receipts(id TEXT PRIMARY KEY,status TEXT)",
    );
  }
  disconnect(tag: string | null, except: string | null) {
    if (tag)
      this.sql.exec("DELETE FROM notification_devices WHERE session=?", tag);
    else
      this.sql.exec(
        "DELETE FROM notification_devices WHERE session IS NOT NULL AND session<>?",
        except ?? "",
      );
  }
  configure(data: unknown, session: string) {
    const input = preference.parse(data),
      {
        VAPID_PUBLIC_KEY,
        VAPID_PRIVATE_KEY,
        VAPID_SUBJECT,
        MAIL,
        MAIL_FROM,
        MAIL_TO,
      } = this.env;
    const key =
      VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
        ? VAPID_PUBLIC_KEY
        : undefined;
    const mail = !!(MAIL && MAIL_FROM && MAIL_TO);
    const get = (id: string) =>
      !!this.sql
        .exec("SELECT 1 FROM notification_devices WHERE id=?", id)
        .toArray().length;
    let device = "";
    if (input.action === "email" && mail) {
      if (input.enabled)
        this.sql.exec(
          "INSERT OR IGNORE INTO notification_devices VALUES('mail','',NULL)",
        );
      else this.sql.exec("DELETE FROM notification_devices WHERE id='mail'");
    } else if (input.action === "subscribe" && key) {
      device = digest(input.subscription.endpoint);
      this.sql.exec(
        "INSERT OR REPLACE INTO notification_devices VALUES(?,?,?)",
        device,
        JSON.stringify(input.subscription),
        session,
      );
    } else if (input.action === "remove")
      this.sql.exec(
        "DELETE FROM notification_devices WHERE id=?",
        digest(input.endpoint),
      );
    else if (input.action === "status" && input.endpoint)
      device = digest(input.endpoint);
    return Response.json({ key, mail, email: get("mail"), push: get(device) });
  }
  schedule(item: Resource, previous?: Resource) {
    if (!item.reminders && !previous?.reminders) return;
    const live = (r: Resource) =>
      new Map(
        remindersOf(r)
          .filter((m) => !r.deleted && !m.read && !m.archived)
          .map((m) => ["notice:" + r.id + ":" + m.id + ":" + m.due, m]),
      );
    const before = previous ? live(previous) : new Map(),
      after = live(item);
    for (const key of before.keys())
      if (!after.has(key)) this.sql.exec("DELETE FROM jobs WHERE id=?", key);
    for (const [key, m] of after)
      if (!before.has(key))
        this.sql.exec(
          "INSERT OR IGNORE INTO jobs(id,due) VALUES(?,?)",
          key,
          m.due,
        );
  }
  async deliver(key: string) {
    const [, resource, id, due] = key.split(":");
    const attempt = this.sql
      .exec<{ attempt: number }>("SELECT attempt FROM jobs WHERE id=?", key)
      .toArray()[0]?.attempt;
    if (attempt === undefined) return;
    const {
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_PRIVATE_KEY: privateKey,
      VAPID_SUBJECT: subject,
      MAIL,
      MAIL_FROM,
      MAIL_TO,
    } = this.env;
    let retry = false;
    for (const device of this.sql
      .exec<{ id: string; body: string }>("SELECT * FROM notification_devices")
      .toArray()) {
      const r = this.read(resource);
      const m =
        r &&
        remindersOf(r).find(
          (v) => v.id === id && v.due === Number(due) && !v.read && !v.archived,
        );
      if (!m) break;
      const receipt = digest([key, device.id]);
      if (
        this.sql
          .exec("SELECT id FROM notification_receipts WHERE id=?", receipt)
          .toArray().length
      )
        continue;
      if (
        !this.sql
          .exec("SELECT id FROM notification_devices WHERE id=?", device.id)
          .toArray().length
      )
        continue;
      try {
        if (device.id === "mail") {
          if (!MAIL || !MAIL_FROM || !MAIL_TO) continue;
          await MAIL.send({
            from: MAIL_FROM,
            to: MAIL_TO,
            subject: "Luma",
            text: m.title + "\n" + r!.title,
          });
        } else {
          if (!publicKey || !privateKey || !subject) continue;
          const sub = subscription.parse(JSON.parse(device.body));
          const init = await buildPushPayload(
            {
              data: JSON.stringify({ title: m.title, tag: receipt }),
              options: { ttl: 3600 },
            },
            { ...sub, expirationTime: null },
            { publicKey, privateKey, subject },
          );
          const response = await fetch(sub.endpoint, {
            ...init,
            redirect: "error",
            signal: AbortSignal.timeout(12000),
          });
          if (response.status === 404 || response.status === 410)
            this.sql.exec(
              "DELETE FROM notification_devices WHERE id=?",
              device.id,
            );
          else if (!response.ok) throw Error();
        }
        this.sql.exec(
          "INSERT OR IGNORE INTO notification_receipts VALUES(?,'sent')",
          receipt,
        );
      } catch {
        if (attempt < 3) retry = true;
        else
          this.sql.exec(
            "INSERT OR IGNORE INTO notification_receipts VALUES(?,'failed')",
            receipt,
          );
      }
    }
    if (retry) throw Error("retry");
    this.sql.exec("DELETE FROM jobs WHERE id=?", key);
  }
}
