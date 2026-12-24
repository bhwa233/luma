import { selectRows, valueColors, type Field, type Row } from "@luma/contracts";
import type { livePage } from "./live-table";
import { liveAssets } from "./live-assets";

type Page = ReturnType<typeof livePage>;
function text(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// Keep the grid and touch-list geometry in sync with Grid, CanvasGrid and Layouts.
// All preview styles are scoped so they disappear on the first React commit.
const style = `
#live-preview {--edge:#e5e5e5;--muted:#666;--bar:#fafafa;font:14px/20px system-ui,sans-serif;height:100dvh;overflow:hidden}
@media(prefers-color-scheme:dark){#live-preview{--edge:#303030;--muted:#aaa;--bar:#161616}}
#live-preview *{box-sizing:border-box;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#live-preview .lp-top{height:44px;display:flex;align-items:center;gap:10px;background:var(--bar);padding:0 24px}
#live-preview small{flex:none;color:var(--muted)}
#live-preview .lp-page{padding:10px 24px}
#live-preview .lp-title{font:600 20px/28px system-ui,sans-serif}
#live-preview .lp-tools{height:55px;display:flex;align-items:center;font-size:13px;color:var(--muted)}
#live-preview .lp-filter{height:64px;font-size:13px;color:var(--muted)}
#live-preview .lp-grid{border:1px solid var(--edge);border-radius:8px;max-height:calc(max(260px,100dvh - 320px) + 2px)}
#live-preview .lp-row{display:grid;grid-template-columns:var(--cols);height:42px;border-bottom:1px solid var(--edge)}
#live-preview .lp-head{height:36px;color:var(--muted);background:var(--bar);font-size:13px}
#live-preview .lp-row>span{padding:0 12px;line-height:41px;border-right:1px solid var(--edge)}
#live-preview .lp-head>span{line-height:35px}
#live-preview .lp-row>span:first-child{text-align:center;padding:0;color:var(--muted);font-size:12px}
#live-preview i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:3px}
#live-preview .lp-card{display:none}
@media(max-width:760px){#live-preview .lp-page{padding:10px 16px}#live-preview .lp-tools{height:87px}}
@media(max-width:760px) and (pointer:coarse){
#live-preview .lp-grid{max-height:none;padding:8px}
#live-preview .lp-row{display:none}
#live-preview .lp-card{display:block;padding:8px;border:1px solid var(--edge);border-radius:8px;background:var(--bar);font:500 12px/16px system-ui,sans-serif;margin-bottom:4px}
#live-preview .lp-card div+div{margin-top:6px;color:var(--muted);font-weight:400}
}`;

function preview(p: Page) {
  const view = p.views?.[0] ?? {
    order: undefined,
    id: "default",
    title: "默认视图",
    filter: "",
    sort: false,
  };
  const fields = (p.fields ?? []) as Field[];
  const primary = fields.find((f) => f.id === p.primary) ?? fields[0];
  const rows = (p.rows ?? []) as Row[];
  const value = (row: Row, id: string) => row.cells[id] ?? "";
  const shown = selectRows(rows, fields, view, value).slice(0, 20);
  // Bound the extra markup even for very wide tables and long text cells.
  const byId = new Map(fields.map((f) => [f.id, f]));
  const columns = [...new Set([...(view.order ?? []), ...byId.keys()])]
    .map((k) => byId.get(k))
    .filter((f): f is Field => !!f)
    .slice(0, 16);
  const widths =
    fields.length === 5
      ? "36fr 15fr 12fr 17fr 20fr"
      : `repeat(${columns.length},minmax(${fields.length > 5 ? 140 : 85}px,1fr))`;
  function render(row: Row, f: Field) {
    const raw = value(row, f.id);
    if (f.type === "check") return raw === "1" ? "已勾选" : "未勾选";
    const label = raw.length > 160 ? raw.slice(0, 160) + "…" : raw;
    const colors = valueColors(f, label.split("，", 3).join("，"));
    return (
      colors
        .filter((c) => /^#[0-9a-f]{6}$/i.test(c))
        .map((c) => `<i style="background:${c}"></i>`)
        .join("") + text(label)
    );
  }
  const head = columns.map((f) => `<span>${text(f.title)}</span>`).join("");
  const body = shown
    .map((row, i) => {
      const values = columns.map((f) => render(row, f));
      const cells = values.map((v) => `<span>${v}</span>`).join("");
      const label = primary ? text(value(row, primary.id).slice(0, 160)) : "";
      const rest = values
        .filter((_, index) => columns[index] !== primary)
        .filter(Boolean)
        .join(" · ");
      return `<div class="lp-row"><span>${i + 1}</span>${cells}</div><div class="lp-card"><div>${label || "未命名记录"}</div><div>${rest}</div></div>`;
    })
    .join("");
  const title = text(p.title);
  const access =
    { read: "仅查看", edit: "可编辑", full: "完全编辑" }[p.mode] ?? "";
  return `<div id="live-preview" aria-busy="true"><div class="lp-top"><b>Luma</b><span>${title}</span><small>${access}</small></div><div class="lp-page"><div class="lp-title">${title}</div><div class="lp-tools">${text(view.title)}</div>${view.filter ? `<div class="lp-filter">筛选 · ${text(view.filter)}</div>` : ""}<div class="lp-grid" style="--cols:36px ${widths}"><div class="lp-row lp-head"><span></span>${head}</div>${body}</div></div></div>`;
}

export function liveShell(page: Page) {
  const links = liveAssets
    .map((file) =>
      file.endsWith(".css")
        ? `<link rel="preload" as="style" href="/${file}">`
        : `<link rel="modulepreload" href="/${file}">`,
    )
    .join("");
  return `<title>共享表格 · Luma</title><link rel="modulepreload" href="/live-grid.js">${links}<style>html,html body{margin:0;background:#fff;color:#171717}@media(prefers-color-scheme:dark){html,html body{background:#111;color:#ededed}}${style}</style></head><body><div id="root">${preview(page)}</div>`;
}
