import { operationNames } from "./operationNames";
type Operation = keyof typeof operationNames;
const phrases: Partial<Record<Operation, string[]>> = {
  query_note_links: ["查询笔记反链", "查询笔记出链", "未链接提及", "note backlinks"],
  query_note_relationships: ["局部语义关系图", "笔记知识关系图", "note relationships"],
  insert_note_link: ["插入笔记链接", "引用笔记内容块", "link to note"],
  set_note_relation: ["添加手工语义关联", "移除手工语义关联", "manual note relation"],
  query_note_library: ["查询关联笔记范围", "查询全部笔记属性", "query note base"],
  set_note_metadata: ["设置笔记别名", "设置笔记标签", "set note metadata"],
  ensure_daily_note: ["打开今天的日记", "创建指定日期日记", "open daily note"],
  query_daily_notes: ["查询每日笔记", "查看每日笔记回顾", "query daily notes"],
  set_daily_config: ["设置日记时区", "配置速记模板", "daily note settings"],
  quick_capture: ["在每日笔记记下", "添加到今日笔记", "快速记录", "quick capture"],
  query_tasks: ["查询统一任务", "查找逾期笔记任务", "query unified tasks"],
  update_task: ["把笔记任务设为完成", "修改笔记任务到期日", "update note task"],
  list_clip_targets: ["查找网页剪藏目标", "list clip targets"],
  clip_web_page: ["保存网页剪藏", "剪藏提供的网页文本", "clip web text"],
  draft_workflow: [
    "自动总结",
    "定时任务",
    "工作流草稿",
    "自动化草稿",
    "每天自动",
    "自定义助手",
  ],
  create_record: [
    "加一行",
    "加一条",
    "新增行",
    "插入行",
    "插入一行",
    "新增任务",
    "创建任务",
    "添加记录",
    "添加一行",
    "add row",
    "insert row",
  ],
  create_field: [
    "加一列",
    "加个字段",
    "新增列",
    "添加列",
    "插入列",
    "添加字段",
    "add column",
  ],
  update_record: [
    "任务标为完成",
    "标为完成",
    "已完成",
    "改状态",
    "修改记录",
    "更新任务",
    "完成任务",
    "打勾",
    "update row",
  ],
  delete_field: [
    "列删了",
    "删掉这列",
    "删除列",
    "移除列",
    "删除这一列",
    "delete column",
  ],
  delete_record: ["行删了", "删除行", "删掉这行", "移除行", "delete row"],
  update_view: [
    "视图改个名字",
    "视图改名",
    "重命名视图",
    "修改视图",
    "rename view",
  ],
  create_view: ["新建视图", "添加视图", "add view"],
  update_resource: [
    "重命名",
    "改名字",
    "改标题",
    "移动到",
    "收藏页面",
    "rename page",
  ],
  create_note: ["新建笔记", "写一篇", "新建页面", "new note", "create note"],
  transform_page: [
    "转为多维表格",
    "整理成一张表",
    "整理格式",
    "转换成表格",
    "转为笔记",
    "转为待办",
  ],
  create_table: [
    "创建表格",
    "新建表格",
    "新建一张表",
    "创建多维表格",
    "create table",
  ],
  fit_columns: ["自适应列宽", "调整列宽", "自动列宽", "fit columns"],
  query_records: [
    "查询记录",
    "筛选记录",
    "查找记录",
    "搜索表格",
    "find records",
  ],
  search_resources: [
    "搜索工作区",
    "搜索笔记",
    "查找笔记",
    "查找页面",
    "search notes",
  ],
};
export function toolsFor(question: string) {
  const q = question.toLowerCase().trim();
  const grams = new Set(q.match(/[a-z_]+/g) ?? []);
  for (let i = 0; i < q.length - 1; i++) grams.add(q.slice(i, i + 2));
  return (Object.keys(operationNames) as Operation[])
    .map((name) => {
      const label = operationNames[name];
      const synonyms = phrases[name] ?? [];
      const match = [name, label, ...synonyms].reduce(
        (best, alias) =>
          Math.max(best, q.includes(alias) ? 100 + alias.length : 0),
        0,
      );
      const score =
        match +
        [...grams].filter((g) => name.includes(g) || label.includes(g)).length;
      return { name, label, score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ name, label }) => name + " " + label);
}
export function requiresReview(name: string, scope: string) {
  return (
    scope !== "read" &&
    (scope !== "edit" ||
      [
        "delete",
        "trash",
        "share",
        "publish",
        "purge",
        "batch",
        "remove",
        "revoke",
        "workflow",
        "replace",
        "merge",
        "transfer",
        "import",
        "restore",
        "overwrite",
      ].some((part) => name.split("_").includes(part)))
  );
}

// Exact shortcuts do not need model access. Unrecognized and compound requests
// stay with the planner. Only the editor can grant access to a selection.
export function classifyCommand(input: string, selection = false) {
  const q = input.trim().toLowerCase();
  const has = (...words: string[]) => words.some((w) => q.includes(w));
  const starts = (...words: string[]) => words.some((w) => q.startsWith(w));
  const question =
    has(
      "不要",
      "不用",
      "不能",
      "不想",
      "先别",
      "别把",
      "请别",
      "不要执行",
      "是否",
      "如何",
      "怎么",
      "能否",
      "已经",
      "有没有",
      "可以吗",
      "？",
      "?",
      "don't",
      "already",
      "how ",
      "whether ",
    ) ||
    q.endsWith("吗") ||
    q.startsWith("别");
  const compound = has(
    "然后",
    "接着",
    "再把",
    "并且",
    "并将",
    "并给",
    "同时",
    "并重",
    "再为",
    "之后",
    "并创建",
    "再创建",
    " and then ",
  );
  const row = has(
    "加一行",
    "插入行",
    "添加行",
    "新增行",
    "新增一行",
    "插入一行",
    "add row",
    "insert row",
    "加两行",
    "添加一行",
  );
  const direct = !question && !compound;
  const requestedTarget = q
    .split("「")[0]
    .trim()
    .replace(/[。！!]+$/u, "");
  const convertVerbs = [
    "改成",
    "改为",
    "转成",
    "转为",
    "转换成",
    "转换为",
    "变为",
    "变成",
    "换成",
    "独立为",
    "生成",
    "整理成",
  ];
  const table =
    direct &&
    !selection &&
    ((["多维表格", "多维表", "表格", "一张表"].some((t) =>
      requestedTarget.endsWith(t),
    ) &&
      convertVerbs.some((v) => requestedTarget.includes(v))) ||
      (has("convert", "turn ") && has("standalone", "full page", "database")));
  const note =
    direct &&
    !selection &&
    has(
      "转为笔记",
      "转成笔记",
      "改为笔记",
      "改成笔记",
      "变成笔记",
      "转换为笔记",
      "转成普通笔记",
      "转为普通笔记",
      "convert to note",
    );
  const tasks =
    direct &&
    !selection &&
    has("改", "转", "变", "整理") &&
    has("任务列表", "待办", "复选框", "checklist");
  const format =
    direct &&
    !selection &&
    ((has("整理", "优化", "调整", "规范", "美化") && has("格式", "排版")) ||
      has("排版笔记", "format note", "format this note"));
  const rewrite = selection
    ? has("改写", "替换", "润色", "rewrite", "replace", "polish")
    : has(
        "全文改写",
        "重写全文",
        "润色全文",
        "全文润色",
        "纠错",
        "修正错别字",
        "改写笔记",
        "改写这篇笔记",
        "重写笔记",
        "proofread",
        "rewrite the note",
      );
  const edit = !direct
    ? undefined
    : rewrite
      ? "replace"
      : has("生成标题", "改标题", "修改标题", "重写标题", "rename", "retitle")
        ? "title"
        : has(
              "追加",
              "再加一条",
              "添加到",
              "加到",
              "写入",
              "记到",
              "append",
              "add to this note",
            )
          ? "append"
          : undefined;
  const automatic =
    direct &&
    starts(
      "新增",
      "添加",
      "插入",
      "追加",
      "修改",
      "更新",
      "加一行",
      "add ",
      "insert ",
      "append ",
      "update ",
    );
  return {
    question,
    row,
    table,
    note,
    tasks,
    format,
    edit,
    automatic,
  } as const;
}

export function bindStep(
  args: Record<string, unknown>,
  receipts: readonly { id?: string; revision?: number }[],
) {
  const resolved = { ...args };
  for (const field of ["id", "parent", "expectedRevision"]) {
    const value = args[field];
    if (typeof value !== "string" || !value.startsWith("$")) continue;
    const key = field === "expectedRevision" ? "revision" : "id";
    const index = receipts.findIndex(
      (_, j) => value === "$" + (j + 1) + "." + key,
    );
    const actual = receipts[index]?.[key];
    if (actual === undefined) throw Error("缺少前一步的资源或版本，已停止执行");
    resolved[field] = actual;
  }
  return resolved;
}

export function mayExecute(
  mode: string,
  origin: string | undefined,
  scope: string,
  readonly: boolean,
) {
  return (
    mode !== "Plan" &&
    origin !== "Plan" &&
    (scope === "read" || (mode === "Agent" && origin === "Agent" && !readonly))
  );
}

// Undo is safe only for a group confined to its own newly created resources.
export function createdTargets(
  steps: { name: string; args: Record<string, unknown> }[],
  receipts: { id?: string; revision?: number }[],
) {
  if (!steps.length || steps.length !== receipts.length) return;
  const versions = new Map<string, number>();
  for (const [i, { name, args }] of steps.entries()) {
    const { id, revision } = receipts[i];
    if (!id || revision === undefined) return;
    if (name === "create_note" || name === "create_table") {
      if (versions.has(id)) return;
    } else {
      if (
        ![
          "update_resource",
          "create_field",
          "create_record",
          "append_note",
          "create_view",
        ].includes(name) ||
        !versions.has(id)
      )
        return;
      const actual = bindStep(args, receipts.slice(0, i));
      if (actual.id !== id || actual.expectedRevision !== versions.get(id))
        return;
    }
    versions.set(id, revision);
  }
  return [...versions].map(([id, expectedRevision]) => ({
    id,
    expectedRevision,
  }));
}
