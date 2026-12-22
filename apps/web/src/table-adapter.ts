import { TYPES, themes, type ColumnsDefine } from "@visactor/vtable";
import {
  InputEditor,
  ListEditor,
  DateInputEditor,
} from "@visactor/vtable-editors";
import type { Resource } from "@luma/contracts";
import { columns, states } from "./data";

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

class TaskEditor extends InputEditor {
  override createElement() {
    super.createElement();
    this.element!.setAttribute("aria-label", "任务");
  }
}
class DueEditor extends DateInputEditor {
  override createElement() {
    super.createElement();
    this.element!.setAttribute("aria-label", "截止日期");
  }
}
class Choices extends ListEditor {
  constructor(
    private label: string,
    private options: Map<string, string>,
  ) {
    super({ values: ["", ...options.keys()] });
  }
  override createElement(value: string) {
    super.createElement(value);
    const select = this.element!;
    select.setAttribute("aria-label", this.label);
    for (const opt of select.options)
      opt.textContent = this.options.get(opt.value) ?? "—";
    select.value = value;
    select.addEventListener("change", () => this.successCallback?.());
  }
}
const choices = (values: string[]) => new Map(values.map((s) => [s, s]));
export function gridColumns(notes: Resource[]): ColumnsDefine {
  const titles = new Map(notes.map((n) => [n.id, n.title || "未命名笔记"]));
  const editors = [
    new TaskEditor(),
    new Choices("状态", choices(states)),
    new Choices("优先级", choices(["P0", "P1", "P2"])),
    new DueEditor(),
    new Choices("关联笔记", titles),
  ];
  return columns.map(([field, title], i) => ({
    field,
    title,
    width: ["36%", "15%", "12%", "17%", "20%"][i],
    minWidth: 85,
    editor: editors[i],
    fieldFormat:
      field === "note"
        ? (record: Record<string, string>) => titles.get(record.note) ?? "—"
        : undefined,
    icon: ({ dataValue }) => {
      const value = String(dataValue);
      if (field !== "status" || !states.includes(value)) return;
      const fill = ["#ff990a", "#0072f5", "#398e4a"][states.indexOf(value)];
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
