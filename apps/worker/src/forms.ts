import { stageAsset, commitAsset } from "./asset-inventory";
import {
  assertConstraints,
  applyRules,
  digest,
  formDefinition,
  publishedForm,
  formValues,
  cellWire,
  initialFields,
  type Resource,
  type SheetResource,
} from "@luma/contracts";
import { z } from "zod";
import type { Env } from "./env";
import { id } from "./operations";

export const links = {
  form_status: z.strictObject({ id, viewId: id }),
  set_form_link: z.strictObject({
    id,
    viewId: id,
    expectedRevision: z.number().int().nonnegative(),
    mutationId: z.string().uuid(),
    state: z.enum(["published", "paused", "revoked"]),
  }),
};
type Link = {
  resource: string;
  view: string;
  token: string;
  state: string;
  version: string;
  total: number;
};
const invalid = () => new Response(null, { status: 404 });
const reject = (status = 400) =>
  Response.json({ error: "表单不可用或提交内容无效" }, { status });
export class Forms {
  constructor(
    private sql: SqlStorage,
    private env: Env,
    private read: (id: string) => Resource | undefined,
    private save: (
      before: SheetResource,
      after: SheetResource,
      mid: string,
    ) => void,
    private transaction: (fn: () => void) => void,
  ) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS form_links(resource TEXT,view TEXT,token TEXT UNIQUE,state TEXT,version TEXT,total INTEGER,PRIMARY KEY(resource,view));CREATE TABLE IF NOT EXISTS form_hits(key TEXT PRIMARY KEY,until INTEGER,n INTEGER);CREATE TABLE IF NOT EXISTS form_answers(mid TEXT PRIMARY KEY,hash TEXT,success TEXT);",
    );
  }
  private resolve(resource: string, viewId: string) {
    const table = this.read(resource);
    if (table?.kind !== "table") throw Error();
    const view = table.views?.find(
      (v) => v.id === viewId && v.layout === "form",
    );
    if (!view?.form) throw Error();
    const config = formDefinition(table, view);
    return { table, view, config, version: digest(config) };
  }
  owner(input: any) {
    const status = input.action === "form_status";
    const { id, viewId } = links.form_status.parse({
      id: input.id,
      viewId: input.viewId,
    });
    const existing = this.sql
      .exec<Link>(
        "SELECT * FROM form_links WHERE resource=? AND view=?",
        id,
        viewId,
      )
      .toArray()[0];
    if (status) return Response.json(existing ?? { state: "revoked" });
    const { action, channel, ...args } = input;
    const c = links.set_form_link.parse(args);
    const fingerprint = digest(args);
    const receipt = this.sql
      .exec<{ fingerprint: string; result: string }>(
        "SELECT * FROM mcp_receipts WHERE mid=?",
        c.mutationId,
      )
      .toArray()[0];
    if (receipt)
      return receipt.fingerprint === fingerprint
        ? Response.json(JSON.parse(receipt.result), {
            headers: { "X-Replay": "1" },
          })
        : reject(409);
    const item = this.read(id);
    if (!item || item.revision !== c.expectedRevision) return reject(409);
    let version = existing?.version ?? "";
    if (c.state === "published") {
      const current = this.resolve(id, viewId);
      if (!current.config.fields.some((f) => !f.hidden)) return reject();
      version = current.version;
    }
    const token =
      existing && existing.state !== "revoked"
        ? existing.token
        : crypto.randomUUID() + crypto.randomUUID();
    const link = {
      token,
      state: c.state,
      version,
      total: existing?.state === "revoked" ? 0 : (existing?.total ?? 0),
    };
    this.transaction(() => {
      this.sql.exec(
        "INSERT OR REPLACE INTO form_links VALUES(?,?,?,?,?,?)",
        id,
        viewId,
        token,
        c.state,
        version,
        link.total,
      );
      this.sql.exec(
        "INSERT INTO mcp_receipts VALUES(?,?,?)",
        c.mutationId,
        fingerprint,
        JSON.stringify(link),
      );
    });
    return Response.json(link);
  }
  private active(token: string) {
    const link = this.sql
      .exec<Link>(
        "SELECT * FROM form_links WHERE token=? AND state='published'",
        token,
      )
      .toArray()[0];
    if (!link) throw Error();
    const data = this.resolve(link.resource, link.view);
    if (data.version !== link.version) throw Error();
    return { ...data, link };
  }
  async respond(input: any) {
    const token = z.string().length(72).parse(input.token);
    let current;
    try {
      current = this.active(token);
    } catch {
      return invalid();
    }
    const { config, version, table, view } = current;
    const closed = (link: Link) =>
      !!(
        (config.limit && link.total >= config.limit) ||
        (config.until && Date.now() >= config.until)
      );
    if (!input.answer && closed(current.link)) return reject(410);
    if (!input.answer)
      return Response.json({
        form: publishedForm(table, view),
        version,
        siteKey: this.env.TURNSTILE_SITE_KEY,
      });
    const a = z
      .strictObject({
        version: z.string(),
        request: z.string().uuid(),
        values: z.record(id, z.string().max(100000)),
        files: z
          .record(
            id,
            z.strictObject({
              name: z.string().min(1).max(180),
              data: z.string().base64().max(2800000),
              type: z.enum(["image/png", "image/jpeg", "application/pdf"]),
            }),
          )
          .default({}),
        challenge: z.string().max(2048).optional(),
        website: z.literal("").optional(),
      })
      .parse(input.answer);
    if (version !== a.version) return reject(409);
    const mid = digest([token, a.request]),
      hash = digest([a.values, a.files]);
    const replay = () =>
      this.sql
        .exec<{ hash: string; success: string }>(
          "SELECT hash,success FROM form_answers WHERE mid=?",
          mid,
        )
        .toArray()[0];
    const old = replay();
    if (old)
      return old.hash === hash
        ? Response.json({ success: old.success })
        : reject(409);
    if (closed(current.link)) return reject(410);
    const now = Date.now();
    this.sql.exec("DELETE FROM form_hits WHERE until<?", now);
    const count = this.sql
      .exec<{ n: number }>(
        "INSERT INTO form_hits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n",
        digest([token, input.ip]),
        now + 60000,
      )
      .one().n;
    if (count > 10) return reject(429);
    if (this.env.TURNSTILE_SECRET || this.env.TURNSTILE_SITE_KEY) {
      if (
        !a.challenge ||
        !this.env.TURNSTILE_SECRET ||
        !this.env.TURNSTILE_SITE_KEY
      )
        return reject(403);
      const check = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret: this.env.TURNSTILE_SECRET,
            response: a.challenge,
          }),
        },
      );
      if (!(await check.json<{ success: boolean }>()).success)
        return reject(403);
    }
    const values = formValues(config, {
      ...a.values,
      ...Object.fromEntries(Object.keys(a.files).map((k) => [k, "1"])),
    });
    const cells: Record<string, string> = {};
    const assets = new Map<string, string>();
    for (const f of config.fields) {
      const field = (table.fields ?? initialFields).find((v) => v.id === f.id)!;
      if (f.type === "attachment") {
        if (f.id in a.values) return reject();
        const file = a.files[f.id];
        if (!file) continue;
        const magic = {
          "image/png": "iVBORw0KGgo",
          "image/jpeg": "/9j/",
          "application/pdf": "JVBERi0",
        };
        if (
          !file.data.startsWith(magic[file.type]) ||
          atob(file.data).length > 2 * 1024 * 1024
        )
          return reject();
        const id = digest(file.data);
        assets.set(id, JSON.stringify({ ...file, id }));
        cells[f.id] = cellWire(field, JSON.stringify([id, file.name]));
      } else {
        if (a.files[f.id]) return reject();
        cells[f.id] = cellWire(field, values[f.id]);
      }
    }
    const prepare = () => {
      let live;
      try {
        live = this.active(token);
      } catch {
        return invalid();
      }
      if (live.version !== version) return reject(409);
      const retry = replay();
      if (retry)
        return retry.hash === hash
          ? Response.json({ success: retry.success })
          : reject(409);
      if (closed(live.link)) return reject(410);
      const next = structuredClone(live.table);
      next.revision++;
      next.rows.push({ id: "form-" + mid, cells });
      assertConstraints(applyRules(live.table, next, "form"));
      return { before: live.table, next };
    };
    let ready = prepare();
    if (ready instanceof Response) return ready;
    for (const [id, data] of assets) {
      await this.env.FILES.put("assets/" + id, data, {
        onlyIf: { etagDoesNotMatch: "*" },
      });
      // Track even if a concurrent submission closes the link before commit.
      stageAsset(this.sql, id);
    }
    if (assets.size) {
      ready = prepare();
      if (ready instanceof Response) return ready;
    }
    const { before, next } = ready;
    this.transaction(() => {
      for (const id of assets.keys()) commitAsset(this.sql, id);
      this.save(before, next, mid);
      this.sql.exec(
        "INSERT INTO form_answers VALUES(?,?,?)",
        mid,
        hash,
        config.success,
      );
      this.sql.exec("UPDATE form_links SET total=total+1 WHERE token=?", token);
    });
    return Response.json({ success: config.success });
  }
}
