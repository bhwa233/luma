import { useRef } from "react";
import { Checkbox } from "@base-ui/react/checkbox";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Radio } from "@base-ui/react/radio";
import { Check } from "lucide-react";
import {
  journalVariables,
  loggable,
  renderJournal,
  validJournal,
  type Field,
  type Rule,
  type Journal,
} from "@luma/contracts";
import { Input } from "./ui/input";
import { InputGroup, InputGroupTextarea } from "./ui/input-group";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { Picker } from "./TableControls";
import { tr } from "./i18n";

export function JournalEditor({
  draft,
  fields,
  patch,
  cancel,
  submit,
}: {
  draft: Rule;
  fields: Field[];
  patch: (c: Partial<Rule>) => void;
  cancel: () => void;
  submit: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const journal = draft.journal!;
  const selected = journal.fields;
  const targets = fields.filter((f) => f.type === "text" && !f.system);
  const options = fields.filter((f) => loggable(f) && f.id !== draft.target);
  const change = (v: Partial<Journal>) =>
    patch({ journal: { ...journal, ...v } });
  function variable(name: string) {
    const el = input.current!;
    const token = "{{" + name + "}}";
    const end = el.selectionStart + token.length;
    patch({
      value:
        draft.value.slice(0, el.selectionStart) +
        token +
        draft.value.slice(el.selectionEnd),
    });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(end, end);
    });
  }
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <label className="grid gap-1">
        {tr("规则名称")}
        <Input
          value={draft.name}
          maxLength={500}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </label>
      <div className="grid gap-2">
        {tr("监听范围")}
        <RadioGroup
          aria-label={tr("监听范围")}
          className="flex flex-wrap gap-3"
          value={selected === "all" ? "all" : "some"}
          onValueChange={(v) => change({ fields: v === "all" ? "all" : [] })}
        >
          {["all", "some"].map((v) => (
            <label key={v} className="flex items-center gap-1.5">
              <Radio.Root
                className="grid size-4 place-items-center rounded-full border border-input data-checked:bg-primary"
                value={v}
              >
                <Radio.Indicator className="size-2 rounded-full bg-primary-foreground" />
              </Radio.Root>
              {tr(v === "all" ? "任意字段变化" : "指定字段变化")}
            </label>
          ))}
        </RadioGroup>
        {selected !== "all" && (
          <div className="flex max-h-36 flex-wrap gap-3 overflow-auto">
            {options.map((f) => (
              <label className="flex min-w-0 items-center gap-1.5" key={f.id}>
                <Checkbox.Root
                  className="grid size-4 shrink-0 place-items-center rounded border border-input data-checked:bg-primary data-checked:text-primary-foreground"
                  checked={selected.includes(f.id)}
                  onCheckedChange={(checked) =>
                    change({
                      fields: checked
                        ? [...selected, f.id]
                        : selected.filter((id) => id !== f.id),
                    })
                  }
                >
                  <Checkbox.Indicator>
                    <Check className="size-3" />
                  </Checkbox.Indicator>
                </Checkbox.Root>
                <span className="truncate">{f.title}</span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1">
          {tr("写入字段")}
          <Picker
            label={tr("写入字段")}
            value={draft.target}
            change={(target) =>
              patch({
                target,
                journal: {
                  ...journal,
                  fields:
                    selected === "all"
                      ? "all"
                      : selected.filter((k) => k !== target),
                },
              })
            }
            options={[
              ...(draft.target
                ? []
                : [{ value: "", label: tr("请选择文本字段") }]),
              ...targets.map((f) => ({ value: f.id, label: f.title })),
            ]}
          />
          {!targets.length && <small>{tr("请先添加普通文本字段")}</small>}
        </div>
        <div className="grid gap-1">
          {tr("追加位置")}
          <Tabs
            value={journal.position}
            onValueChange={(v) =>
              change({ position: v === "start" ? "start" : "end" })
            }
          >
            <TabsList className="w-full">
              <TabsTrigger value="start">{tr("开头")}</TabsTrigger>
              <TabsTrigger value="end">{tr("末尾")}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>
      <div className="grid gap-1">
        {tr("文本模板")}
        <InputGroup>
          <InputGroupTextarea
            className="p-2"
            aria-label={tr("文本模板")}
            rows={3}
            ref={input}
            value={draft.value}
            onChange={(e) => patch({ value: e.target.value })}
          />
        </InputGroup>
      </div>
      <div className="flex flex-wrap items-center gap-1 text-xs">
        {tr("插入变量")}
        {journalVariables.map((k) => (
          <Button
            key={k}
            variant="outline"
            size="xs"
            onClick={() => variable(k)}
          >
            + {tr(k)}
          </Button>
        ))}
      </div>
      <div className="grid gap-1">
        {tr("预览示例")}
        <div className="max-h-36 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted p-2 text-xs [overflow-wrap:anywhere]">
          {renderJournal(draft.value, {
            操作时间: "2026-12-25 15:30",
            变更字段: tr("状态"),
            变更前的值: tr("进行中"),
            变更后的值: tr("已完成"),
            操作来源: tr("手动编辑"),
          })}
        </div>
      </div>
      <small className="text-muted-foreground">
        {tr(
          "北京时间，精确到分钟。自动排除日志字段自身。分享日志列时，读者可以看到其中的历史值。",
        )}
      </small>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={cancel}>
          {tr("取消")}
        </Button>
        <Button
          disabled={!draft.name.trim() || !validJournal(draft, fields)}
          onClick={submit}
        >
          {tr("保存规则")}
        </Button>
      </div>
    </div>
  );
}
