import { FieldSelect } from "./BoardSelect";
import { useContext, useState, useMemo } from "react";
import { Workspace } from "./workspace-context";
import {
  initialFields,
  compatible,
  suggestedMapping,
  transferRecords,
  transferable,
  type SheetResource,
} from "@luma/contracts";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { tr } from "./i18n";
export function TransferRecords({
  source,
  ids,
  close,
}: {
  source: string;
  ids: string[];
  close: () => void;
}) {
  const { items, all, transfer } = useContext(Workspace);
  const from = all.find(
    (t): t is SheetResource => t.id === source && t.kind === "table",
  )!;
  const tables = items.filter(
    (t): t is SheetResource => t.kind === "table" && t.id !== source,
  );
  const [id, select] = useState(tables[0]?.id),
    [error, warn] = useState("");
  const to = tables.find((t) => t.id === id);
  const [custom, change] = useState<Record<string, string>>();
  const mapping = custom ?? (to ? suggestedMapping(from, to) : {});
  const request = { destination: id, recordIds: ids, mapping };
  const result = useMemo(() => {
    if (!to) return { error: tr("没有可用的目标表") };
    try {
      return { preview: transferRecords(from, all, request).preview };
    } catch (err) {
      return { error: tr((err as Error).message) };
    }
  }, [from, all, custom, id, ids]);
  const { preview } = result;
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="studio transfer-config sm:max-w-2xl max-h-[85vh] overflow-auto">
        <DialogTitle>
          {tr("跨表移动")} · {ids.length}
        </DialogTitle>
        <label>
          {tr("目标表")}{" "}
          <FieldSelect
            className="border p-2 rounded-lg"
            value={id}
            change={(nextValue) => {
              select(nextValue);
              change(undefined);
              warn("");
            }}
          >
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title || tr("未命名")}
              </option>
            ))}
          </FieldSelect>
        </label>
        {to &&
          (from.fields ?? initialFields).filter(transferable).map((f) => (
            <label className="grid grid-cols-2 gap-2 items-center" key={f.id}>
              {f.title}
              <FieldSelect
                className="border p-2 rounded-lg"
                aria-label={tr("映射") + " " + f.title}
                value={mapping[f.id] ?? ""}
                change={(nextValue) => {
                  const next = { ...mapping };
                  if (nextValue) next[f.id] = nextValue;
                  else delete next[f.id];
                  change(next);
                  warn("");
                }}
              >
                <option value="">{tr("保留到正文")}</option>
                {(to.fields ?? initialFields)
                  .filter((t) => compatible(f, t))
                  .map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.title}
                    </option>
                  ))}
              </FieldSelect>
            </label>
          ))}
        {preview && (
          <div className="transfer-summary grid gap-2">
            <p>{tr("将从来源表移除记录，保留历史版本。")}</p>
            <p>
              {tr("记录正文")} · {preview.details}
            </p>
            {!!preview.archived.length && (
              <p>
                {tr("保留到正文")} · {preview.archived.join("、")}
              </p>
            )}
          </div>
        )}
        {(error || result.error) && <p role="alert">{error || result.error}</p>}
        <Button
          disabled={!preview}
          onClick={() => {
            try {
              if (preview) {
                transfer(source, request, preview.token);
                close();
              }
            } catch (err) {
              warn(tr((err as Error).message));
            }
          }}
        >
          {tr("确认移动")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
