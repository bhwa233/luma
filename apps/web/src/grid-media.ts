import type { Field, Row } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { TABLE_EVENT_TYPE, type ListTable } from "@visactor/vtable";
import { ids } from "@luma/formula";
import { previewType, urlOf } from "./asset-url";

type Preview = {
  kind: "image" | "video" | "audio";
  url: string;
  bytes: number;
};
export function gridMedia() {
  const visible = new Map<string, Preview>();
  const urls = new Map<string, Preview>();
  const key = (field: string, id: string) => JSON.stringify([field, id]);
  return {
    value: (field: string, id: string) => visible.get(key(field, id))?.url,
    type: (value: unknown) =>
      typeof value === "string" ? urls.get(value)?.kind : undefined,
    bind(
      table: ListTable,
      columns: Field[],
      db: LocalRepository,
      rows: () => Row[],
    ) {
      const fields = columns.flatMap((f, col) =>
        f.type === "attachment" ? [{ field: f.id, col }] : [],
      );
      if (!fields.length) return;
      let disposed = false,
        frame = 0,
        source: Row[] | undefined;
      let byId = new Map<string, Row>();
      const cache = new Map<string, Preview | null>();
      const pending = new Set<string>();
      let bytes = 0;
      let wanted = new Set<string>();
      function remove(file: Preview) {
        bytes -= file.bytes;
        urls.delete(file.url);
        URL.revokeObjectURL(file.url);
      }
      async function load(id: string) {
        pending.add(id);
        try {
          const asset = await db.asset(id);
          if (disposed || !wanted.has(id)) return;
          cache.set(id, null);
          if (!asset) return;
          const kind = previewType(asset.type).split("/")[0];
          if (kind !== "audio" && kind !== "image" && kind !== "video") return;
          // Bound decoded payloads. Oversized attachments are still available
          // through the normal attachment panel on demand.
          const size = asset.data.length * 0.75;
          if (size > 8 * 1024 * 1024 || bytes + size > 32 * 1024 * 1024) return;
          const file: Preview = { kind, url: urlOf(asset).url, bytes: size };
          cache.set(id, file);
          urls.set(file.url, file);
          bytes += size;
        } catch {
          if (!disposed && wanted.has(id)) cache.set(id, null);
        } finally {
          pending.delete(id);
          schedule();
        }
      }
      function refresh() {
        frame = 0;
        if (disposed || table.isReleased) return;
        const current = rows();
        if (source !== current) {
          source = current;
          byId = new Map(current.map((r) => [r.id, r]));
        }
        const vr = table.getBodyVisibleRowRange(),
          vc = table.getBodyVisibleColRange();
        const next = new Map<string, Preview>();
        wanted = new Set();
        const dirty: { row: number; col: number }[] = [];
        if (vr && vc)
          for (const { field, col } of fields) {
            if (
              (col < vc.colStart || col > vc.colEnd) &&
              col >= table.frozenColCount &&
              col < table.colCount - table.rightFrozenColCount
            )
              continue;
            for (
              let row = Math.max(vr.rowStart, table.columnHeaderLevelCount);
              row <= Math.min(vr.rowEnd, table.rowCount - 1);
              row++
            ) {
              const record = table.getCellOriginRecord(col, row);
              if (!record?.id) continue;
              const cell = key(field, record.id);
              const raw = byId.get(record.id)?.cells[field];
              const files = raw ? ids(raw) : [];
              // Mixed attachments keep the list of names rather than hiding files.
              const id = files.length === 2 ? files[0] : undefined;
              if (id) wanted.add(id);
              const file = id ? cache.get(id) : undefined;
              if (file) next.set(cell, file);
              if ((file || undefined) !== visible.get(cell))
                dirty.push({ col, row });
            }
          }
        for (const [id, file] of cache)
          if (!wanted.has(id)) {
            if (file) remove(file);
            cache.delete(id);
          }
        visible.clear();
        for (const [k, v] of next) visible.set(k, v);
        for (const id of wanted) {
          if (pending.size >= 2) break;
          if (!cache.has(id) && !pending.has(id)) void load(id);
        }
        for (const { col, row } of dirty) table.updateCellContent(col, row);
        if (dirty.length) table.render();
      }
      function schedule() {
        if (!disposed && !frame) frame = requestAnimationFrame(refresh);
      }
      function retry() {
        for (const [id, file] of cache) if (!file) cache.delete(id);
        schedule();
      }
      const token = table.on(TABLE_EVENT_TYPE.AFTER_RENDER, schedule);
      window.addEventListener("luma-asset", retry);
      schedule();
      return () => {
        disposed = true;
        cancelAnimationFrame(frame);
        table.off(token);
        window.removeEventListener("luma-asset", retry);
        for (const file of urls.values()) remove(file);
        visible.clear();
        cache.clear();
      };
    },
  };
}
