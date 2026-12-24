import type { gridMedia } from "./grid-media";
import { valueColors, selectRows, type TableView } from "@luma/contracts";
import { richValue } from "./RichFields";
import { contributions } from "./contributions";
import { tr } from "./i18n";
import { TYPES, type ColumnsDefine } from "@visactor/vtable";
import { InputEditor, TextAreaEditor } from "@visactor/vtable-editors";
import type { Resource, Field } from "@luma/contracts";

import { dots } from "./grid-theme";
export { headerHeight, rowHeight, gridTheme } from "./grid-theme";
export { initialFields } from "@luma/contracts";
// VTable owns focus, IME preparation and placement. React owns the shadcn input.
function editor(field: Field, mount: HTMLDivElement) {
  if (
    field.type === "text" &&
    field.multiline &&
    !field.system &&
    !field.display
  )
    return new (class extends TextAreaEditor {
      override createElement() {
        super.createElement();
        this.element?.setAttribute("aria-label", field.title);
        this.element?.setAttribute(
          "aria-keyshortcuts",
          "Shift+Enter Enter Escape",
        );
      }
    })();
  if (
    field.display ||
    field.system ||
    field.multiline ||
    !["text", "number", "url"].includes(field.type)
  )
    return;
  return new (class extends InputEditor {
    override prepareEdit(ctx: Parameters<InputEditor["prepareEdit"]>[0]) {
      // VTable defers IME preparation after selection, including right-clicks.
      // Do not let its invisible input steal focus from menus or PageFind.
      if (
        !ctx.container.isConnected ||
        ctx.container.closest("[data-suspend-grid-ime]")
      )
        return;
      super.prepareEdit(ctx);
      if (this.element?.style.opacity === "0")
        this.element.removeAttribute("aria-label");
    }
    override onStart(ctx: Parameters<InputEditor["onStart"]>[0]) {
      super.onStart(ctx);
      this.element?.setAttribute("aria-label", field.title);
    }
    override createElement() {
      this.container.appendChild(mount);
      mount.dataset.field = field.id;
      this.element = mount.querySelector("input")!;
      this.element.setAttribute("aria-label", field.title);
    }
    protected override ensureElementMounted(container: HTMLElement) {
      this.container = container;
      this.createElement();
    }
    override onEnd() {
      if (mount.dataset.field === field.id) mount.remove();
      this.element = undefined;
    }
  })();
}
// Evaluate each rule once per projected row set. Native rendering and column
// moves look up the result by record and field IDs, never visual row indices.
export function conditionalStyle(
  rows: (Record<string, string> & { id: string })[],
  fields: Field[],
  rules: TableView["highlights"],
) {
  if (!rules?.length) return;
  const records = rows.map((cells) => ({ id: cells.id, cells }));
  const compiled = rules.map((rule) => {
    const matches = selectRows(
      records,
      fields,
      {
        id: "",
        title: "",
        filter: "",
        sort: false,
        conditions: rule.conditions,
        matchAny: rule.any,
      },
      (r, key) => r.cells[key] ?? "",
    );
    const ids = new Set<string>();
    let min = Infinity,
      max = -Infinity;
    for (const { id, cells } of matches) {
      if (rule.mode === "scale") {
        const raw = rule.target && cells[rule.target];
        if (!raw?.trim() || !Number.isFinite(Number(raw))) continue;
        min = Math.min(min, Number(raw));
        max = Math.max(max, Number(raw));
      }
      ids.add(id);
    }
    return { rule, ids, min, max };
  });
  return ({ col, row, table }: TYPES.StylePropertyFunctionArg) => {
    if (row < table.columnHeaderLevelCount) return {};
    const record = table.getCellOriginRecord(col, row);
    if (!record?.id || record.vtableMerge) return {};
    const field = table.getHeaderField(col, table.columnHeaderLevelCount - 1);
    if (typeof field !== "string") return {};
    const style: { color?: string; bgColor?: string } = {};
    for (const { rule, ids, min, max } of compiled) {
      if ((rule.target && rule.target !== field) || !ids.has(record.id))
        continue;
      if (rule.mode === "text") style.color ??= rule.color;
      else if (!style.bgColor) {
        const bg = document.documentElement.dataset.theme === "dark" ? 28 : 255;
        let alpha = 0.2;
        if (rule.mode === "scale") {
          const ratio =
            max === min ? 0.5 : (Number(record[field]) - min) / (max - min);
          alpha = 0.08 + ratio * 0.32;
        }
        style.bgColor =
          "rgb(" +
          [1, 3, 5]
            .map((i) =>
              Math.round(
                bg * (1 - alpha) +
                  parseInt(rule.color.slice(i, i + 2), 16) * alpha,
              ),
            )
            .join(",") +
          ")";
      }
      if (style.color && style.bgColor) break;
    }
    return style;
  };
}
// Keep ordinary text visible when the whole value is not a numeric series.
function series(value: string) {
  const parts = value.trim().split(/\s*[,，;；]\s*|\s+/, 2049);
  if (
    parts.length < 2 ||
    parts.length > 2048 ||
    !parts.every((x) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x))
  )
    return value;
  const numbers = parts.map(Number);
  return numbers.every(Number.isFinite) ? numbers : value;
}
export function gridColumns(
  fields: Field[],
  notes: Resource[],
  mount: HTMLDivElement,
  widths: Record<string, number> = {},
  view?: TableView,
  all = fields,
  media?: ReturnType<typeof gridMedia>,
): ColumnsDefine {
  const titles = new Map(notes.map((n) => [n.id, n.title || tr("未命名笔记")]));
  function formatter(f: Field) {
    if (media && f.type === "attachment")
      return (row: Record<string, string>) =>
        media.value(f.id, row.id) ?? row[f.id] ?? "";
    if (f.type === "text" && f.sparkline)
      return (row: Record<string, string>) => series(row[f.id] ?? "");
    if (f.type === "check")
      return (row: Record<string, string>) => {
        const checked = row[f.id] === "1";
        // VTable consumes checked for the control and stringifies the same
        // value when copying a rectangular selection to the clipboard.
        return { checked, text: "", toString: () => (checked ? "☑" : "☐") };
      };
    if (
      f.display ||
      f.type === "button" ||
      f.type === "location" ||
      f.system === "creator" ||
      f.system === "modifier"
    )
      return (row: Record<string, string>) => richValue(f, row[f.id] ?? "");
    if (f.type === "date" && f.dateFormat)
      return (row: Record<string, string>) => {
        const v = row[f.id] ?? "";
        if (!v) return "";
        return f.dateFormat === "short"
          ? v.slice(5)
          : f.dateFormat === "slash"
            ? v.replaceAll("-", "/")
            : new Date(v + "T00:00:00").toLocaleDateString();
      };
    if (f.type === "number" && f.format) {
      const format = new Intl.NumberFormat(undefined, {
        style: f.format,
        currency: f.currency ?? "CNY",
        maximumFractionDigits: f.precision ?? 2,
        minimumFractionDigits: f.precision ?? 2,
      });
      return (row: Record<string, string>) =>
        row[f.id] ? format.format(Number(row[f.id])) : "";
    }
    const format = contributions.formatter(f.type);
    return format
      ? (row: Record<string, string>) => format(row[f.id] ?? "", titles)
      : undefined;
  }
  function cell(f: Field) {
    if (media && f.type === "attachment")
      return {
        cellType: ({ value }: TYPES.CellInfo) =>
          media.type(value) ?? ("text" as const),
        keepAspectRatio: true,
        clickToPreview: false,
        imageAutoSizing: false,
      };
    if (f.type === "text" && f.sparkline)
      return {
        cellType: ({ value }: TYPES.CellInfo) =>
          Array.isArray(value) ? ("sparkline" as const) : ("text" as const),
        sparklineSpec: () => ({
          type: "line" as const,
          pointShowRule: "none" as const,
          line: {
            style: {
              stroke: document.documentElement.dataset.accent ?? "#3b82f6",
              strokeWidth: 1.6,
            },
          },
        }),
      };
    const disable = !!view?.readOnly || !!f.system;
    if (f.type === "check") {
      if (f.checkDisplay === "radio")
        return { cellType: "radio", radioCheckType: "cell", disable } as const;
      if (f.checkDisplay === "switch")
        return { cellType: "switch", disable } as const;
      return { cellType: "checkbox", disable } as const;
    }
    if (f.type === "button")
      return {
        cellType: "button",
        text: richValue(f, "") + "\u2002",
        disable,
      } as const;
    if (f.type === "number" && f.display === "progress")
      return { cellType: "progressbar", min: 0, max: 100 } as const;
    return {};
  }
  // Split 100% across all visible columns, including those beyond the fifth.
  const percent = fields.length === 5 ? [36, 15, 12, 17, 20] : null;
  return fields.map((f, i) => ({
    field: f.id,
    title: f.title,
    ...cell(f),
    width: widths[f.id] ?? (percent?.[i] ?? 100 / fields.length) + "%",
    minWidth: widths[f.id] ? 64 : fields.length > 5 ? 140 : 85,
    editor: view?.readOnly ? undefined : editor(f, mount),
    disableColumnResize: !!(view?.locked || view?.readOnly),
    fieldFormat: formatter(f),
    style: {
      ...(f.type === "check" || f.type === "button"
        ? { textAlign: "center" as const }
        : {}),
      ...(f.type === "attachment" ? { padding: [5, 10, 5, 10] } : {}),
      ...(f.sparkline ? { padding: [9, 12, 9, 12] } : {}),
      ...(f.display === "progress"
        ? {
            textAlign: "right" as const,
            showBar: ({ dataValue }: TYPES.StylePropertyFunctionArg) =>
              dataValue !== "" && dataValue != null,
            barHeight: 6,
            barBottom: "43%",
            barPadding: [0, 53, 0, 9],
            barColor: () =>
              document.documentElement.dataset.accent ?? "#8B5CF6",
            barBgColor: "rgba(140,140,140,0.24)",
          }
        : {}),
      ...(view?.autoRowHeight ? { lineHeight: 20 } : {}),
      color:
        f.type === "button"
          ? (f.buttonColor ??
            (() => document.documentElement.dataset.accent ?? "#8B5CF6"))
          : f.display === "hearts"
            ? "#e34b75"
            : f.display === "stars"
              ? "#de920b"
              : undefined,
    },
    icon: ({ dataValue, table, col, row }) => {
      const record = view?.group
        ? table.getCellOriginRecord(col, row)
        : undefined;
      if (record?.vtableMerge) {
        const group = record.children?.[0]?.vtableMerge
          ? view?.group
          : view?.subgroup || view?.group;
        const source = all.find((field) => field.id === group);
        return dots(valueColors(source, record.vtableMergeName).slice(0, 3));
      }
      if (f.display === "ring" && dataValue !== "" && dataValue != null) {
        const n = Math.max(0, Math.min(100, Number(dataValue) || 0));
        const width = 20;
        return {
          type: "svg",
          name: f.display + n + document.documentElement.dataset.accent,
          positionType: TYPES.IconPosition.contentLeft,
          width,
          height: 20,
          marginRight: 7,
          svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20"><circle cx="10" cy="10" r="8" fill="none" stroke="#999999" opacity=".25" stroke-width="3"/><circle cx="10" cy="10" r="8" fill="none" stroke="${document.documentElement.dataset.accent}" stroke-width="3" stroke-dasharray="${n * 0.50265} 51" transform="rotate(-90 10 10)"/></svg>`,
        };
      }
      if (
        (f.type !== "choice" && f.type !== "multi") ||
        !dataValue ||
        !f.options
      )
        return;
      const colors = valueColors(f, String(dataValue))
        .filter(Boolean)
        .slice(0, 3);
      return dots(colors);
    },
  }));
}
