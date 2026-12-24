import { Workspace } from "./workspace-context";
import { mergeDuplicates } from "@luma/contracts";
import { useContext, useState } from "react";
import {
  canConstrain,
  duplicateGroups,
  initialFields,
  applyRules,
  writeSheet,
  scalar,
  type Constraints,
  type Field,
  type SheetResource,
  type Row,
} from "@luma/contracts";
import { tr } from "./i18n";
import { ToggleRow } from "./FieldSettings";
import { Picker } from "./TableControls";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

import { validationMessage } from "./validation";
export function FieldRules({
  field,
  close,
  fields,
  table,
  change,
}: {
  field: Field;
  close: () => void;
  fields: Field[];
  table: SheetResource;
  change: (v: Constraints | undefined) => void;
}) {
  const { all, merge } = useContext(Workspace);
  const [failure, warn] = useState("");
  const [keep, select] = useState(new Map<string, string>());
  const indices = new Map(table.rows.map((r, i) => [r.id, i + 1]));
  function combine(ids: string[], keepId: string) {
    try {
      const raw = all.find((r) => r.id === table.id);
      if (raw?.kind !== "table") return;
      const selection = {
        fieldId: field.id,
        keepId,
        removeIds: ids.filter((id) => id !== keepId),
      };
      const { preview } = mergeDuplicates(raw, all, selection);
      const summary = [
        tr("保留主记录，删除其余重复记录。"),
        tr("行号") + " " + indices.get(keepId),
        tr("冲突字段保留主记录值") +
          " · " +
          (preview.conflicts.join("、") || "—"),
        tr("联动资源") +
          " · " +
          (preview.related
            .map((id) => all.find((r) => r.id === id)?.title || tr("记录详情"))
            .join("、") || "—"),
      ].join("\n");
      if (!window.confirm(summary)) return;
      merge(raw.id, selection, preview.token);
      close();
    } catch {
      warn(tr("无法合并，请检查记录与关联后重试"));
    }
  }
  const [duplicates, show] = useState(false);
  if (!canConstrain(field)) return null;
  const rule = field.constraints ?? {};
  const update = (patch: Constraints) => {
    const result = Object.fromEntries(
      Object.entries({ ...rule, ...patch }).filter(
        ([, v]) => v !== undefined && v !== false,
      ),
    );
    change(Object.keys(result).length ? result : undefined);
  };
  const conditions = fields.filter((f) => f.id !== field.id && canConstrain(f));
  const groups = duplicates && field.id ? duplicateGroups(table, field.id) : [];
  const text = ["text", "url"].includes(field.type);
  const range = (
    key: "min" | "max" | "minLength" | "maxLength",
    label: string,
  ) => (
    <Input
      type="number"
      step={text ? "1" : "any"}
      aria-label={label}
      placeholder={label}
      value={rule[key] ?? ""}
      onChange={(e) =>
        update({
          [key]: e.target.value === "" ? undefined : Number(e.target.value),
        })
      }
    />
  );
  return (
    <details className="field-validation py-2">
      <summary className="cursor-pointer text-sm">
        {tr("字段校验")}
        {field.constraints ? " · " + tr("已启用") : ""}
      </summary>
      <div className="grid gap-2 pt-2">
        <ToggleRow
          label={tr("必填")}
          disabled={false}
          on={!!rule.required}
          toggle={() => update({ required: !rule.required, when: undefined })}
        />
        {field.type !== "check" && (
          <ToggleRow
            label={tr("唯一值")}
            disabled={false}
            on={!!rule.unique}
            toggle={() => update({ unique: !rule.unique })}
          />
        )}
        {!rule.required && conditions.length > 0 && (
          <>
            <span className="text-xs text-muted-foreground">
              {tr("条件必填")}
            </span>
            <Picker
              label={tr("条件必填")}
              options={[
                { value: "", label: tr("不启用") },
                ...conditions.map((f) => ({ value: f.id, label: f.title })),
              ]}
              value={rule.when?.field ?? ""}
              change={(id) =>
                update({ when: id ? { field: id, equals: "" } : undefined })
              }
            />
            {rule.when && (
              <Input
                aria-label={tr("等于此值时必填")}
                placeholder={tr("等于此值时必填")}
                value={rule.when.equals}
                onChange={(e) =>
                  update({
                    when: { field: rule.when!.field, equals: e.target.value },
                  })
                }
              />
            )}
          </>
        )}
        {field.type === "number" && (
          <div className="flex gap-2">
            {range("min", tr("最小值"))}
            {range("max", tr("最大值"))}
          </div>
        )}
        {text && (
          <>
            <div className="flex gap-2">
              {range("minLength", tr("最短长度"))}
              {range("maxLength", tr("最长长度"))}
            </div>
            <Input
              aria-label={tr("正则表达式")}
              placeholder={tr("正则表达式")}
              maxLength={256}
              value={rule.pattern ?? ""}
              onChange={(e) => update({ pattern: e.target.value || undefined })}
            />
          </>
        )}
        {field.id &&
          canConstrain(fields.find((f) => f.id === field.id) ?? field) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => show(!duplicates)}
            >
              {tr("查找重复值")}
            </Button>
          )}
        {duplicates && (
          <div className="max-h-56 overflow-auto text-xs">
            {failure && <small role="alert">{failure}</small>}
            {groups.length
              ? groups.map((g) => (
                  <div className="duplicate-set break-all py-1" key={g.value}>
                    <div>
                      {g.value} · {tr("行号")}{" "}
                      {g.ids.map((id) => indices.get(id)).join(", ")}
                    </div>
                    <Picker
                      label={tr("保留记录")}
                      options={g.ids.map((id) => ({
                        value: id,
                        label:
                          tr("保留记录") +
                          " · " +
                          tr("行号") +
                          " " +
                          indices.get(id),
                      }))}
                      value={keep.get(g.value) ?? g.ids[0]}
                      change={(id) => select(new Map(keep).set(g.value, id))}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        combine(g.ids, keep.get(g.value) ?? g.ids[0])
                      }
                    >
                      {tr("合并重复记录")}
                    </Button>
                  </div>
                ))
              : tr("未发现重复值")}
          </div>
        )}
      </div>
    </details>
  );
}

export function checkNewRow(table: SheetResource, row: Row) {
  const before = writeSheet(table, { op: "command", label: "" })[0];
  const after = writeSheet(
    { ...table, rows: [...table.rows, row] },
    { op: "insert", row },
  )[0];
  return validationMessage(applyRules(before, after, "web"));
}

export function RequiredRecord({
  table,
  row,
  close,
  create,
}: {
  table: SheetResource;
  row: Row;
  close: () => void;
  create: (cells: Record<string, string>) => void;
}) {
  const fields = (table.fields ?? initialFields).filter(canConstrain);
  const [values, set] = useState(row.cells);
  const [error, warn] = useState(() => checkNewRow(table, row));
  function submit() {
    const cells = { ...values };
    for (const field of fields) {
      try {
        cells[field.id] = scalar(field, cells[field.id] ?? "");
      } catch {
        return warn(field.title + " · " + tr("输入格式有误"));
      }
    }
    const problem = checkNewRow(table, { ...row, cells });
    if (problem) return warn(problem);
    create(cells);
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="studio validation-form sm:max-w-md max-h-[85dvh] overflow-auto">
        <DialogTitle>{tr("填写新记录")}</DialogTitle>
        {fields.map((f) => (
          <div key={f.id} className="grid gap-1">
            <span>
              {f.title}
              {f.constraints?.required ? " *" : ""}
            </span>
            {f.type === "choice" ? (
              <Picker
                label={f.title}
                options={["", ...(f.options ?? [])].map((value) => ({
                  value,
                  label: value || tr("未填写"),
                }))}
                value={values[f.id] ?? ""}
                change={(v) => set({ ...values, [f.id]: v })}
              />
            ) : f.type === "check" ? (
              <input
                aria-label={f.title}
                type="checkbox"
                checked={values[f.id] === "1"}
                onChange={(e) =>
                  set({ ...values, [f.id]: e.target.checked ? "1" : "" })
                }
              />
            ) : (
              <Input
                aria-label={f.title}
                type={f.type === "date" ? "date" : "text"}
                placeholder={
                  f.type === "multi" ? f.options?.join("，") : f.description
                }
                value={values[f.id] ?? ""}
                onChange={(e) => set({ ...values, [f.id]: e.target.value })}
              />
            )}
          </div>
        ))}
        {error && (
          <small role="alert" className="text-destructive">
            {error}
          </small>
        )}
        <Button onClick={submit}>{tr("创建记录")}</Button>
      </DialogContent>
    </Dialog>
  );
}
