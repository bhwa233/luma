import { TYPES, themes, type ColumnsDefine } from "@visactor/vtable";
import { InputEditor, DateInputEditor } from "@visactor/vtable-editors";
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
function editor(field: Field) {
  if (field.type === "choice" || field.type === "note") return undefined;
  const Base = field.type === "date" ? DateInputEditor : InputEditor;
  return new (class extends Base {
    override createElement() {
      super.createElement();
      this.element!.setAttribute("aria-label", field.title);
    }
  })();
}
export function gridColumns(fields: Field[], notes: Resource[]): ColumnsDefine {
  const titles = new Map(notes.map((n) => [n.id, n.title || "未命名笔记"]));
  return fields.map((f, i) => ({
    field: f.id,
    title: f.title,
    width: ["36%", "15%", "12%", "17%", "20%"][i] ?? 180,
    minWidth: 85,
    editor: editor(f),
    fieldFormat:
      f.type === "note"
        ? (record: Record<string, string>) => titles.get(record[f.id]) ?? "—"
        : undefined,
    icon: ({ dataValue }) => {
      const value = String(dataValue);
      if (f.id !== "status" || !states.includes(value)) return;
      const fill = statusColors[states.indexOf(value)];
      return {
        type: "svg",
        name: "state-" + value,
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
