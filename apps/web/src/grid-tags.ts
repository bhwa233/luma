import { CustomLayout, type TYPES } from "@visactor/vtable";
import { isStatus, valueColors, type Field } from "@luma/contracts";
import { tagStyle } from "./tagStyle";

// VRender measures Tag panels from font size and padding. A middle anchor
// keeps the glyphs and optional status dot on the panel's center line.
const tagHeight = 20;
const fontSize = 13;
const tagFont = { fontSize, fontWeight: 500, fontFamily: "Geist, sans-serif" };
const dotSize = 8;
const dotGap = 6;

export function gridTags(
  field: Field,
  wrap = false,
  offset = 0,
): TYPES.ICustomLayoutFuc {
  const status = isStatus(field);
  return ({ rect, dataValue, table, col, row, forComputation }) => {
    // VTable passes a null width when measuring a column, and the actual
    // column width when computing wrapped row heights.
    const fit = forComputation && rect?.width == null;
    const width = rect?.width || table.getColWidth(col);
    const height = rect?.height ?? 36;
    const rootContainer = new CustomLayout.Group({ width, height, clip: true });
    if (!offset && table.getCellOriginRecord(col, row)?.vtableMerge)
      return { rootContainer, renderDefault: true };
    const value = String(dataValue ?? "");
    if (!value) {
      if (fit) rootContainer.setAttribute("width", 20);
      return { rootContainer };
    }
    const labels = field.type === "multi" ? value.split("，") : [value];
    const colors = valueColors(field, value);
    const dark = document.documentElement.dataset.theme === "dark";
    const pad = status ? 8 : 6;
    const start = 10 + offset;
    const maxWidth = fit ? Infinity : Math.max(35, width - start - 10);
    let x = start,
      y = 0;
    const tags = [];
    for (const [i, text] of labels.entries()) {
      const style = tagStyle(colors[i] ?? "", dark);
      const tag = new CustomLayout.Tag({
        text,
        space: dotGap,
        padding: [(tagHeight - fontSize) / 2, pad],
        textStyle: {
          ...tagFont,
          textBaseline: "middle",
          fill: style.foreground,
          ellipsis: "…",
        },
        shape: {
          visible: status,
          symbolType: "circle",
          size: dotSize,
          fill: style.dot,
        },
        panel: {
          visible: true,
          fill: style.background,
          cornerRadius: status ? tagHeight / 2 : 4,
        },
        ...(fit ? {} : { maxWidth }),
        pickable: false,
      });
      // Tag builds its panel only after attaching to the stage. Its bounds
      // are still empty here, so measure the text with VTable before placing it.
      const textWidth = table.measureText(text, tagFont).width;
      const size = Math.min(
        maxWidth,
        Math.ceil(textWidth) + 2 * pad + (status ? dotSize + dotGap : 0),
      );
      if (
        !fit &&
        tags.length &&
        x + size > width - 6 &&
        (wrap || height >= 54)
      ) {
        x = start;
        y += tagHeight + 4;
      }
      if (!forComputation && (x >= width - 6 || y + tagHeight > height)) break;
      tags.push({ tag, x, y });
      x += size + 4;
    }
    const top = Math.max(
      0,
      Math.floor((height - (tags.at(-1)?.y ?? 0) - tagHeight) / 2),
    );
    for (const item of tags) {
      item.tag.setAttributes({ x: item.x, y: item.y + top + tagHeight / 2 });
      // VRender's Tag narrows removeChild versus the public INode declaration.
      rootContainer.add(
        item.tag as unknown as Parameters<typeof rootContainer.add>[0],
      );
    }
    if (forComputation)
      rootContainer.setAttributes({ height: y + tagHeight + 10, width: x + 6 });
    return { rootContainer, renderDefault: !!offset };
  };
}

// Keep the native tree toggle and its keyboard behavior in merged group rows.
export function groupTags(
  fields: Field[],
  view: import("@luma/contracts").TableView,
) {
  if (!view.group) return {};
  const outer = fields.find((f) => f.id === view.group),
    inner = fields.find((f) => f.id === view.subgroup);
  type RecordGroup = {
    children?: { vtableMerge?: boolean }[];
    vtableMergeName: string;
  };
  const source = (r: RecordGroup) =>
    r.children?.[0]?.vtableMerge ? outer : (inner ?? outer);
  const tagged = (r: RecordGroup) =>
    !!r.vtableMergeName &&
    valueColors(source(r), r.vtableMergeName).some(Boolean);
  const groupTitleCustomLayout: TYPES.ICustomLayoutFuc = (args) => {
    const r = args.table.getCellOriginRecord(args.col, args.row);
    if (!r || !tagged(r))
      return { rootContainer: new CustomLayout.Group({}), renderDefault: true };
    const field = source(r)!;
    return gridTags(
      field,
      false,
      field === outer ? 24 : 44,
    )({ ...args, dataValue: r.vtableMergeName });
  };
  return {
    groupTitleCustomLayout,
    groupTitleFieldFormat: (r: RecordGroup) =>
      tagged(r) ? " " : r.vtableMergeName,
  };
}
