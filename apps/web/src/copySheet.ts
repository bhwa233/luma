import type { SheetResource } from "@luma/contracts";
// Inverse fields belong to the original table. A copy must not take over
// that binding. Self links, including tree parents, stay inside the copy.
export function copySheetData(table: SheetResource, id: string, full: boolean) {
  const ids = new Map(table.rows.map((r) => [r.id, crypto.randomUUID()]));
  const fields = table.fields?.map((f) => ({
    ...f,
    inverse: undefined,
    targetTable: f.targetTable === table.id ? id : f.targetTable,
  }));
  const rows = full
    ? table.rows.map((r) => {
        const cells = { ...r.cells };
        for (const f of table.fields ?? []) {
          if (f.inverse) delete cells[f.id];
          else if (
            f.type === "relation" &&
            f.targetTable === table.id &&
            cells[f.id]
          ) {
            const links: string[] = JSON.parse(cells[f.id]);
            cells[f.id] = JSON.stringify(
              links.map((k) => ids.get(k)).filter(Boolean),
            );
          }
        }
        return {
          ...r,
          id: ids.get(r.id)!,
          parentId: r.parentId ? ids.get(r.parentId) : undefined,
          cells,
        };
      })
    : [];
  return { fields, rows };
}
