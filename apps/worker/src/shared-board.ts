import {
  boardRows,
  publicBoard,
  digest,
  type Board,
  type Resource,
} from "@luma/contracts";
type Load = (id: string) => Promise<Resource | undefined>;
export async function projection(b: Board, load: Load) {
  const board = publicBoard(b);
  if (!board.tiles.length) throw Error("没有可分享组件");
  const tables: Resource[] = [];
  const signatures = [];
  for (const s of board.sources) {
    const t = await load(s.table);
    if (t?.kind !== "table" || t.detailOf || t.deleted)
      throw Error("数据源不可用");
    tables.push(t);
    signatures.push([
      t.fields?.map((f) => [f.id, f.type]),
      t.views?.find((v) => v.id === s.view),
    ]);
  }
  return { signature: digest([board, signatures]), board, tables };
}
export function renderBoard(
  title: string,
  p: Awaited<ReturnType<typeof projection>>,
  icon?: string,
) {
  const rows = p.board.tiles.some((t) => t.type !== "text")
    ? boardRows(p.board, p.tables, true)
    : [];
  const data = JSON.stringify({
    title,
    icon,
    board: { ...p.board, sources: [] },
    rows,
  }).replaceAll("<", "\\u003c");
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Luma · 工作台</title><link rel="stylesheet" href="/share-board.css"><body><main id="board"></main><script type="application/json" id="payload">' +
    data +
    '</script><script src="/share-board.js" defer></script></body></html>'
  );
}
