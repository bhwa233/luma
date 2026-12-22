import { TYPES, themes, type ColumnsDefine } from "@visactor/vtable";
import { InputEditor } from "@visactor/vtable-editors";
import type { Resource, Field } from "@luma/contracts";
import { states } from "./data";

export const statusColors = ["#ff990a", "#0072f5", "#398e4a"];
export const headerHeight = 36;
export const rowHeight = 42;
export function gridTheme(host: HTMLElement) {
  const style = getComputedStyle(host);
  const color = (key: string) => style.getPropertyValue("--" + key).trim();
  const paper = color("paper"),
    line = color("line"),
    blue = color("blue");
  const common = {
    borderColor: line,
    fontFamily: style.fontFamily,
    fontWeight: 400,
    padding: [0, 12, 0, 12],
    hover: {
      cellBgColor: color("hover"),
      inlineRowBgColor: paper,
      inlineColumnBgColor: paper,
    },
  };
  return themes.DEFAULT.extends({
    underlayBackgroundColor: paper,
    headerStyle: {
      ...common,
      bgColor: color("bar"),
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

export const initialFields: Field[] = [
  { id: "task", title: "任务", type: "text" },
  { id: "status", title: "状态", type: "choice", options: states },
  {
    id: "priority",
    title: "优先级",
    type: "choice",
    options: ["P0", "P1", "P2"],
  },
  { id: "due", title: "截止日期", type: "date" },
  { id: "note", title: "关联笔记", type: "note" },
];
// VTable owns focus, IME preparation and placement. React owns the shadcn input.
function editor(field: Field, mount: HTMLDivElement) {
  if (!["text", "number", "url"].includes(field.type)) return;
  return new (class extends InputEditor {
    override prepareEdit(ctx: Parameters<InputEditor["prepareEdit"]>[0]) {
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
  const titles = new Map(notes.map((n) => [n.id, n.title || "未命名笔记"]));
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
    fieldFormat:
      f.type === "check"
        ? (record: Record<string, string>) => (record[f.id] === "1" ? "☑" : "☐")
        : f.type === "note"
          ? (record: Record<string, string>) => titles.get(record[f.id]) ?? "—"
          : undefined,
    icon: ({ dataValue }) => {
      const value = String(dataValue);
      if (f.id !== "status" || !f.options?.includes(value)) return;
      const fill = statusColors[f.options.indexOf(value) % statusColors.length];
      return {
        type: "svg",
        name: "state-" + fill,
        positionType: TYPES.IconPosition.contentLeft,
        width: 8,
        height: 8,
        marginRight: 8,
        svg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="4" fill="' +
          fill +
          '"/></svg>',
      };
    },
  }));
}
