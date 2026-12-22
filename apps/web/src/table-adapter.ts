import { contributions } from "./contributions";
import { tr } from "./i18n";
import { TYPES, themes, type ColumnsDefine } from "@visactor/vtable";
import { InputEditor } from "@visactor/vtable-editors";
import type { Resource, Field } from "@luma/contracts";

import { optionColor } from "./optionColors";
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
      cellBgColor: "rgba(0,114,245,0.05)",
    },
    columnResize: { lineColor: blue, bgColor: blue },
  });
}

export { initialFields } from "@luma/contracts";
// VTable owns focus, IME preparation and placement. React owns the shadcn input.
function editor(field: Field, mount: HTMLDivElement) {
  if (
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
export function gridColumns(
  fields: Field[],
  notes: Resource[],
  mount: HTMLDivElement,
  widths: Record<string, number> = {},
): ColumnsDefine {
  const titles = new Map(notes.map((n) => [n.id, n.title || tr("未命名笔记")]));
  function formatter(f: Field) {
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
        currency: "CNY",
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
  return fields.map((f, i) => ({
    field: f.id,
    title: f.title,
    width:
      widths[f.id] ??
      (fields.length < 5
        ? Math.floor(100 / fields.length) + "%"
        : (["36%", "15%", "12%", "17%", "20%"][i] ?? 180)),
    minWidth: 85,
    editor: editor(f, mount),
    fieldFormat: formatter(f),
    icon: ({ dataValue }) => {
      if (
        (f.type !== "choice" && f.type !== "multi") ||
        !dataValue ||
        !f.options
      )
        return;
      const values =
        f.type === "multi"
          ? String(dataValue).split("，")
          : [String(dataValue)];
      const colors = values
        .slice(0, 3)
        .map((v) => f.options!.indexOf(v))
        .filter((i) => i >= 0)
        .map((i) => optionColor(f, i));
      if (!colors.length) return;
      const width = colors.length * 10 - 2;
      return {
        type: "svg",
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
    },
  }));
}
