import { initialFields } from "./cells";
import { primaryField, type SheetResource } from "./records";
import type { Source, Board, Tile } from "./boards";
import type { NoteResource, Resource } from "./index";

import { HOME_BOARD_ID } from "./homeId";
export { HOME_BOARD_ID };
export function boardModel(tr: (key: string) => string = (text) => text) {
  const names = {
    metric: tr("指标卡"),
    filter: tr("联动筛选"),
    tasks: tr("我的任务"),
    calendar: tr("日历"),
    map: tr("地图"),
    list: tr("表格视图"),
    bar: tr("条形图"),
    line: tr("折线图"),
    pie: tr("环形图"),
    rank: tr("排行榜"),
    pivot: tr("透视表"),
    timeline: tr("时间线"),
    links: tr("快捷入口"),
    recent: tr("最近访问"),
    favorites: tr("收藏"),
    inbox: tr("收件箱"),
    quick: tr("快速记录"),
    note: tr("笔记"),
    text: tr("文本"),
    image: tr("图片"),
    web: tr("网页"),
    button: tr("工作流按钮"),
  };
  const labels = {
    title: tr("标题"),
    date: tr("日期"),
    status: tr("状态"),
    group: tr("分组"),
    category: tr("分类"),
    value: tr("数值"),
    place: tr("地理位置"),
  };
  const methods = {
    count: tr("记录数"),
    sum: tr("求和"),
    avg: tr("平均值"),
    rate: tr("完成率"),
    today: tr("今日待办"),
    late: tr("已逾期"),
    done: tr("已完成"),
    notes: tr("笔记总数"),
    groups: tr("分组数"),
    categories: tr("分类数"),
    month: tr("本月记录"),
  };
  function tile(
    type: Tile["type"],
    title: string = names[type],
    w = 6,
    h = 5,
    method?: Tile["method"],
  ): Tile {
    return { id: crypto.randomUUID(), type, title, w, h, method };
  }
  function infer(t: SheetResource): Source {
    const fs = t.fields ?? initialFields;
    const status = fs.find(
      (f) =>
        f.type === "check" ||
        (f.type === "choice" && /状态|完成|status/i.test(f.title)),
    );
    const options = status?.options;
    return {
      table: t.id,
      title: primaryField(t).id,
      date: fs.find((f) => f.type === "date")?.id,
      status: status?.id,
      done:
        options?.find((x) => /已完成|done|已结束/i.test(x)) ?? options?.at(-1),
      pending: options?.[0],
      group: fs.find((f) => /城市|分组|项目|city/.test(f.title))?.id,
      category: fs.find((f) => /分类|菜系|类型|优先级|category/.test(f.title))
        ?.id,
      value: fs.find((f) => f.type === "number")?.id,
      place: fs.find((f) => f.type === "location")?.id,
    };
  }
  const templates = [
    tr("我的首页"),
    tr("项目管理"),
    tr("数据分析"),
    tr("美食地图"),
    tr("旅行计划"),
    tr("知识管理"),
    tr("空白工作台"),
  ];
  function template(i: number, tables: SheetResource[]): Board {
    const a = (k: Tile["method"], title?: string) =>
        tile("metric", title ?? methods[k!], 3, 2, k),
      filter = tile("filter", tr("联动筛选"), 12, 2),
      map = tile("map", tr("地点分布"), 12, 12),
      list = tile("list", tr("记录列表"), 12, 6);
    const sets = [
      [
        a("today"),
        a("late"),
        a("done"),
        a("notes"),
        tile("links", tr("快捷入口"), 12, 2),
        tile("tasks", tr("我的任务"), 7, 6),
        tile("calendar", tr("日历"), 5, 6),
        tile("recent"),
        tile("favorites"),
      ],
      [
        filter,
        a("count"),
        a("today"),
        a("late"),
        a("rate"),
        tile("tasks"),
        tile("calendar"),
        tile("timeline", tr("项目时间线"), 12, 6),
      ],
      [
        filter,
        a("count"),
        a("sum"),
        a("avg"),
        a("groups"),
        tile("bar"),
        { ...tile("line"), by: "date" as const },
        tile("pivot"),
        tile("rank"),
      ],
      [
        filter,
        a("count", tr("推荐餐厅")),
        a("groups", tr("覆盖城市")),
        a("categories", tr("菜系")),
        a("month", tr("本月新增")),
        map,
        tile("rank", tr("城市排行")),
        { ...tile("pie", tr("菜系分布")), by: "category" as const },
        list,
      ],
      [
        filter,
        tile("metric", tr("预算合计"), 12, 2, "sum"),
        map,
        tile("calendar"),
        tile("timeline"),
      ],
      [tile("quick"), tile("note"), tile("recent"), tile("favorites")],
      [],
    ];
    const example = tables.find((t) => t.id === "plan");
    return {
      tiles: sets[i],
      sources: i === 0 && example ? [infer(example)] : [],
    };
  }

  return { names, labels, methods, tile, infer, templates, template };
}

export function homeBoard(
  resources: Resource[],
  tr: (key: string) => string = (text) => text,
): NoteResource {
  const tables = resources.filter(
    (r): r is SheetResource => r.kind === "table" && !r.deleted,
  );
  return {
    id: HOME_BOARD_ID,
    kind: "note",
    title: tr("我的首页"),
    revision: 0,
    parent: null,
    doc: { type: "doc", content: [{ type: "paragraph" }] },
    pageStyle: { fullWidth: true, board: boardModel(tr).template(0, tables) },
  };
}

import { isMapId, mapId } from "./noteMap";
export function validHome(item: Resource) {
  if (isMapId(item.id))
    return (
      item.kind === "note" &&
      !item.detailOf &&
      !item.noteMetadata &&
      !item.webClips &&
      !item.noteRelations?.length &&
      !item.dailyDate &&
      !item.dailyConfig &&
      !item.noteLibraryConfig &&
      item.id === mapId(item.parent) &&
      (item.purged ||
        (!!item.pageStyle?.noteMap &&
          Object.keys(item.pageStyle).length === 1 &&
          !item.doc.content?.length))
    );
  if (item.kind === "note" && item.pageStyle?.noteMap) return false;
  if (item.id.startsWith("luma-daily-") && item.kind !== "note") return false;
  if (item.kind === "note") {
    if (item.dailyConfig && item.id !== HOME_BOARD_ID) return false;
    if (!item.purged && (item.dailyDate || item.id.startsWith("luma-daily-")) &&
        (!item.dailyDate || item.id !== "luma-daily-" + item.dailyDate))
      return false;
    if (item.noteRelations?.length && (item.detailOf || item.noteRelations.includes(item.id)))
      return false;
  }
  if (
    item.kind === "note" &&
    item.webClips?.length &&
    (item.detailOf || item.pageStyle?.board)
  )
    return false;
  return (
    item.id !== HOME_BOARD_ID ||
    (item.id === HOME_BOARD_ID &&
      item.kind === "note" &&
      !!item.pageStyle?.board &&
      !item.noteMetadata &&
      !item.webClips &&
      !item.noteRelations?.length &&
      !item.dailyDate &&
      !item.deleted &&
      !item.purged &&
      !item.detailOf &&
      item.parent === null &&
      !item.pageStyle.locked)
  );
}
