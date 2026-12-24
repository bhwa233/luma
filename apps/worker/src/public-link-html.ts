import { liveShell } from "./live-preview";
// Only the visitor projection belongs here, never the underlying workspace resource.
export function publicLinkHtml(data: unknown) {
  const live = (data as { live?: boolean }).live === true;
  const payload = JSON.stringify(data).replaceAll("<", "\\u003c");
  const head =
    '<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">';
  const initial =
    '<script id="public-data" type="application/json">' + payload + "</script>";
  const shell = live
    ? liveShell(data as Parameters<typeof liveShell>[0])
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
