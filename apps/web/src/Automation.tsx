import { JournalEditor } from "./JournalEditor";
import { journalDefault } from "@luma/contracts";
import { useState } from "react";
import { Recycle } from "./Recycle";
import Flows from "./Flows";
import { Zap } from "lucide-react";
import {
  scalar,
  validHistoryRule,
  type Rule,
  type SheetResource,
  type Field,
} from "@luma/contracts";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Picker } from "./TableControls";
export function Automation({
  table,
  fields,
  save,
}: {
  table: SheetResource;
  fields: Field[];
  save: (rules: Rule[]) => void;
}) {
  const [open, show] = useState(false),
    [draft, edit] = useState<Rule>();
  const [advanced, toggle] = useState(false);
  const rules = table.rules ?? [],
    simple = fields.filter(
      (f) =>
        !f.system &&
        !["formula", "attachment", "relation", "note", "lookup"].includes(
          f.type,
        ),
    );
  const opts = simple.map((f) => ({ value: f.id, label: f.title }));
  function patch(changes: Partial<Rule>) {
    if (draft) edit({ ...draft, ...changes });
  }
  function submit() {
    if (!draft) return;
    save(
      rules.some((r) => r.id === draft.id)
        ? rules.map((r) => (r.id === draft.id ? draft : r))
        : [...rules, draft],
    );
    edit(undefined);
  }
  function valid() {
    if (!draft?.name.trim()) return false;
    try {
      const target = simple.find((f) => f.id === draft.target)!;
      if (draft.value === "@history") return validHistoryRule(draft, simple);
      scalar(target, draft.value === "@today" ? "2026-01-01" : draft.value);
      return !!simple.find((f) => f.id === draft.watch);
    } catch {
      return false;
    }
  }
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => show(true)}>
        <Zap className="automation-bolt" />
        {tr("自动化")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          show(o);
          toggle(false);
          edit(undefined);
        }}
      >
        <DialogContent className="sm:max-w-2xl grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-auto">
          <DialogTitle>
            {tr(
              draft?.journal
                ? rules.some((r) => r.id === draft.id)
                  ? "编辑变更日志"
                  : "新建变更日志"
                : "自动化",
            )}
          </DialogTitle>
          {!draft && (
            <div className="flex gap-1">
              <Button
                variant={!advanced ? "secondary" : "ghost"}
                onClick={() => toggle(false)}
              >
                {tr("快捷规则")}
              </Button>
              <Button
                variant={advanced ? "secondary" : "ghost"}
                onClick={() => toggle(true)}
              >
                {tr("工作流")}
              </Button>
              {!advanced && <Recycle resource={table} flows />}
            </div>
          )}
          {advanced ? (
            <Flows initial={table.id} scoped close={() => show(false)} />
          ) : draft?.journal ? (
            <JournalEditor
              draft={draft}
              fields={fields}
              patch={patch}
              cancel={() => edit(undefined)}
              submit={submit}
            />
          ) : draft ? (
            <div className="grid gap-3">
              <Input
                placeholder={tr("规则名称")}
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <Picker
                label={tr("触发时机")}
                value={draft.trigger}
                options={[
                  { value: "change", label: tr("字段值变化") },
                  { value: "create", label: tr("新增记录") },
                ]}
                change={(trigger) =>
                  patch({ trigger: trigger as Rule["trigger"] })
                }
              />
              <div className="grid grid-cols-2 gap-2">
                <Picker
                  label={tr("触发字段")}
                  options={opts}
                  value={draft.watch}
                  change={(watch) => patch({ watch, equals: "" })}
                />
                <Input
                  placeholder={tr("等于，留空不限")}
                  value={draft.equals}
                  onChange={(e) => patch({ equals: e.target.value })}
                />
              </div>
              <small>{tr("将同一记录的字段设置为")}</small>
              <div className="grid grid-cols-2 gap-2">
                <Picker
                  label={tr("写入字段")}
                  options={opts}
                  value={draft.target}
                  change={(target) => patch({ target, value: "" })}
                />
                <Input
                  aria-label={tr("写入值")}
                  value={draft.value}
                  onChange={(e) => patch({ value: e.target.value })}
                />
              </div>
              <small>
                {tr(
                  "单选字段变化时可填 @history 将变更追加到文本字段（北京时间）。日期可填 @today，复选框填 1 或 0。留空清除。按列表顺序执行一次，不递归。",
                )}
              </small>
              {!valid() && <small>{tr("请检查规则名称和写入值")}</small>}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => edit(undefined)}>
                  {tr("取消")}
                </Button>
                <Button disabled={!valid()} onClick={submit}>
                  {tr("保存规则")}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {rules.map((r) => (
                <div key={r.id} className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    className="flex-1"
                    onClick={() => edit(r)}
                  >
                    {r.name}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      save(
                        rules.map((x) =>
                          x.id === r.id ? { ...x, enabled: !x.enabled } : x,
                        ),
                      )
                    }
                  >
                    {tr(r.enabled ? "停用" : "启用")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => save(rules.filter((x) => x.id !== r.id))}
                  >
                    {tr("删除")}
                  </Button>
                </div>
              ))}
              <Button
                disabled={!simple.length}
                onClick={() =>
                  edit({
                    id: crypto.randomUUID(),
                    trigger: "change",
                    name: "",
                    enabled: true,
                    watch: simple[0].id,
                    equals: "",
                    target: (simple[1] ?? simple[0]).id,
                    value: "",
                  })
                }
              >
                {tr("新建规则")}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  edit({
                    id: crypto.randomUUID(),
                    name: tr("变更日志"),
                    enabled: true,
                    trigger: "change",
                    watch: "__journal__",
                    equals: "",
                    target:
                      simple.find(
                        (f) =>
                          f.type === "text" &&
                          /^(变更日志|历史记录|日志|history|change log)$/i.test(
                            f.title,
                          ),
                      )?.id ?? "",
                    value: journalDefault,
                    journal: { fields: "all", position: "end" },
                  })
                }
              >
                {tr("新建变更日志")}
              </Button>
              <h3>{tr("最近执行")}</h3>
              <div className="max-h-56 overflow-auto">
                {table.runs?.map((run) => (
                  <div
                    key={run.revision + run.id}
                    className="py-2 text-xs border-b border-border"
                  >
                    {new Date(run.at).toLocaleString(locale)} · {run.name} ·{" "}
                    {run.source} · v{run.revision} · {run.rows} {tr("条记录")} ·{" "}
                    {tr(run.result === "ok" ? "成功" : "失败")}
                  </div>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
