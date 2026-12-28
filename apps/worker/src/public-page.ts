import type { PublicGrid } from "./shared-note";
import { recordCount, shareLanguage } from "@luma/contracts/share-language";
import {
  iconImage,
  initialFields,
  optionColor,
  isStatus,
  groupAt,
  type Field,
  type Resource,
} from "@luma/contracts";
import { html } from "hono/html";
import { publicNote } from "./public-note";

export function canPublish(f?: Field): f is Field {
  return (
    !!f &&
    f.system !== "creator" &&
    f.system !== "modifier" &&
    ["text", "number", "choice", "multi", "date", "check", "url"].includes(
      f.type,
    )
  );
}

function labels(f: Field, value: string) {
  return f.type === "multi" ? value.split("，").filter(Boolean) : [value];
}

// A snapshot must not expose unused option names, IDs, or field configuration.
export function publicField(f: Field, values: string[]): Field {
  const field: Field = { id: f.id, title: f.title, type: f.type };
  if (f.type === "text" && f.sparkline) field.sparkline = true;
  if (f.type === "check" && f.checkDisplay) field.checkDisplay = f.checkDisplay;
  if (f.type === "date") field.dateFormat = f.dateFormat;
  if (f.type === "number") {
    field.currency = f.currency;
    field.display = f.display;
    field.ratingMax = f.ratingMax;
    field.format = f.format;
    field.precision = f.precision;
  }
  if (f.type === "choice" || f.type === "multi") {
    const used = new Set(values.flatMap((v) => labels(f, v)));
    field.options = [];
    field.colors = [];
    if (f.type === "choice") field.statusGroups = isStatus(f) ? [] : false;
    f.options?.forEach((name, i) => {
      if (used.has(name)) {
        field.options!.push(name);
        if (field.statusGroups) field.statusGroups.push(groupAt(f, i));
        field.colors!.push(optionColor(f, i));
      }
    });
  }
  return field;
}

function column(f: Field, en: boolean) {
  const number =
    f.type === "number" &&
    f.format &&
    new Intl.NumberFormat(en ? "en" : "zh-CN", {
      style: f.format,
      currency: f.currency ?? "CNY",
      minimumFractionDigits: f.precision ?? 2,
      maximumFractionDigits: f.precision ?? 2,
    });
  const colors = new Map<string, string>();
  const source = f.options
    ? f
    : (initialFields.find((x) => x.id === f.id) ?? f);
  source.options?.forEach((label, i) =>
    colors.set(label, optionColor(source, i)),
  );
  return (v: string) => {
    if (f.type === "check") return v === "1" ? "☑" : "☐";
    if (!v) return html`<span class="empty">—</span>`;
    if (f.type === "multi" || f.type === "choice")
      return labels(f, v).map((label) => {
        if (!colors.has(label)) colors.set(label, optionColor(f, colors.size));
        return html`<span
          class="${isStatus(f) ? "pill status" : "pill"}"
          style="--tint:${colors.get(label)}"
          >${label}</span
        >`;
      });
    if (f.display)
      return f.display === "progress" || f.display === "ring"
        ? v + "%"
        : v + " / " + (f.ratingMax ?? 5);
    if (number) return number.format(Number(v));
    if (f.type === "date") {
      const day = new Date(v + "T00:00:00Z");
      const date =
        f.dateFormat === "short"
          ? v.slice(5)
          : f.dateFormat === "slash"
            ? v.replaceAll("-", "/")
            : f.dateFormat === "local" && Number.isFinite(+day)
              ? day.toLocaleDateString(en ? "en" : "zh-CN", { timeZone: "UTC" })
              : v;
      return html`<time datetime="${v}">${date}</time>`;
    }
    if (f.type === "url" && /^https?:\/\//i.test(v))
      return html`<a href="${v}" rel="noopener noreferrer nofollow">${v}</a>`;
    return v;
  };
}
function grid(r: Extract<Resource, { kind: "table" }>, en: boolean) {
  const fields = (r.fields ?? initialFields).filter(canPublish);
  const render = fields.map((f) => column(f, en));
  return html`<div id="tools"></div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            ${fields.map((f) => html`<th scope="col" data-type="${f.type}">${f.title}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${r.rows.map(
            (row) =>
              html`<tr>
                ${fields.map((f, i) => {
                  const v = row.cells[f.id] ?? "";
                  // Cell whitespace is significant, including any template indentation.
                  // prettier-ignore
                  return html`<td data-field="${f.title}" data-value="${v}">${render[i](v)}</td>`;
                })}
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
    <div id="count" role="status">${recordCount(en, r.rows.length)}</div>`;
}

export function publicPage(
  r: Extract<Resource, { kind: "note" | "table" }>,
  en: boolean,
  maps?: Map<string, import("@luma/contracts").PublicMap>,
  grids?: Map<string, PublicGrid>,
  icon = r.pageStyle?.icon,
) {
  const image = iconImage(icon);
  const points = Array.from(maps?.values() ?? []).reduce(
    (sum, m) => sum + m.places.length,
    0,
  );
  const records = Array.from(grids?.values() ?? []).reduce(
    (sum, t) => sum + t.rows.length,
    0,
  );
  const title = r.title.trim() || shareLanguage(en)("未命名");
  return html`<!doctype html>
    <html lang="${en ? "en" : "zh-CN"}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex,nofollow" />
        <meta property="og:title" content="${title}" />
        <meta property="og:site_name" content="Luma" />
        <title>${title} · Luma</title>
        <link rel="icon" href="/icon.svg" />
        <link rel="stylesheet" href="/share.css" />
        <script defer src="/share.js"></script>
        ${
          maps?.size
            ? html`<link rel="stylesheet" href="/share-map.css" />
                <script defer src="/share-map.js"></script>`
            : ""
        }
      </head>
      <body>
        <header>
          <b
            ><svg viewBox="34 34 188 188" aria-hidden="true">
              <use href="/icon.svg#mark" /></svg
            >Luma</b
          ><span>/</span>
          <div title="${shareLanguage(en)("只读分享")}">${title}</div>
          <div id="actions"></div>
        </header>
        <main class="${r.kind}${grids?.size ? " with-grids" : ""}">
          <h1>${image ? html`<img alt="" width="32" height="32" style="vertical-align:middle;margin-right:8px" src="${image}"/>` : icon ? icon + " " : ""}${title}</h1>
          ${grids?.size ? html`<div class="share-summary">${en ? "Public · Read-only" : "公开只读"}${maps?.size ? " · " + points + (en ? " places" : " 个地点") : ""} · ${recordCount(en, records)}</div>` : ""}
          ${r.kind === "note" ? html`<article>${publicNote(r.doc, en, maps, grids)}</article>` : grid(r, en)}
        </main>
        <footer>Published with Luma</footer>
      </body>
    </html>`;
}
