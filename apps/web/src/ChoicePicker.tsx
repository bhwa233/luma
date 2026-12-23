import { useId, useRef, useState, type CSSProperties } from "react";
import { Check, Plus, Search } from "lucide-react";
import type { Field } from "@luma/contracts";
import { tr } from "./i18n";
import { appendOption, optionColor } from "./optionColors";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export type ChoiceSave = (value: string, updated?: Field) => void;

export function ChoicePicker({
  field,
  value,
  anchor,
  save,
  close,
}: {
  field: Field;
  value: string;
  anchor: CSSProperties;
  save: ChoiceSave;
  close: () => void;
}) {
  const multiple = field.type === "multi";
  const [draft, setDraft] = useState(field);
  const [values, setValues] = useState(value ? value.split("，") : []);
  const [query, search] = useState("");
  const [focus, highlight] = useState<number>();
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const name = query.trim();
  const needle = name.toLocaleLowerCase();
  const options = draft.options ?? [];
  const matches = options
    .map((label, i) => ({ label, color: optionColor(draft, i) }))
    .filter((o) => o.label.toLocaleLowerCase().includes(needle));
  const exact = matches.find((o) => o.label.toLocaleLowerCase() === needle);
  const invalid = /[,，]/.test(name);
  const create = !!name && !invalid && !exact;
  const entries = [
    ...(!multiple && !name ? [{ label: "", color: "" }] : []),
    ...matches,
    ...(create ? [{ label: name, color: "" }] : []),
  ];
  const active =
    focus ??
    (name
      ? Math.max(
          0,
          entries.findIndex((o) => o.label === (exact?.label ?? name)),
        )
      : -1);
  function finish(next: Field, selected: string) {
    save(selected, next === field ? undefined : next);
    close();
  }
  function choose(label: string) {
    const next =
      label && !options.includes(label) ? appendOption(draft, label) : draft;
    if (!multiple) {
      finish(next, label);
      return;
    }
    setDraft(next);
    setValues((prev) =>
      prev.includes(label) ? prev.filter((v) => v !== label) : [...prev, label],
    );
    search("");
    highlight(undefined);
    input.current?.focus();
  }
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <PopoverTrigger
        className="absolute opacity-0"
        aria-label={field.title}
        style={anchor}
      />
      <PopoverContent
        align="start"
        data-slot="select-content"
        className="choice-sheet w-56 gap-1 max-h-[min(360px,var(--available-height))] p-1 overflow-hidden"
        initialFocus={input}
      >
        <div className="choice-title">
          <strong>{field.title}</strong>
          <Button size="sm" variant="ghost" onClick={close}>
            {tr("取消")}
          </Button>
        </div>
        <div className="flex items-center gap-2 px-2 border-b border-border pb-1">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <Input
            ref={input}
            plain
            className="min-w-0 w-full h-8 text-sm outline-none"
            role={multiple ? undefined : "combobox"}
            aria-expanded={multiple ? undefined : true}
            aria-controls={list}
            aria-activedescendant={
              entries[active] ? list + "-" + active : undefined
            }
            autoComplete="off"
            aria-label={tr("查找或创建选项")}
            placeholder={tr("查找或创建选项")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              highlight(undefined);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!entries.length) return;
                const i =
                  active < 0
                    ? e.key === "ArrowUp"
                      ? entries.length - 1
                      : 0
                    : (active +
                        (e.key === "ArrowUp" ? -1 : 1) +
                        entries.length) %
                      entries.length;
                highlight(i);
                document
                  .getElementById(list + "-" + i)
                  ?.scrollIntoView({ block: "nearest" });
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (entries[active]) choose(entries[active].label);
                else if (multiple && !name) finish(draft, values.join("，"));
              }
            }}
          />
        </div>
        <div
          id={list}
          role={multiple ? "group" : "listbox"}
          aria-label={field.title}
          className="overflow-y-auto min-h-0"
        >
          {entries.map(({ label, color }, i) => {
            const selected = multiple
              ? values.includes(label)
              : value === label;
            const isNew = !!label && !color;
            return (
              <Button
                type="button"
                key={label}
                id={list + "-" + i}
                role={multiple ? "button" : "option"}
                aria-selected={multiple ? undefined : selected}
                aria-pressed={multiple ? selected : undefined}
                variant="ghost"
                size="sm"
                className="choice-entry w-full h-8 justify-start gap-2 px-2 text-sm font-normal"
                data-active={i === active || undefined}
                onClick={() => choose(label)}
              >
                {isNew ? (
                  <Plus />
                ) : color ? (
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                ) : null}
                <span className="truncate">
                  {isNew
                    ? tr("创建") + "「" + label + "」"
                    : label || tr("清空")}
                </span>
                {selected && !isNew && <Check className="ml-auto" />}
              </Button>
            );
          })}
        </div>
        {invalid && (
          <small className="px-2 py-1 text-muted-foreground">
            {tr("选项名称不能包含逗号")}
          </small>
        )}
        {multiple && (
          <Button size="sm" onClick={() => finish(draft, values.join("，"))}>
            {tr("完成")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
