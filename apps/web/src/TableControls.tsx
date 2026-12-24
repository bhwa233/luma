import { ConfirmChange } from "./ConfirmChange";
import { MapPinned } from "lucide-react";
import { completeOptionColors, defaultSchedule } from "@luma/contracts";
import { ChartGantt, CalendarRange } from "lucide-react";
import { ChartColumn, LayoutDashboard } from "lucide-react";
import "./field-editor.css";
import { validationMessage } from "./validation";
import { FieldRules } from "./FieldRules";
import { canConstrain, writeSheet } from "@luma/contracts";
import {
  ChoiceDefault,
  DefaultValue,
  Setting,
  ToggleRow,
  TypeMenu,
  fieldIcons,
  tint,
} from "./FieldSettings";
import { inspectFormula } from "./derived";
import { samples, formulaError } from "./derived";
import { SortableOptions } from "./SortableOptions";
import { availableTitle } from "./tableNames";
import { lazy, Suspense, useRef, useLayoutEffect } from "react";
const FormulaEditor = lazy(() => import("./FormulaEditor"));
import { scalar } from "@luma/contracts";
import { tr } from "./i18n";
import { useContext } from "react";
import { Workspace } from "./workspace-context";
import { initialFields } from "./table-adapter";
import { displayFormula, encodeFormula, type Sheet } from "./derived";
import { convertColumn, displayValue } from "./field-values";
import { optionColor, defaultColor } from "./optionColors";
import { OptionColor } from "./OptionColor";
import { useState, type CSSProperties } from "react";
import {
  Columns3,
  CalendarDays,
  GalleryHorizontal,
  List,
  ClipboardList,
  TextAlignStart,
  TriangleAlert,
  ChevronDown,
  Plus,
  Table2,
  Pencil,
  Trash2,
} from "lucide-react";
import type { Field, TableView, Row, Resource } from "@luma/contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Option = { value: string; label: string; color?: string };
export function Picker({
  label,
  value,
  options,
  change,
  anchor,
  close,
}: {
  label: string;
  value: string;
  options: Option[];
  change: (value: string) => void;
  anchor?: CSSProperties;
  close?: () => void;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <Select
      items={options}
      value={value}
      defaultOpen={!!anchor}
      onOpenChange={(open) => {
        if (!open) close?.();
      }}
      onValueChange={(v) => {
        if (v !== null) change(v);
        close?.();
      }}
    >
      <SelectTrigger
        aria-label={label}
        style={anchor}
        className={anchor ? "absolute opacity-0" : "w-full"}
      >
        {!anchor && selected?.color && (
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: selected.color }}
          />
        )}
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="min-w-44 max-h-72 p-1"
      >
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.color && (
              <span
                aria-hidden
                className="size-2 shrink-0 self-center rounded-full"
                style={{ background: o.color }}
              />
            )}
            <span className="truncate">{o.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
export const fieldTypeLabels = {
  location: tr("地理位置"),
  button: tr("按钮"),
  relation: tr("跨表关联"),
  lookup: tr("查找引用"),
  formula: tr("公式"),
  attachment: tr("附件"),
  number: tr("数字"),
  check: tr("复选框"),
  url: tr("网址"),
  multi: tr("多选"),
  text: tr("文本"),
  choice: tr("单选"),
  date: tr("日期"),
  note: tr("关联笔记"),
};
function SettingPicker(props: Parameters<typeof Picker>[0]) {
  return (
    <Setting label={props.label}>
      <Picker {...props} />
    </Setting>
  );
}
export function FieldEditor({
  compact = false,
  tableId,
  fields,
  field,
  anchor,
  close,
  save,
  rows,
  notes,
}: {
  compact?: boolean;
  tableId: string;
  fields: Field[];
  field?: Field;
  anchor?: CSSProperties;
  close: () => void;
  rows: Row[];
  notes: Resource[];
  save: (
    f: Field,
    edits: ReturnType<typeof convertColumn>,
    renames: Map<string, string>,
  ) => void;
}) {
  const [open, setOpen] = useState(!!field || !!anchor);
  const [problem, report] = useState("");
  const [name, setName] = useState(field?.title ?? "");
  const [type, setType] = useState<Field["type"]>(field?.type ?? "text");
  const tables = useContext(Workspace).items.filter(
    (i): i is Sheet => i.kind === "table",
  );
  const [config, configure] = useState<Partial<Field>>(field ?? {});
  const [expr, expression] = useState(
    displayFormula(field?.formula ?? "", fields),
  );
  const formula = encodeFormula(expr, fields);
  const [editingFormula, editFormula] = useState(false);
  const analysis = inspectFormula(formula, fields, field?.id);
  const workspace = useContext(Workspace);
  const flows =
    tables
      .find((t) => t.id === tableId)
      ?.workflows?.filter((w) => w.live?.trigger === "manual" && w.enabled) ??
    [];
  const previewTable: Sheet = {
    id: tableId,
    fields,
    rows,
    title: "",
    parent: null,
    revision: 0,
    kind: "table",
  };
  const links = fields.filter(
    (f) => f.type === "relation" && f.id !== field?.id,
  );
  const link = links.find((f) => f.id === config.relation) ?? links[0];
  const dest =
    tables.find(
      (t) =>
        t.id === (type === "lookup" ? link?.targetTable : config.targetTable),
    ) ?? (type === "relation" ? tables[0] : undefined);
  const outputs = dest ? (dest.fields ?? initialFields) : [];
  const sources = outputs.filter(
    (f) =>
      f.type === "relation" &&
      !f.inverse &&
      f.targetTable === tableId &&
      !(dest?.id === tableId && field?.id === f.id),
  );
  const output = outputs.find((f) => f.id === config.targetField) ?? outputs[0];
  const picker = (
    label: string,
    list: { id: string; title: string }[],
    id: string,
    change: (v: string) => void,
  ) => (
    <SettingPicker
      label={label}
      value={id}
      options={list.map((v) => ({ value: v.id, label: v.title }))}
      change={change}
    />
  );
  const [seed, resetSeed] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState(
    () =>
      field?.options?.map((v, i) => ({
        id: field.optionIds?.[i] ?? crypto.randomUUID(),
        color: optionColor(field, i),
        fixed: true,
        original: v,
        value: v,
      })) ?? [],
  );
  const [descriptionOpen, describe] = useState(!!field?.description);
  // Track defaults by option ID until the draft is saved, so renames and moves are lossless.
  const [defaults, setDefaults] = useState(() => {
    const values = new Set(
      field?.defaultValue?.split(/[,，]/).map((v) => v.trim()),
    );
    return items
      .filter((item) => values.has(item.value))
      .map((item) => item.id);
  });
  const isChoice = type === "choice" || type === "multi";
  const defaultValue = isChoice
    ? items
        .filter((item) => defaults.includes(item.id))
        .map((item) => item.value.trim())
        .filter(Boolean)
        .join("，")
    : config.defaultValue;
  const Icon = fieldIcons[type];
  const options = items.map((o) => o.value.trim()).filter(Boolean);
  const fallback = availableTitle(fieldTypeLabels[type], fields);
  const title = name.trim() || (!field ? fallback : "");
  const duplicate = fields.some((f) => f.id !== field?.id && f.title === title);
  const repeated =
    (type === "choice" || type === "multi") &&
    new Set(options).size !== options.length;
  let invalidDefault = false;
  if (defaultValue && !(type === "date" && defaultValue === "@today"))
    try {
      scalar(
        {
          display: config.display,
          ratingMax: config.ratingMax,
          type,
          title,
          id: "",
          options,
        },
        defaultValue,
      );
    } catch {
      invalidDefault = true;
    }
  const invalid =
    invalidDefault ||
    (type === "button" && !flows.some((w) => w.id === config.flowId)) ||
    (type === "relation" && !dest) ||
    (type === "lookup" && (!link || !output)) ||
    (type === "formula" && !!analysis.error) ||
    !title ||
    duplicate ||
    repeated;
  const draft: Field = {
    description: config.description,
    constraints:
      config.system || config.inverse ? undefined : config.constraints,
    ...(type === "button"
      ? {
          flowId: config.flowId,
          buttonLabel: config.buttonLabel,
          buttonColor: config.buttonColor,
          buttonIcon: config.buttonIcon,
        }
      : {}),
    ...(type === "check" ? { checkDisplay: config.checkDisplay } : {}),
    ...(type === "date" ? { dateFormat: config.dateFormat } : {}),
    ...(type === "text"
      ? { multiline: config.multiline, sparkline: config.sparkline || undefined }
      : {}),
    ...(type === "number"
      ? {
          display: config.system ? undefined : config.display,
          ratingMax: config.ratingMax,
          currency: config.currency,
          format: config.format,
          precision: config.precision,
        }
      : {}),
    ...(type === "text" || type === "number" ? { system: config.system } : {}),
    ...(["text", "number", "date", "check", "choice", "multi"].includes(type) &&
    !config.system
      ? { defaultValue: defaultValue || undefined }
      : {}),
    id: field?.id ?? "",
    title,
    type,
    ...(type === "relation"
      ? {
          targetTable: dest?.id,
          single: config.single,
          inverse: config.inverse,
          candidateView: config.candidateView,
          candidateLabel: config.candidateLabel,
        }
      : type === "lookup"
        ? {
            relation: link?.id,
            targetField: output?.id,
            aggregate: config.aggregate,
          }
        : type === "formula"
          ? {
              formula,
              dependencies: analysis.refs,
            }
          : {}),
    ...(type === "choice" || type === "multi"
      ? {
          options,
          colors: items.filter((o) => o.value.trim()).map((o) => o.color),
          optionIds: items.filter((o) => o.value.trim()).map((o) => o.id),
        }
      : {}),
  };
  const renames = new Map(
    items.filter((i) => i.original).map((i) => [i.original, i.value.trim()]),
  );
  const edits = convertColumn(rows, notes, field, draft, renames);
  const lost = edits.filter((e) => !e.after).length;
  function newOptions(values: string[], replacing = -1) {
    const retained = items.filter((_, i) => i !== replacing);
    const colors = completeOptionColors(
      field?.id ?? seed,
      values,
      [],
      retained.map((i) => i.color),
    );
    return values.map((value, i) => ({
      id: crypto.randomUUID(),
      color: colors[i],
      original: "",
      fixed: false,
      value,
    }));
  }
  function changeOption(index: number, value: string, rest: string[] = []) {
    const item = items[index];
    const extra = newOptions(
      item.fixed ? rest : [value, ...rest],
      item.fixed ? -1 : index,
    );
    const color = item.fixed ? item.color : extra.shift()!.color;
    setItems([
      ...items.slice(0, index),
      { ...item, value, color },
      ...extra,
      ...items.slice(index + 1),
    ]);
  }
  function changeType(next: Field["type"]) {
    configure({ description: config.description });
    if (!isChoice || !["choice", "multi"].includes(next)) setDefaults([]);
    else if (next === "choice") setDefaults(defaults.slice(0, 1));
    setType(next);
    if ((next === "choice" || next === "multi") && !items.length) {
      const unique = field
        ? [
            ...new Set(
              rows
                .map((r) => displayValue(field, r.cells[field.id] ?? "", notes))
                .filter(Boolean),
            ),
          ]
        : [];
      setItems(newOptions(unique.length ? unique : [""]));
    }
  }
  function dismiss() {
    setOpen(false);
    setName("");
    report("");
    setType("text");
    setItems([]);
    resetSeed(crypto.randomUUID());
    describe(false);
    setDefaults([]);
    editFormula(false);
    configure({});
    expression("");
    close();
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= items.length) return;
    const list = [...items];
    list.splice(to, 0, ...list.splice(from, 1));
    setItems(list);
  }
  return (
    <Popover
      triggerId={field?.id}
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : dismiss())}
    >
      <PopoverTrigger
        id={field?.id}
        render={<Button variant="ghost" size="sm" />}
        title={field || anchor ? undefined : tr("新增字段")}
        style={anchor}
        className={anchor ? "absolute opacity-0" : ""}
        aria-label={field ? tr("编辑字段") : anchor ? tr("插入列") : tr("新增字段")}
      >
        {!field && (
          <>
            <Plus />
            {!compact && tr("字段")}
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align={field ? "start" : "end"}
        aria-label={tr("字段设置")}
        className="field-panel"
      >
        <form
          className="field-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            const after = { ...draft, id: field?.id ?? seed };
            if (after.constraints) {
              const changes = new Map(edits.map((e) => [e.recordId, e.after]));
              const raw = writeSheet(
                {
                  ...previewTable,
                  fields: field
                    ? fields.map((f) => (f.id === field.id ? after : f))
                    : [...fields, after],
                  rows: rows.map((r) =>
                    changes.has(r.id)
                      ? {
                          ...r,
                          cells: { ...r.cells, [after.id]: changes.get(r.id)! },
                        }
                      : r,
                  ),
                },
                { op: "command", label: "" },
              )[0];
              const issue = validationMessage(raw);
              if (issue) return report(issue);
            }
            save(after, edits, renames);
            dismiss();
          }}
        >
          <div className="field-scroll">
            <label className="field-name">
              <Icon />
              <Input
                autoFocus
                plain
                aria-label={tr("字段名称")}
                placeholder={field ? tr("字段名称") : fallback}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {duplicate && <small role="alert">{tr("字段名称已存在")}</small>}
            <TypeMenu
              allowed={workspace.guest?(field?[field.type]:["text","multi","choice","date","number","check","url"]):undefined}
              labels={fieldTypeLabels}
              value={type}
              change={changeType}
            />
            {!workspace.guest&&<><div className="field-config">
              {["text", "number"].includes(type) && (
                <SettingPicker
                  label={tr("字段用途")}
                  value={
                    config.system ??
                    (config.multiline ? "long" : config.sparkline ? "sparkline" : "normal")
                  }
                  options={[
                    { value: "normal", label: tr("普通字段") },
                    ...(type === "number"
                      ? [{ value: "serial", label: tr("自动编号") }]
                      : [
                          { value: "long", label: tr("长文本") },
                          { value: "sparkline", label: tr("迷你趋势图") },
                          { value: "creator", label: tr("创建人") },
                          { value: "modifier", label: tr("修改人") },
                          { value: "created", label: tr("创建时间") },
                          { value: "modified", label: tr("最后修改时间") },
                        ]),
                  ]}
                  change={(v) =>
                    configure({
                      ...config,
                      system: [
                        "serial",
                        "created",
                        "modified",
                        "creator",
                        "modifier",
                      ].includes(v)
                        ? (v as Field["system"])
                        : undefined,
                      multiline: v === "long",
                      sparkline: v === "sparkline",
                      defaultValue: undefined,
                    })
                  }
                />
              )}
              {type === "date" && (
                <SettingPicker
                  label={tr("日期格式")}
                  value={config.dateFormat ?? "iso"}
                  change={(v) =>
                    configure({
                      ...config,
                      dateFormat:
                        v === "iso" ? undefined : (v as Field["dateFormat"]),
                    })
                  }
                  options={[
                    { value: "iso", label: "2026-01-02" },
                    { value: "short", label: "01-02" },
                    { value: "slash", label: "2026/01/02" },
                    { value: "local", label: tr("本地日期") },
                  ]}
                />
              )}
              {type === "button" && (
                <>
                  <Setting label={tr("按钮文本")}>
                    <Input
                      plain
                      maxLength={50}
                      placeholder={tr("运行")}
                      value={config.buttonLabel ?? ""}
                      onChange={(e) =>
                        configure({ ...config, buttonLabel: e.target.value })
                      }
                    />
                  </Setting>
                  <SettingPicker
                    label={tr("按钮图标")}
                    value={config.buttonIcon ?? "play"}
                    options={["play", "bolt", "check"].map((value, i) => ({
                      value,
                      label: ["▶", "ϟ", "✓"][i],
                    }))}
                    change={(v) =>
                      configure({
                        ...config,
                        buttonIcon: v as Field["buttonIcon"],
                      })
                    }
                  />
                  <Setting label={tr("按钮颜色")}>
                    <input
                      type="color"
                      value={
                        config.buttonColor ??
                        document.documentElement.dataset.accent ??
                        "#8B5CF6"
                      }
                      onChange={(e) =>
                        configure({ ...config, buttonColor: e.target.value })
                      }
                    />
                  </Setting>
                  {flows.length ? (
                    <SettingPicker
                      label={tr("手动工作流")}
                      value={config.flowId ?? ""}
                      options={[
                        { value: "", label: tr("请选择") },
                        ...flows.map((w) => ({
                          value: w.id,
                          label: w.live!.name,
                        })),
                      ]}
                      change={(flowId) => configure({ ...config, flowId })}
                    />
                  ) : (
                    <small>{tr("请先发布并启用手动工作流")}</small>
                  )}
                </>
              )}
              {type === "check" && (
                <SettingPicker
                  label={tr("显示方式")}
                  value={config.checkDisplay ?? "checkbox"}
                  options={[
                    { value: "checkbox", label: tr("复选框") },
                    { value: "switch", label: tr("开关") },
                    { value: "radio", label: tr("单选标记") },
                  ]}
                  change={(value) =>
                    configure({ ...config, checkDisplay: value as Field["checkDisplay"] })
                  }
                />
              )}
              {type === "number" && !config.system && (
                <div>
                  <SettingPicker
                    label={tr("数字格式")}
                    value={config.display ?? config.format ?? "raw"}
                    options={[
                      "raw",
                      "decimal",
                      "percent",
                      "currency",
                      "progress",
                      "ring",
                      "stars",
                      "hearts",
                    ].map((value, i) => ({
                      value,
                      label: tr(
                        [
                          "原始数字",
                          "千分位",
                          "百分比",
                          "货币",
                          "进度条",
                          "进度环",
                          "评分 · 星星",
                          "评分 · 爱心",
                        ][i],
                      ),
                    }))}
                    change={(v) =>
                      configure({
                        ...config,
                        format: ["decimal", "percent", "currency"].includes(v)
                          ? (v as Field["format"])
                          : undefined,
                        display: [
                          "progress",
                          "ring",
                          "stars",
                          "hearts",
                        ].includes(v)
                          ? (v as Field["display"])
                          : undefined,
                      })
                    }
                  />
                  {config.format === "currency" && (
                    <SettingPicker
                      label={tr("币种")}
                      value={config.currency ?? "CNY"}
                      options={[
                        "CNY",
                        "USD",
                        "EUR",
                        "JPY",
                        "GBP",
                        "HKD",
                        "CAD",
                        "AUD",
                      ].map((value) => ({ value, label: value }))}
                      change={(currency) => configure({ ...config, currency })}
                    />
                  )}
                  {config.display === "stars" || config.display === "hearts" ? (
                    <SettingPicker
                      label={tr("满分")}
                      value={String(config.ratingMax ?? 5)}
                      options={Array.from({ length: 10 }, (_, i) => ({
                        value: String(i + 1),
                        label: String(i + 1),
                      }))}
                      change={(v) =>
                        configure({ ...config, ratingMax: Number(v) })
                      }
                    />
                  ) : config.display ? (
                    <small>{tr("进度范围 0–100")}</small>
                  ) : (
                    <SettingPicker
                      label={tr("小数位")}
                      value={String(config.precision ?? 2)}
                      options={[0, 1, 2, 3, 4, 5, 6].map((n) => ({
                        value: String(n),
                        label: n + " " + tr("小数位"),
                      }))}
                      change={(v) =>
                        configure({ ...config, precision: Number(v) })
                      }
                    />
                  )}
                </div>
              )}
              {config.format && type === "number" && !config.system && (
                <Setting label={tr("预览")}>
                  <span>
                    {new Intl.NumberFormat(undefined, {
                      style: config.format,
                      currency: config.currency ?? "CNY",
                      minimumFractionDigits: config.precision ?? 2,
                      maximumFractionDigits: config.precision ?? 2,
                    }).format(config.format === "percent" ? 0.25 : 1234)}
                  </span>
                </Setting>
              )}
              {config.system && (
                <p className="field-help">
                  {tr(
                    {
                      creator: "自动记录创建人",
                      modifier: "自动记录修改人",
                      serial: "新记录自动生成编号",
                      created: "创建记录时自动填入",
                      modified: "记录修改时自动更新",
                    }[config.system],
                  )}
                </p>
              )}
              {type === "relation" && dest && (
                <>
                  {picker(tr("目标表"), tables, dest.id, (targetTable) =>
                    configure({
                      ...config,
                      targetTable,
                      inverse: undefined,
                      candidateView: undefined,
                      candidateLabel: undefined,
                    }),
                  )}
                  {picker(
                    tr("候选记录范围"),
                    [{ id: "", title: tr("全部记录") }, ...(dest.views ?? [])],
                    config.candidateView ?? "",
                    (id) =>
                      configure({ ...config, candidateView: id || undefined }),
                  )}
                  {picker(
                    tr("辅助显示字段"),
                    [
                      { id: "", title: tr("不显示") },
                      ...outputs.filter(
                        (f) => !["attachment", "button"].includes(f.type),
                      ),
                    ],
                    config.candidateLabel ?? "",
                    (id) =>
                      configure({ ...config, candidateLabel: id || undefined }),
                  )}
                  {(sources.length > 0 || config.inverse) && (
                    <SettingPicker
                      label={tr("关联方向")}
                      options={[
                        { value: "", label: tr("手动关联") },
                        ...sources.map((f) => ({
                          value: f.id,
                          label: tr("反向关联") + " · " + f.title,
                        })),
                      ]}
                      value={config.inverse ?? ""}
                      change={(v) =>
                        configure({
                          ...config,
                          inverse: v || undefined,
                          single: false,
                        })
                      }
                    />
                  )}
                  <ToggleRow
                    label={tr("仅限一条关联")}
                    disabled={!!config.inverse}
                    on={!!config.single}
                    toggle={() =>
                      configure({ ...config, single: !config.single })
                    }
                  />
                </>
              )}
              {type === "lookup" &&
                (link && output ? (
                  <>
                    {picker(tr("关联字段"), links, link.id, (relation) =>
                      configure({
                        ...config,
                        relation,
                        targetField: undefined,
                      }),
                    )}
                    {picker(tr("目标列"), outputs, output.id, (targetField) =>
                      configure({ ...config, targetField }),
                    )}
                    <SettingPicker
                      label={tr("汇总方式")}
                      value={config.aggregate ?? "values"}
                      options={[
                        "values",
                        "unique",
                        "count",
                        "sum",
                        "avg",
                        "min",
                        "max",
                      ].map((value, i) => ({
                        value,
                        label: tr(
                          [
                            "原值",
                            "去重",
                            "计数",
                            "求和",
                            "平均值",
                            "最小值",
                            "最大值",
                          ][i],
                        ),
                      }))}
                      change={(aggregate) =>
                        configure({ ...config, aggregate })
                      }
                    />
                  </>
                ) : (
                  <small role="alert">{tr("请先创建跨表关联")}</small>
                ))}
              {type === "formula" && (
                <>
                  <div className="field-expression">
                    <div className="flex justify-between items-center">
                      <small>{tr("公式表达式")}</small>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="text-[var(--blue)]"
                        onClick={() => editFormula(true)}
                      >
                        {tr("编辑公式")}
                      </Button>
                    </div>
                    <Input
                      plain
                      aria-label={tr("公式表达式")}
                      placeholder={tr("DATE_DIFF({截止日期}, TODAY())")}
                      value={expr}
                      onChange={(e) => expression(e.target.value)}
                    />
                  </div>
                  <small className="break-all">
                    {tr("首行预览")} ·{" "}
                    {!analysis.error
                      ? samples(
                          previewTable,
                          workspace.items,
                          formula,
                          field?.id,
                        )[0]
                      : "—"}
                  </small>
                  {editingFormula && (
                    <Suspense fallback={null}>
                      <FormulaEditor
                        initial={expr}
                        table={previewTable}
                        items={workspace.items}
                        self={field?.id}
                        close={() => editFormula(false)}
                        save={(v) => {
                          expression(v);
                          editFormula(false);
                        }}
                      />
                    </Suspense>
                  )}
                  {expr && !!analysis.error && (
                    <small role="alert">{formulaError(analysis.error)}</small>
                  )}
                </>
              )}
              {(type === "choice" || type === "multi") && (
                <div>
                  <div className="field-section">{tr("选项")}</div>
                  <SortableOptions items={items} move={move}>
                    {(i) => {
                      const item = items[i];
                      return (
                        <>
                          <Input
                            plain
                            className="field-tag"
                            style={tint(item.color)}
                            autoFocus={
                              !item.original &&
                              !item.value &&
                              i === items.length - 1
                            }
                            onFocus={(e) => e.target.select()}
                            onKeyDown={(e) => {
                              if (
                                e.key === "Enter" &&
                                !e.nativeEvent.isComposing
                              ) {
                                e.preventDefault();
                                e.currentTarget.blur();
                              }
                            }}
                            aria-label={
                              fieldTypeLabels[type] +
                              tr("选项") +
                              (i ? " " + (i + 1) : "")
                            }
                            value={item.value}
                            placeholder={tr("选项名称")}
                            onChange={(e) => {
                              const [value, ...rest] =
                                e.target.value.split(/[,，]/);
                              changeOption(i, value, rest);
                            }}
                          />
                          <OptionColor
                            index={i}
                            name={item.value}
                            rename={(value) => changeOption(i, value)}
                            remove={() => {
                              setItems(items.filter((o) => o !== item));
                              setDefaults(
                                defaults.filter((id) => id !== item.id),
                              );
                            }}
                            value={item.color}
                            reset={defaultColor(i, field?.id, item.id)}
                            onChange={(color) =>
                              setItems(
                                items.map((o) =>
                                  o === item ? { ...o, color, fixed: true } : o,
                                ),
                              )
                            }
                          />
                        </>
                      );
                    }}
                  </SortableOptions>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="field-add"
                    onClick={() => setItems([...items, ...newOptions([""])])}
                  >
                    <Plus />
                    {tr("添加选项")}
                  </Button>
                  {repeated && (
                    <small role="alert">{tr("选项名称不能重复")}</small>
                  )}
                </div>
              )}
            </div>
            <div className="field-extra">
              {canConstrain(draft) && (
                <FieldRules
                  close={dismiss}
                  field={draft}
                  fields={fields}
                  table={previewTable}
                  change={(constraints) => {
                    report("");
                    configure({ ...config, constraints });
                  }}
                />
              )}
              {problem && (
                <small role="alert" className="text-destructive">
                  {problem}
                </small>
              )}
              {isChoice ? (
                <ChoiceDefault
                  items={items}
                  selected={defaults}
                  set={setDefaults}
                  multiple={type === "multi"}
                />
              ) : (
                ["text", "number", "date", "check"].includes(type) &&
                !config.system && (
                  <DefaultValue
                    type={type}
                    value={config.defaultValue ?? ""}
                    change={(defaultValue) =>
                      configure({ ...config, defaultValue })
                    }
                  />
                )
              )}
              {invalidDefault && (
                <small role="alert">{tr("默认值格式有误")}</small>
              )}
              {descriptionOpen ? (
                <textarea
                  autoFocus={!field?.description}
                  aria-label={tr("字段说明")}
                  placeholder={tr("字段说明")}
                  rows={2}
                  value={config.description ?? ""}
                  onChange={(e) =>
                    configure({ ...config, description: e.target.value })
                  }
                />
              ) : (
                <Button
                  variant="plain"
                  type="button"
                  className="field-action field-description"
                  onClick={() => describe(true)}
                >
                  <TextAlignStart />
                  {tr("添加字段说明")}
                </Button>
              )}
            </div></>}
          </div>
          {lost > 0 && (
            <div role="alert" className="field-warning">
              <TriangleAlert className="size-4 shrink-0 text-amber-500" />
              {tr("保存后，")}
              {lost} {tr("条无法转换的值将被清空。")}
            </div>
          )}
          <div className="field-footer">
            <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
              {tr("取消")}
            </Button>
            <Button type="submit" size="sm" disabled={invalid}>
              {field ? (lost ? tr("确认保存") : tr("保存")) : tr("创建字段")}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
const layouts = {
  map: { title: tr("地图"), icon: MapPinned },
  timeline: { title: tr("时间线"), icon: CalendarRange },
  gantt: { title: tr("甘特图"), icon: ChartGantt },
  chart: { title: tr("图表"), icon: ChartColumn },
  dashboard: { title: tr("仪表盘"), icon: LayoutDashboard },
  grid: { title: tr("表格"), icon: Table2 },
  board: { title: tr("看板"), icon: Columns3 },
  calendar: { title: tr("月历"), icon: CalendarDays },
  gallery: { title: tr("画册"), icon: GalleryHorizontal },
  list: { title: tr("列表"), icon: List },
  form: { title: tr("表单"), icon: ClipboardList },
};
export function Views({
  reorder,
  fields,
  views,
  view,
  select,
  save,
}: {
  fields: Field[];
  reorder: (v: TableView[]) => void;
  views: TableView[];
  view: TableView;
  select: (id: string) => void;
  save: (v: TableView | null) => void;
}) {
  const guest=useContext(Workspace)?.guest;const manage=!guest||guest==="full"
  const [removing, remove] = useState<string>();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "new" | "edit">("list");
  const [name, setName] = useState("");
  const [layout, layoutChange] =
    useState<NonNullable<TableView["layout"]>>("grid");
  const [key, setKey] = useState<string>();
  const fallback = availableTitle(layouts[layout].title, views);
  const title = name.trim() || (mode === "new" ? fallback : "");
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    const current = el?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (!el || !current) return;
    const diff =
      current.getBoundingClientRect().left - el.getBoundingClientRect().left;
    if (diff < 0) el.scrollLeft += diff;
    else if (diff + current.offsetWidth > el.clientWidth)
      el.scrollLeft += diff + current.offsetWidth - el.clientWidth;
  }, [view.id, views]);
  const choices = fields.filter((f) =>
    layout === "map"
      ? f.type === "location"
      : layout === "board"
        ? f.type === "choice"
        : layout === "calendar"
          ? f.type === "date"
          : false,
  );
  const layoutField = (choices.find((f) => f.id === key) ?? choices[0])?.id;
  const scheduled = layout === "timeline" || layout === "gantt";
  const schedule = scheduled
    ? (view.schedule ?? defaultSchedule(fields))
    : undefined;
  const invalid = scheduled
    ? !schedule
    : ["calendar", "map", "board"].includes(layout) && !layoutField;
  const duplicate = views.some(
    (v) => v.title === title && (mode === "new" || v.id !== view.id),
  );
  return (
    <>
      {" "}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setMode("list");
        }}
      >
        <div className="view-tabs">
          <div
            className="view-strip"
            role="group"
            ref={strip}
            aria-label={tr("表格视图")}
          >
            {views.map((v) => {
              const Icon = layouts[v.layout ?? "grid"].icon;
              const content = (
                <>
                  <Icon />
                  <span className="truncate">{v.title}</span>
                </>
              );
              return manage&&v.id === view.id ? (
                <PopoverTrigger
                  key={v.id}
                  render={<Button variant="ghost" size="sm" />}
                  title={v.title}
                  aria-pressed={true}
                  className="view-selector"
                  onClick={() => setMode("list")}
                >
                  {content}
                  <ChevronDown className="size-3" />
                </PopoverTrigger>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  key={v.id}
                  className="view-selector"
                  title={v.title}
                  aria-pressed={v.id===view.id}
                  onClick={() => {
                    select(v.id);
                    setOpen(false);
                  }}
                >
                  {content}
                </Button>
              );
            })}
          </div>
          {manage&&<PopoverTrigger
            render={<Button variant="ghost" size="sm" />}
            className="new-view"
            aria-label={tr("新建视图")}
            title={tr("新建视图")}
            onClick={() => {
              setName("");
              layoutChange("grid");
              setKey(undefined);
              setMode("new");
            }}
          >
            <Plus />
          </PopoverTrigger>}
        </div>
        <PopoverContent
          align="start"
          aria-label={tr("表格视图")}
          className="w-60 gap-1"
        >
          {mode === "list" ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  let title = view.title + tr("（副本）");
                  while (views.some((v) => v.title === title)) title += "+";
                  save({
                    ...structuredClone(view),
                    locked: false,
                    id: crypto.randomUUID(),
                    title,
                  });
                  setOpen(false);
                }}
              >
                {tr("复制当前视图")}
              </Button>
              {!guest && <div className="flex gap-1">
                {[-1, 1].map((d) => (
                  <Button
                    key={d}
                    size="xs"
                    variant="ghost"
                    disabled={
                      view.locked ||
                      view.readOnly ||
                      !views[views.indexOf(view) + d]
                    }
                    onClick={() => {
                      const list = [...views],
                        i = list.indexOf(view);
                      list.splice(i + d, 0, ...list.splice(i, 1));
                      reorder(list);
                    }}
                  >
                    {tr(d < 0 ? "上移视图" : "下移视图")}
                  </Button>
                ))}
              </div>}
              <Button
                variant="ghost"
                className="justify-start"
                onClick={() => {
                  setName(view.title);
                  layoutChange(view.layout ?? "grid");
                  setKey(view.layoutField);
                  setMode("edit");
                }}
              >
                <Pencil />
                {tr("编辑当前视图")}
              </Button>
            </>
          ) : (
            <form
              className="table-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!title || duplicate || invalid) return;
                save(
                  mode === "new"
                    ? {
                        id: crypto.randomUUID(),
                        title,
                        layout,
                        layoutField,
                        schedule: scheduled
                          ? defaultSchedule(fields)
                          : undefined,
                        filter: "",
                        sort: false,
                      }
                    : { ...view, title, layout, layoutField, schedule },
                );
                setOpen(false);
              }}
            >
              <Input
                aria-label={tr("视图名称")}
                placeholder={mode === "new" ? fallback : tr("视图名称")}
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Picker
                label={tr("视图布局")}
                value={layout}
                change={(v) => {
                  layoutChange(v as typeof layout);
                  setKey(undefined);
                }}
                options={Object.entries(layouts).filter(([k])=>!guest||k==="grid").map(([value, { title }]) => ({
                  value,
                  label: title,
                }))}
              />
              {layoutField && (
                <Picker
                  label={tr("布局字段")}
                  value={layoutField}
                  change={setKey}
                  options={choices.map((f) => ({
                    value: f.id,
                    label: f.title,
                  }))}
                />
              )}
              {invalid && (
                <small role="alert">
                  {layout === "map"
                    ? tr("请先添加地理位置字段")
                    : layout === "board"
                      ? tr("请先添加单选字段")
                      : tr("请先添加日期字段")}
                </small>
              )}
              {duplicate && <small role="alert">{tr("视图名称已存在")}</small>}
              <Button type="submit" disabled={!title || duplicate || invalid}>
                {mode === "new" ? tr("创建视图") : tr("保存")}
              </Button>
              {!guest && mode === "edit" && view.id !== "default" && (
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    remove(view.id);
                    setOpen(false);
                  }}
                >
                  <Trash2 />
                  {tr("删除视图，保留记录")}
                </Button>
              )}
            </form>
          )}
        </PopoverContent>
      </Popover>
      {removing === view.id && (
        <ConfirmChange
          title={"删除视图「" + view.title + "」？"}
          description="仅删除视图配置，表格记录会保留。可通过撤销恢复。"
          confirm="删除"
          danger
          dismiss={() => remove(undefined)}
          accept={() => {
            remove(undefined);
            save(null);
          }}
        />
      )}
    </>
  );
}
