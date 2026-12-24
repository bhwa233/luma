import { valueColors, selectRows, type TableView } from "@luma/contracts";
import { richValue } from "./RichFields";
import { contributions } from "./contributions";
import { tr } from "./i18n";
import { TYPES, themes, type ColumnsDefine } from "@visactor/vtable";
import { InputEditor } from "@visactor/vtable-editors";
import type { Resource, Field } from "@luma/contracts";

export const headerHeight = 36;
export const rowHeight = 42;
export function gridTheme(host: HTMLElement, list = false) {
  const style = getComputedStyle(host);
  const color = (key: string) => style.getPropertyValue("--" + key).trim();
  const paper = color("paper"),
    line = color("line"),
    blue = color("blue");
  const common = {
    borderColor: line,
    ...(list ? { borderLineWidth: [1, 0, 1, 0] } : {}),
    fontFamily: style.fontFamily,
    fontWeight: 400,
    padding: [0, 12, 0, 12],
    hover: {
      cellBgColor: color("hover"),
      inlineRowBgColor: list ? color("hover") : paper,
      inlineColumnBgColor: paper,
    },
  };
  return themes.DEFAULT.extends({
    scrollStyle: {
      barToSide: !list,
      width: 6,
      visible: "scrolling",
      scrollRailColor: "transparent",
      scrollSliderColor: color("scroll-thumb"),
      scrollSliderCornerRadius: 6,
    },
    underlayBackgroundColor: paper,
    headerStyle: {
      ...common,
      bgColor: list ? paper : color("bar"),
      fontSize: 13,
      color: color("muted"),
      hover: { ...common.hover, inlineRowBgColor: color("bar") },
    },
    bodyStyle: { ...common, bgColor: paper, fontSize: 14, color: color("ink") },
    frameStyle: { borderLineWidth: 0 },
    selectionStyle: {
      cellBorderColor: blue,
      cellBorderLineWidth: 2,
      cellBgColor: blue + "18",
    },
    columnResize: { lineColor: blue, bgColor: blue },
  });
}

export { initialFields } from "@luma/contracts";
// VTable owns focus, IME preparation and placement. React owns the shadcn input.
function editor(field: Field, mount: HTMLDivElement) {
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
      // Do not let its invisible input take focus from the open menu.
      if (ctx.container.closest("[data-menu-open]")) return;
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
function conditionalStyle(
  field: Field,
  base: string | (() => string) | undefined,
  view: TableView | undefined,
  all: Field[],
) {
  const rules =
    view?.highlights?.filter(
      (rule) => !rule.target || rule.target === field.id,
    ) ?? [];
  const background = rules.filter((rule) => rule.mode !== "text");
  const text = rules.filter((rule) => rule.mode === "text");
  function match(
    { table, col, row }: TYPES.StylePropertyFunctionArg,
    list: typeof rules,
  ) {
    const data = table.getCellOriginRecord(col, row);
    if (!data?.id) return;
    return list.find(
      (rule) =>
        selectRows(
          [{ id: data.id, cells: data }],
          all,
          {
            id: "",
            title: "",
            filter: "",
            sort: false,
            conditions: rule.conditions,
            matchAny: rule.any,
          },
          (_, key) => data[key] ?? "",
        ).length,
    )?.color;
  }
  const theme = (key: string) =>
    getComputedStyle(document.body).getPropertyValue(key).trim();
  return {
    color: text.length
      ? (args: TYPES.StylePropertyFunctionArg) =>
          match(args, text) ??
          (typeof base === "function" ? base() : base) ??
          theme("--ink")
      : base,
    ...(background.length
      ? {
          bgColor: (args: TYPES.StylePropertyFunctionArg) => {
            const color = match(args, background);
            if (!color) return theme("--paper");
            const bg =
              document.documentElement.dataset.theme === "dark" ? 28 : 255;
            return (
              "rgb(" +
              [1, 3, 5]
                .map((i) =>
                  Math.round(
                    bg * 0.8 + parseInt(color.slice(i, i + 2), 16) * 0.2,
                  ),
                )
                .join(",") +
              ")"
            );
          },
        }
      : {}),
  };
}
export function gridColumns(
  fields: Field[],
  notes: Resource[],
  mount: HTMLDivElement,
  widths: Record<string, number> = {},
  view?: TableView,
  all = fields,
): ColumnsDefine {
  const titles = new Map(notes.map((n) => [n.id, n.title || tr("未命名笔记")]));
  function formatter(f: Field) {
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
  // Split 100% across all visible columns, including those beyond the fifth.
  const percent = fields.length === 5 ? [36, 15, 12, 17, 20] : null;
  return fields.map((f, i) => ({
    field: f.id,
    title: f.title,
    width: widths[f.id] ?? (percent?.[i] ?? 100 / fields.length) + "%",
    minWidth: widths[f.id] ? 64 : fields.length > 5 ? 140 : 85,
    editor: view?.readOnly ? undefined : editor(f, mount),
    disableColumnResize: !!(view?.locked || view?.readOnly),
    fieldFormat: formatter(f),
    style: {
      ...conditionalStyle(
        f,
        f.type === "button"
          ? (f.buttonColor ??
              (() => document.documentElement.dataset.accent ?? "#8B5CF6"))
          : f.display === "hearts"
            ? "#e34b75"
            : f.display === "stars"
              ? "#de920b"
              : undefined,
        view,
        all,
      ),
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
      if (
        (f.display === "progress" || f.display === "ring") &&
        dataValue !== "" &&
        dataValue != null
      ) {
        const n = Math.max(0, Math.min(100, Number(dataValue) || 0)),
          ring = f.display === "ring",
          width = ring ? 20 : 64;
        return {
          type: "svg",
          name: f.display + n + document.documentElement.dataset.accent,
          positionType: TYPES.IconPosition.contentLeft,
          width,
          height: 20,
          marginRight: 7,
          svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20">${ring ? `<circle cx="10" cy="10" r="8" fill="none" stroke="#999999" opacity=".25" stroke-width="3"/><circle cx="10" cy="10" r="8" fill="none" stroke="${document.documentElement.dataset.accent}" stroke-width="3" stroke-dasharray="${n * 0.50265} 51" transform="rotate(-90 10 10)"/>` : `<rect x="0" y="7" width="64" height="6" rx="3" fill="#999999" opacity=".25"/><rect x="0" y="7" width="${n * 0.64}" height="6" rx="3" fill="${document.documentElement.dataset.accent}"/>`}</svg>`,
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
function dots(colors: string[]) {
  if (!colors.length) return;
  const width = colors.length * 10 - 2;
  return {
    type: "svg" as const,
    name: "state-" + colors.join("-"),
    positionType: TYPES.IconPosition.contentLeft,
    width,
    height: 8,
    marginRight: 8,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="8">' +
      colors
        .map(
          (fill, i) =>
            '<circle cx="' +
            (4 + i * 10) +
            '" cy="4" r="4" fill="' +
            fill +
            '"/>',
        )
        .join("") +
      "</svg>",
  };
}
