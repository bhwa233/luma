import {
  clean,
  copyNote,
  initialFields,
  type SheetResource,
  type NoteResource,
} from "./index";
type TemplatePage = SheetResource | NoteResource;
export function fromTemplate(
  source: TemplatePage,
  title: string,
  parent: string | null,
  id: string = crypto.randomUUID(),
): TemplatePage {
  if (source.kind === "note") return { ...copyNote(source, title, parent), id };

  const fields = structuredClone(source.fields ?? initialFields);
  for (const field of fields) {
    if (field.targetTable === source.id) field.targetTable = id;
    else if (field.type === "relation") delete field.inverse;
  }
  return clean({
    kind: "table",
    id,
    title,
    parent,
    revision: 0,
    fields,
    views: source.views,
    primary: source.primary,
    detailMode: source.detailMode,
    rows: [],
  });
}
import type { Field, TableView } from "./index";
export function builtinTemplates(tr: (s: string) => string = (s) => s) {
  function preset(
    id: string,
    title: string,
    fields: Field[],
    date: string,
  ): TemplatePage {
    const base = { filter: "", sort: false };
    const views: TableView[] = [
      { ...base, id: "grid", title: tr("表格"), layout: "grid" },
      {
        ...base,
        id: "board",
        title: tr("看板"),
        layout: "board",
        layoutField: "status",
      },
      {
        ...base,
        id: "calendar",
        title: tr("月历"),
        layout: "calendar",
        layoutField: date,
      },
    ];
    return {
      id,
      kind: "table",
      title: tr(title),
      revision: 0,
      parent: null,
      fields,
      views,
      rows: [],
    };
  }
  const build = () => {
    const [task, status, priority, due, note] = initialFields.map((f) => ({
      ...f,
      title: tr(f.title),
      ...(f.options ? { options: f.options.map(tr) } : {}),
    }));
    return [
      preset("tasks", "任务管理", [task, status, priority, due, note], "due"),
      preset(
        "projects",
        "项目管理",
        [
          { id: "project", type: "text", title: tr("项目名称") },
          {
            ...status,
            options: ["计划中", "进行中", "已暂停", "已完成"].map(tr),
            optionIds: ["planned", "doing", "paused", "done"],
          },
          { id: "owner", type: "text", title: tr("负责人") },
          { id: "start", type: "date", title: tr("开始日期") },
          due,
          priority,
          note,
        ],
        "due",
      ),
      preset(
        "books",
        "读书清单",
        [
          { id: "book", type: "text", title: tr("书名") },
          { id: "author", type: "text", title: tr("作者") },
          {
            ...status,
            options: ["想读", "在读", "已读"].map(tr),
            optionIds: ["want", "reading", "finished"],
          },
          {
            id: "rating",
            title: tr("评分"),
            type: "choice",
            options: ["★", "★★", "★★★", "★★★★", "★★★★★"],
            optionIds: ["one", "two", "three", "four", "five"],
          },
          { id: "finished", type: "date", title: tr("读完日期") },
          note,
        ],
        "finished",
      ),
    ];
  };

  // Use the same allowlist in both directions. Never carry over records, active
  // automation, counters, history or the source page's position in the tree.
  return build();
}
