// Only the visitor projection belongs here, never the underlying workspace resource.
export function publicLinkHtml(data: unknown) {
  const live = (data as { live?: boolean }).live === true;
  const payload = JSON.stringify(data).replaceAll("<", "\\u003c");
  const head =
    '<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">';
  const initial =
    '<script id="public-data" type="application/json">' + payload + "</script>";
  const shell = live
    ? '<title>共享表格 · Luma</title><link rel="modulepreload" href="/live-grid.js"><style>html,html body{margin:0;background:#fff;color:#171717}#root>p[role=status]{margin:0;padding:16px;font:14px/1.5 system-ui}@media(prefers-color-scheme:dark){html,html body{background:#111;color:#ededed}}</style></head><body><div id="root"><p role="status">正在加载表格…</p></div>'
    : '<title>关联清单 · Luma</title><link rel="stylesheet" href="/share.css"><link rel="stylesheet" href="/share-links.css"></head><body><main id="links"></main>';
  return (
    "<!doctype html>" +
    head +
    shell +
    initial +
    (live
      ? '<script type="module" src="/live-grid.js"></script>'
      : '<script src="/share-links.js"></script>') +
    "</body></html>"
  );
}
