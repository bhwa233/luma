import { CustomLayout, type TYPES } from "@visactor/vtable";
import { isStatus, valueColors, type Field } from "@luma/contracts";
import { tagStyle } from "./tagStyle";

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
    let x = 10 + offset,
      y = 0;
    const tags = [];
    for (const [i, text] of labels.entries()) {
      const style = tagStyle(colors[i] ?? "", dark);
      const tag = new CustomLayout.Tag({
        text,
        space: 6,
        padding: [3.5, pad],
        textStyle: {
          fontSize: 13,
          fontWeight: 500,
          lineHeight: 20,
          fill: style.foreground,
          fontFamily: "Geist, sans-serif",
          ellipsis: "…",
        },
        shape: {
          visible: status,
          symbolType: "circle",
          size: 8,
          fill: style.dot,
        },
        panel: {
          visible: true,
          fill: style.background,
          cornerRadius: status ? 10 : 4,
        },
        ...(fit ? {} : { maxWidth: Math.max(35, width - 20) }),
        pickable: false,
      });
      const size = tag.AABBBounds.width();
      if (
        !fit &&
        tags.length &&
        x + size > width - 6 &&
        (wrap || height >= 54)
      ) {
        x = 10;
        y += 24;
      }
      if (!forComputation && (x >= width - 6 || y + 20 > height)) break;
      tags.push({ tag, x, y });
      x += size + 4;
    }
    const top = Math.max(
      0,
      Math.floor((height - (tags.at(-1)?.y ?? 0) - 20) / 2),
    );
    for (const item of tags) {
      item.tag.setAttributes({ x: item.x, y: item.y + top });
      // VRender's Tag narrows removeChild versus the public INode declaration.
      rootContainer.add(
        item.tag as unknown as Parameters<typeof rootContainer.add>[0],
      );
    }
    if (forComputation)
      rootContainer.setAttributes({ height: y + 30, width: x + 6 });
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
