import { collectionSchema } from "@luma/contracts";
import {
  pageIcon,
  dailyDateSchema,
  dailyConfigSchema,
  captureVariablesSchema,
  quickCaptureSchema,
  taskFilterSchema,
  taskPatchSchema,
} from "@luma/contracts";
import {
  noteLibrarySchema,
  noteMetadataPatchSchema,
  notePropertyPatchSchema,
} from "@luma/contracts";
import { journalSchema, webClipInput } from "@luma/contracts";
import { HOME_BOARD_ID, boardSchema, boardTile } from "@luma/contracts";
import { geoLayers, mapChoices, importPlaces } from "@luma/contracts";
import { rangeOperation, rangeScope } from "@luma/contracts";
import { taskEdit } from "@luma/contracts";
import { chartFilter } from "@luma/contracts";
import { detailLayoutSchema } from "@luma/contracts";
import { blockAction } from "@luma/contracts";
import { z } from "zod";
import {
  imageStyleSchema,
  widgetSchema,
  pageStyle,
  reminderPatch,
  recordScheduleSchema,
  fieldSchema,
  viewSchema,
  definitionSchema,
} from "@luma/contracts";

export const grant = z.enum(["edit", "manage", "share", "publish", "purge"]);
export const grants = z.array(z.union([grant, z.literal("clip")])).max(5);
export type Scope = z.infer<typeof grant> | "read";
export const id = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((v) => !["__proto__", "constructor", "prototype"].includes(v));
const title = z.string().trim().min(1).max(500);
const mutationId = z.string().uuid();
import { manifest, hash } from "./asset-parts";
const revision = z.number().int().nonnegative();
const mergeSelection = {
  fieldId: id,
  keepId: id,
  removeIds: z.array(id).min(1).max(200),
};
const recordTransfer = {
  destination: id,
  recordIds: z.array(id).min(1).max(200),
  mapping: z.record(id, id),
};
const write = { id, expectedRevision: revision, mutationId };
const create = { mutationId, title, parent: id.nullable().optional() };
const page = {
  offset: revision.default(0),
  limit: z.number().int().min(1).max(200).default(50),
};
const text = z.string().max(100000);
const field = fieldSchema.strict().extend({
  title,
  options: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(200)
        .regex(/^[^,，]+$/),
    )
    .max(500)
    .optional(),
});
const view = viewSchema.strict().extend({
  title,
  sort: z.boolean().default(false),
  filter: z.string().default(""),
});
const changes = z
  .array(
    z.discriminatedUnion("op", [
      z.object({
        op: z.literal("insert"),
        beforeRecordId: id.optional(),
        recordId: id.optional(),
        cells: z.record(id, text),
      }),
      z.object({
        op: z.literal("update"),
        recordId: id,
        cells: z.record(id, text),
      }),
      z.object({ op: z.literal("delete"), recordId: id }),
    ]),
  )
  .min(1)
  .max(200);
const block = {
  text,
  type: z
    .enum(["paragraph", "heading", "codeBlock", "blockquote"])
    .default("paragraph"),
  level: z.number().int().min(1).max(6).default(2),
};
const flow = { ...write, flowId: id };
const files = { format: z.enum(["csv", "xlsx", "markdown"]) };
function op<S extends z.ZodRawShape>(
  scope: Scope,
  description: string,
  inputSchema: S,
) {
  return { scope, description, inputSchema };
}
const targets = z
  .array(z.strictObject({ id, expectedRevision: revision }))
  .min(1)
  .max(500);
const transfer = {
  incremental: z.boolean().default(false),
  files: z
    .array(
      z.strictObject({
        path: z.string().min(1).max(1024),
        data: z.string().base64().max(6000000),
      }),
    )
    .min(1)
    .max(300),
  parent: id.nullable().default(null),
};
import { config, decision, group } from "./directory";
import { linkChanges, bulkLinks } from "./share-links";
import { liveConfig } from "./live-table";
const findText = {
  query: z.string().min(1).max(500),
  replacement: z.string().max(4000),
  caseSensitive: z.boolean().default(false),
  occurrence: z.number().int().positive().optional(),
};
const boardTemplate = z.enum([
  "home",
  "project",
  "analytics",
  "food",
  "travel",
  "knowledge",
  "blank",
]);
export const extraTools = {
  query_daily_notes: op(
    "read",
    "查询每日笔记日期、资源 ID 与日记工作区设置；可传起止日期",
    {
      from: dailyDateSchema.optional(),
      to: dailyDateSchema.optional(),
      ...page,
    },
  ),
  set_daily_config: op(
    "edit",
    "按默认工作台版本设置日记时区、模板、目录、快速记录模板与任务表映射",
    { ...write, config: dailyConfigSchema },
  ),
  ensure_daily_note: op(
    "edit",
    "按工作区时区日期打开或创建唯一每日笔记；回收站笔记需先恢复",
    { date: dailyDateSchema.optional(), mutationId },
  ),
  quick_capture: op(
    "edit",
    "渲染安全占位符并追加每日笔记、创建普通笔记或写入原多维表记录；已有目标须传当前版本",
    {
      target: quickCaptureSchema,
      variables: captureVariablesSchema,
      mutationId,
    },
  ),
  query_tasks: op("read", "查询原笔记任务块和原多维表任务记录；不创建副本", {
    filter: taskFilterSchema.default({}),
    ...page,
  }),
  update_task: op(
    "edit",
    "按资源版本与原任务块/记录 ID 编辑完成状态、优先级、起止日期与复发规则",
    { ...write, taskId: id, patch: taskPatchSchema },
  ),

  ensure_note_map: op(
    "edit",
    "按需初始化私人白板，省略 folderId 表示全局，已有白板只返回 ID 和版本",
    { folderId: id.optional(), mutationId },
  ),
  ensure_default_board: op(
    "edit",
    "初始化默认首页，已存在时返回原 ID 和版本，不覆盖",
    { mutationId },
  ),
  create_board: op("edit", "按模板或完整配置创建工作台", {
    ...create,
    template: boardTemplate.optional(),
    board: boardSchema.optional(),
  }),
  duplicate_board: op("edit", "按版本复制工作台布局和数据源，不复制分享权限", {
    ...create,
    sourceId: id,
    expectedRevision: revision,
  }),
  edit_board_tiles: op(
    "edit",
    "原子新增、更新、移动或删除组件。index 从 0 开始，更新保留未指定属性",
    {
      ...write,
      edits: z
        .array(
          z.discriminatedUnion("op", [
            z.strictObject({
              op: z.literal("add"),
              tile: boardTile,
              index: revision.optional(),
            }),
            z.strictObject({
              op: z.literal("update"),
              tileId: id,
              patch: boardTile.omit({ id: true }).partial(),
              index: revision.optional(),
            }),
            z.strictObject({ op: z.literal("delete"), tileId: id }),
          ]),
        )
        .min(1)
        .max(80),
    },
  ),
  reset_board_layout: op(
    "edit",
    "恢复工作台默认组件布局，保留数据源及公开范围设置",
    write,
  ),
  fit_columns: op(
    "manage",
    "按当前视图内容估算并保存列宽，省略 fieldIds 时处理全部可见列",
    {
      ...write,
      viewId: id,
      fieldIds: z.array(id).min(1).max(500).optional(),
    },
  ),
  preview_note_replace: op(
    "read",
    "预览正文文字替换，occurrence 从 1 开始，省略表示全部",
    { id, ...findText, ...page },
  ),
  replace_note_text: op(
    "edit",
    "按版本原子替换正文文字，occurrence 从 1 开始，省略表示全部",
    { ...write, ...findText },
  ),
  list_public_links: op("share", "列出独立分享链接、权限和访问统计", {
    id: id.optional(),
  }),
  manage_public_link: op(
    "share",
    "创建或变更独立公开链接；重置与撤销立即失效",
    { ...write, operation: linkChanges },
  ),
  revoke_public_links: op("share", "按链接版本批量撤销独立分享", {
    mutationId,
    targets: bulkLinks,
  }),
  live_table_status: op("share", "查询实时表格分享和 API 配置", { id }),
  set_live_table: op("share", "发布、变更或撤销实时表格", {
    ...write,
    version: revision,
    config: liveConfig.nullable(),
    rotate: z.boolean().optional(),
  }),
  flatten_directory: op(
    "share",
    "将已发布三字段关联清单转换为单表，原链接改为可编辑",
    {
      ...write,
      version: revision,
      libraryRevision: revision,
      aliasTitle: title,
    },
  ),
  import_directory: op("edit", "原子导入标签、别名及有序关联库", {
    mutationId,
    title,
    library: title,
    groups: z.array(group).min(1).max(1000),
  }),
  directory_status: op("share", "读取关联清单配置与协作历史", { id }),
  set_directory: op(
    "share",
    "设置关联清单链接，keepLink 保留同一来源的现有链接及标注，null 撤销",
    {
      ...write,
      version: revision,
      config: config.nullable(),
      keepLink: z.boolean().optional(),
    },
  ),
  review_directory: op("manage", "审核、撤销关联操作或解决标注", {
    ...write,
    version: revision,
    event: mutationId,
    decision,
  }),
  list_reminders: op("read", "查询工作区或指定资源的提醒", {
    id: id.optional(),
    ...page,
  }),
  change_reminder: op("edit", "创建提醒或标记已读、归档、稍后提醒、取消", {
    ...write,
    patch: reminderPatch,
  }),
  form_status: op("share", "读取表单发布状态", { id, viewId: id }),
  set_form_link: op("share", "发布、暂停或撤销表单链接", {
    ...write,
    viewId: id,
    state: z.enum(["published", "paused", "revoked"]),
  }),
  preview_import: op(
    "read",
    "预览 Notion ZIP、Markdown 目录或 XLSX，文件 data 传 base64",
    transfer,
  ),
  commit_import: op("edit", "按预览批次写入，自动跳过重复项", {
    ...transfer,
    token: id.optional(),
    mutationId,
    batch: id,
    exclude: z.array(id).optional(),
  }),
  export_workspace: op("read", "导出工作区或指定目录为 ZIP，返回 base64 数据", {
    root: id.nullable().default(null),
    format: z.enum(["csv", "xlsx"]).default("xlsx"),
  }),
  batch_resources: op(
    "edit",
    "按版本原子收藏、移动、排列收藏、移入和恢复回收站或确认后设置图标（icons 与 targets 的 ID 一一对应）",
    {
      mutationId,
      targets,
      patch: z.union([
        z.strictObject({ icons: z.array(z.strictObject({ id, icon: pageIcon })).min(1).max(500) }),
        z.strictObject({ favorite: z.boolean() }),
        z.strictObject({ parent: id.nullable() }),
        z.strictObject({ reorder: z.literal(true) }),
        z.strictObject({ deleted: z.boolean() }),
        z.strictObject({ undoImport: id }),
        z.strictObject({ readThrough: revision }),
      ]),
    },
  ),
  purge_resources: op(
    "purge",
    "永久移除指定回收站项目及其子项，须完整列出目标和版本",
    { mutationId, targets, confirm: z.literal("PURGE") },
  ),
  preview_trash: op("manage", "预览已删除的资源及其包含的子项版本", { id }),
  list_removed: op(
    "read",
    "列出资源历史中可单独恢复的记录、字段、视图和自动化",
    { id, ...page },
  ),
  restore_removed: op("manage", "按删除事件恢复单项，恢复自动化时保持停用", {
    ...write,
    key: z.enum(["rows", "fields", "views", "rules", "workflows"]),
    itemId: id,
    event: id,
  }),
  list_deleted_templates: op("read", "列出已删除模板", {}),
  restore_template: op("manage", "恢复云端模板", {
    templateId: id,
    mutationId,
    expectedRevision: revision,
  }),
  create_folder: op("edit", "创建目录", create),
  create_shortcut: op("edit", "创建快捷方式", { ...create, target: id }),
  create_table: op(
    "edit",
    "创建多维表，字段 ID 自定义。状态字段使用 type=choice，statusGroups 与 options 逐项对应（todo/doing/done）",
    {
      ...create,
      fields: z.array(field).min(1).max(200).optional(),
    },
  ),
  batch_blocks: op(
    "edit",
    "按正文顺序批量复制、删除、移至开头或末尾、合并分栏或取消分栏",
    {
      ...write,
      blockIds: z.array(id).min(1).max(1000),
      operation: blockAction,
    },
  ),
  write_note_widget: op(
    "edit",
    "插入或按 blockId 更新公式、书签、网页、日期、目录或手动自动化按钮",
    {
      ...write,
      widget: widgetSchema,
      blockId: id.optional(),
      index: revision.optional(),
    },
  ),
  query_note_links: op("read", "按笔记 ID 查询出链、反链和未链接提及（仅建议）", {
    id,
    direction: z.enum(["outgoing", "incoming", "mentions"]).default("incoming"),
    ...page,
  }),
  query_note_relationships: op("read", "按笔记 ID 查询一至两跳局部语义关系图", {
    id,
    hops: z.union([z.literal(1), z.literal(2)]).default(1),
    source: z.enum(["all", "body", "manual"]).default("all"),
    tagId: id.optional(),
  }),
  insert_note_link: op("edit", "插入稳定笔记或目标块链接；指定 sourceBlock 则追加到该文本块", {
    ...write,
    target: id,
    targetBlock: id.optional(),
    sourceBlock: id.optional(),
    label: title.optional(),
  }),
  set_note_relation: op("edit", "添加或移除手工语义关联，不改变目录与正文", {
    ...write,
    target: id,
    linked: z.boolean(),
  }),
  list_clip_targets: op(
    "read",
    "仅查询可选剪藏目标的名称、目录、修订和可用标签，不返回正文",
    {
      query: z.string().max(200).optional(),
      kind: z.enum(["note", "folder"]).optional(),
      ...page,
    },
  ),
  clip_web_page: op(
    "edit",
    "保存客户端提供的纯文本网页剪藏、来源 URL、标签。按规范化 URL 去重，重试复用 mutationId",
    webClipInput.shape,
  ),
  query_note_library: op("read", "查询全部笔记的自定义属性及保存视图；linkedTo 筛选双向直接语义关联", {
    viewId: id.optional(),
    tagId: id.optional(),
    within: id.optional(),
    linkedTo: id.optional(),
    query: z.string().max(500).optional(),
    ...page,
  }),
  set_note_library: op(
    "edit",
    "按版本保存默认工作台下的笔记属性定义和命名视图",
    {
      ...write,
      config: noteLibrarySchema,
    },
  ),
  set_note_properties: op("edit", "按版本更新原笔记的属性，空字符串清除值", {
    ...write,
    properties: notePropertyPatchSchema,
  }),
  set_note_metadata: op("edit", "更新原笔记的类型化属性、标签和别名", {
    ...write,
    metadata: noteMetadataPatchSchema,
  }),
  set_page_style: op(
    "edit",
    "设置组件联动（style.linkage 或 style.board.linkage）、工作台布局及数据源（style.board）、私人笔记地图（style.noteMap，仅 ensure_note_map 返回的资源）、封面、全宽与锁定。笔记、工作台、文件夹、表格的 style.icon 支持 Emoji、lucide:blue:Rocket 格式或空字符串移除。文件夹和表格只支持 icon",
    {
      ...write,
      style: pageStyle.omit({ noteLibrary: true, noteProperties: true }),
    },
  ),
  transform_page: op(
    "edit",
    "整理笔记格式 format 或转换为待办 tasks。table 从笔记创建同目录独立表格，note 从表格创建笔记，均保留原页面。",
    { ...write, format: z.enum(["format", "tasks", "table", "note"]) },
  ),
  block_to_page: op("edit", "将顶层块转换为子页", {
    ...write,
    blockId: id,
    title: title.optional(),
  }),
  page_to_blocks: op("manage", "将直接子页并入正文并移至回收站", {
    ...write,
    childId: id,
    childRevision: revision,
  }),
  update_resource: op("edit", "重命名、收藏、移动、排序或更新收集正文", {
    collectionText: text.optional(),
    ...write,
    collection: collectionSchema.optional(),
    title: title.optional(),
    parent: id.nullable().optional(),
    order: z.number().optional(),
    favorite: z.boolean().optional(),
  }),
  purge_resource: op(
    "purge",
    "从回收站永久移除无子项的资源，须确认标题，历史及归档保留",
    { ...write, confirmTitle: title },
  ),
  list_trash: op("read", "列出回收站", page),
  trash_resource: op("manage", "移入回收站", write),
  restore_resource: op("manage", "从回收站恢复", write),
  replace_note: op(
    "edit",
    "替换笔记全文，默认纯文本，format=markdown 解析富文本",
    { ...write, text, format: z.enum(["text", "markdown"]).optional() },
  ),
  embed_table: op(
    "edit",
    "在笔记中嵌入已有多维表格，默认追加并显示首个视图，可用 replaceBlockId 原位替换表格引用",
    {
      ...write,
      tableId: id,
      viewId: id.optional(),
      replaceBlockId: id.optional(),
      index: revision.optional(),
    },
  ),
  insert_block: op("edit", "插入顶层笔记块，默认追加", {
    ...write,
    ...block,
    index: revision.optional(),
  }),
  update_block: op("edit", "按 block_id 替换顶层笔记块", {
    ...write,
    ...block,
    blockId: id,
  }),
  delete_block: op("edit", "删除顶层笔记块", { ...write, blockId: id }),
  list_record_templates: op("read", "列出记录模板与表格、视图默认值", { id }),
  save_record_template: op(
    "manage",
    "将现有记录和正文保存为模板，传 templateId 时更新模板",
    {
      ...write,
      recordId: id,
      title,
      templateId: id.optional(),
      dateFields: z.array(id).optional(),
      includeBody: z.boolean().optional(),
    },
  ),
  rename_record_template: op("manage", "重命名记录模板", {
    ...write,
    templateId: id,
    title,
  }),
  default_record_template: op(
    "manage",
    "设置表或视图的默认记录模板，传 null 清除",
    { ...write, templateId: id.nullable(), viewId: id.optional() },
  ),
  schedule_record_template: op(
    "publish",
    "设置记录模板的云端重复计划，传 null 停止",
    { ...write, templateId: id, schedule: recordScheduleSchema.nullable() },
  ),
  delete_record_template: op("manage", "删除记录模板并清理默认设置", {
    ...write,
    templateId: id,
  }),
  apply_record_template: op(
    "edit",
    "按模板创建独立记录和详情，可覆盖普通字段",
    {
      ...write,
      templateId: id,
      cells: z.record(id, z.string().max(100000)).optional(),
      today: z.iso.date().optional(),
    },
  ),
  preview_record_merge: op("read", "预览重复记录合并、冲突字段和受影响资源", {
    id,
    ...mergeSelection,
  }),
  merge_records: op("manage", "用预览令牌合并重复记录，保留指定主记录", {
    ...write,
    ...mergeSelection,
    token: z.string().length(64),
  }),
  find_duplicate_records: op(
    "read",
    "按字段查找重复值，忽略空白，返回记录 ID 分组",
    { id, fieldId: id, ...page },
  ),
  set_detail_layout: op(
    "manage",
    "设置表格的详情模式、列数、分区、折叠、置顶、关联表格与空值显示",
    { ...write, layout: detailLayoutSchema },
  ),
  list_fields: op("read", "列出字段及选项", { id }),
  list_views: op("read", "列出视图与筛选、分组和排序设置", { id }),
  list_block_references: op("read", "查询指向此块的引用和同步块", {
    id,
    blockId: id,
    ...page,
  }),
  insert_block_reference: op("edit", "插入动态块引用，可设为同步块", {
    ...write,
    target: id,
    sourceBlock: id,
    synced: z.boolean().default(false),
    index: revision.optional(),
  }),
  detach_block_reference: op("edit", "以独立副本替换块引用", {
    ...write,
    blockId: id,
    sourceRevision: revision,
  }),
  list_blocks: op(
    "read",
    "分页读取笔记顶层内容块，旧块没有 block_id 时可使用 index 编号",
    { id, ...page },
  ),
  read_record: op("read", "按行 ID 读取记录和计算值", { id, recordId: id }),
  set_inverse_links: op(
    "edit",
    "在来源表设置指向目标记录的完整来源记录列表，单选改派需 allowReassign",
    {
      ...write,
      fieldId: id,
      targetRecordId: id,
      sourceIds: z.array(id).max(200),
      allowReassign: z.boolean().optional(),
    },
  ),
  set_links: op("edit", "按 ID 设置记录关联或关联笔记，清空时传空数组", {
    ...write,
    recordId: id,
    fieldId: id,
    targets: z.array(id).max(200),
  }),
  set_record_parent: op("edit", "设置父记录，null 移至顶层，禁止循环", {
    ...write,
    recordId: id,
    parentId: id.nullable(),
  }),
  create_child_record: op("edit", "在指定父记录下新建子记录", {
    ...write,
    parentId: id,
    cells: z.record(id, text),
  }),
  move_record: op("edit", "调整原始记录顺序，index 从零开始", {
    ...write,
    recordId: id,
    index: revision,
  }),
  move_block: op("edit", "移动顶层内容块，index 从零开始", {
    ...write,
    blockId: id,
    index: revision,
  }),
  preview_record_transfer: op("manage", "预览跨表移动、字段映射和正文保留", {
    id,
    ...recordTransfer,
  }),
  transfer_records: op("manage", "按预览令牌原子移动记录到目标表", {
    ...write,
    ...recordTransfer,
    token: z.string().min(1),
  }),
  preview_range: op("read", "预览选区查找替换、序列、多字段写入或矩阵粘贴", {
    id,
    ...rangeScope,
    operation: rangeOperation,
    ...page,
  }),
  edit_range: op(
    "edit",
    "按指定顺序原子编辑选区，paste.expandColumns 新增文本字段需要管理权限",
    {
      ...write,
      ...rangeScope,
      operation: rangeOperation,
    },
  ),
  copy_range: op("read", "按所给记录和字段顺序导出选区", {
    id,
    ...rangeScope,
    format: z.enum(["csv", "tsv", "json"]),
    header: z.boolean().default(false),
  }),
  restore_removed_batch: op("manage", "原子恢复多个已删除项目", {
    ...write,
    targets: z
      .array(
        z.strictObject({
          key: z.enum(["rows", "fields", "views", "rules", "workflows"]),
          id,
          event: id,
        }),
      )
      .min(1)
      .max(200),
  }),
  query_schedule: op("read", "查询时间线、任务依赖、进度与父任务汇总", {
    id,
    viewId: id,
    ...page,
  }),
  schedule_task: op(
    "edit",
    "在时间线或甘特图安排任务，启用顺延时自动调整后续任务",
    { ...write, viewId: id, task: taskEdit },
  ),
  reschedule_tasks: op("edit", "按甘特图依赖与工作日历重新顺延任务", {
    ...write,
    viewId: id,
  }),
  query_chart: op(
    "read",
    "按保存视图与临时联动筛选计算图表，返回各组与透视单元格对应的记录 ID",
    {
      id,
      viewId: id,
      chartId: id.optional(),
      filters: z.array(chartFilter).max(40).default([]),
    },
  ),
  query_records: op(
    "read",
    "按条件查询记录，支持排序、分页和分页前的数字列统计",
    {
      stats: z
        .record(id, z.enum(["sum", "avg", "min", "max", "count"]))
        .optional(),
      id,
      viewId: id.optional(),
      ...page,
      conditions: view.shape.conditions,
      matchAny: z.boolean().optional(),
      sorts: view.shape.sorts,
    },
  ),
  comment_record: op("edit", "新增、修改或删除记录备注，修改删除需 commentId", {
    ...write,
    recordId: id,
    commentId: id.optional(),
    text: z.string().trim().min(1).max(5000).optional(),
    remove: z.boolean().optional(),
  }),
  delete_record: op("manage", "删除记录", { ...write, recordId: id }),
  batch_records: op(
    "edit",
    "同表批量增改删，包含删除需要管理授权，整批原子提交",
    { ...write, changes },
  ),
  create_field: op(
    "manage",
    "新增字段，状态字段使用 type=choice，statusGroups 与 options 逐项对应（todo/doing/done）。可用 position 指定视图及右邻字段，defaultValue 用选项名称，多选以逗号分隔",
    {
      position: z.object({ viewId: id, beforeFieldId: id }).optional(),
      ...write,
      field,
    },
  ),
  update_field: op(
    "manage",
    "按 ID 更新字段和选项，状态字段使用 type=choice，statusGroups 与 options 逐项对应（todo/doing/done），传 false 转回单选。提供完整定义，保留 optionIds 可重命名，defaultValue 使用新名称，多选以逗号分隔",
    { ...write, field },
  ),
  duplicate_fields: op("manage", "按视图顺序一次复制多列及数据", {
    ...write,
    viewId: id,
    fieldIds: z.array(id).min(1).max(500),
  }),
  delete_fields: op("manage", "原子删除多列，主字段和被引用字段阻止整批操作", {
    ...write,
    viewId: id,
    fieldIds: z.array(id).min(1).max(500),
  }),
  duplicate_records: op(
    "edit",
    "批量复制记录及其详情，返回新记录 ID 到原 ID 的映射",
    { ...write, recordIds: z.array(id).min(1).max(500) },
  ),
  delete_field: op("manage", "删除未引用的非主字段", { ...write, fieldId: id }),
  create_view: op("manage", "新增视图，支持布局、分组、排序和过滤", {
    ...write,
    view,
  }),
  update_view: op("manage", "按 ID 替换视图设置", { ...write, view }),
  delete_view: op("manage", "删除未锁定、可编辑的非默认视图，至少保留一个", {
    ...write,
    viewId: id,
  }),
  apply_formula: op("manage", "应用公式草稿", { ...write, draftId: id }),
  update_workflow: op("edit", "更新已有工作流草稿", {
    ...flow,
    definition: definitionSchema,
  }),
  publish_workflow: op("publish", "发布并启用已审核的工作流草稿", flow),
  save_rule: op(
    "publish",
    "新增快捷规则或按 ruleId 更新已有规则。change 监听单选字段，value 为 @history 时按北京时间追加变化到文本字段。通用日志用 journal.fields（all 或字段 ID 列表）、position（start/end）、watch=__journal__、equals 为空、value 为含 {{操作时间}} {{变更字段}} {{变更前的值}} {{变更后的值}} {{操作来源}} 的模板",
    {
      ...write,
      ruleId: id.optional(),
      rule: z.strictObject({
        name: title,
        enabled: z.boolean(),
        trigger: z.enum(["create", "change"]),
        journal: journalSchema.optional(),
        watch: id,
        equals: text,
        target: id,
        value: text,
      }),
    },
  ),
  delete_rule: op("publish", "按 ID 删除快捷规则", { ...write, ruleId: id }),
  set_table_options: op(
    "manage",
    "修改主字段、行详情模式或视图顺序（全部视图 ID 的排列）",
    {
      ...write,
      primary: id.optional(),
      detailMode: z.enum(["off", "on_demand", "auto"]).optional(),
      viewOrder: z.array(id).nonempty().optional(),
    },
  ),
  ensure_record_detail: op(
    "edit",
    "创建或取得指定行的详情笔记，后续按 detailId 与 detailRevision 编辑",
    { ...write, recordId: id },
  ),
  set_rule_enabled: op("publish", "启用或停用表格快捷规则", {
    ...write,
    ruleId: id,
    enabled: z.boolean(),
  }),
  set_workflow_enabled: op("publish", "启用或停用已发布的工作流", {
    ...flow,
    enabled: z.boolean(),
  }),
  run_workflow: op("publish", "执行手动工作流，recordId 限定当前记录", {
    ...flow,
    recordId: id.optional(),
  }),
  delete_workflow: op("publish", "删除工作流", flow),
  list_history: op("read", "按版本列出历史摘要", { id, ...page }),
  read_version: op("read", "读取历史版本", { id, revision }),
  compare_versions: op("read", "对比历史版本", {
    id,
    from: revision,
    to: revision,
  }),
  restore_version: op(
    "manage",
    "恢复历史内容并生成新版本，保留当前自动化授权状态",
    { ...write, revision },
  ),
  list_recent_notes: op(
    "read",
    "最近新建、修改标题或正文的笔记，按编辑时间倒序，排除回收站与记录详情",
    { limit: z.number().int().min(1).max(100).default(5) },
  ),
  list_templates: op("read", "列出云端模板", {}),
  save_template: op("edit", "将笔记或表格结构另存为云端模板", {
    ...write,
    title,
  }),
  create_from_template: op("edit", "使用云端模板新建页面", {
    ...create,
    templateId: id,
  }),
  rename_template: op("manage", "重命名云端模板", {
    templateId: id,
    mutationId,
    title,
    expectedRevision: revision,
  }),
  delete_template: op("manage", "删除指定云端模板", {
    templateId: id,
    mutationId,
    expectedRevision: revision,
  }),
  list_activity: op(
    "read",
    "读取 MCP 与 API 操作审计，changesOnly 返回实际变更 {items, before}，用 before 继续",
    {
      changesOnly: z.boolean().optional(),
      before: revision.optional(),
      tool: id.optional(),
    },
  ),
  activity_detail: op("read", "查看操作变更详情", {
    seq: z.number().int().positive(),
  }),
  query_board: op(
    "read",
    "读取工作台布局、字段映射及合并记录，默认读取默认首页",
    {
      id: id.default(HOME_BOARD_ID),
      ...page,
    },
  ),
  query_map: op("read", "按视图读取地理位置与卡片数据", {
    id,
    viewId: id,
    ...page,
  }),
  convert_map: op("manage", "将地图原位转换为关联表格", {
    ...write,
    mapId: id,
  }),
  import_places: op("edit", "批量添加 WGS84 地点，按同名同址或同名近邻去重", {
    ...write,
    mapId: id,
    places: importPlaces,
  }),
  set_map_cluster: op("edit", "设置地图聚合和图层顺序、颜色、显隐、编辑锁", {
    ...write,
    mapId: id,
    cluster: z.boolean(),
    layers: geoLayers.optional(),
  }),
  create_share: op(
    "share",
    "分享整篇笔记及嵌入视图，独立表格快照需指定行和列",
    {
      ...write,
      mapViewId: id.optional(),
      maps: mapChoices.optional(),
      download: z.boolean().optional(),
      rows: z.array(id).optional(),
      fields: z.array(id).min(1).optional(),
    },
  ),
  revoke_share: op("share", "撤销公开分享或单独撤销地图视图", {
    ...write,
    mapViewId: id.optional(),
  }),
  list_shares: op("share", "列出已公开分享", {}),
  upload_attachment_part: op(
    "edit",
    "暂存纯 Base64 分片，partId 为该字符串的 digest，重复提交幂等",
    { ...write, partId: hash, data: z.string().min(4).max(4194304) },
  ),
  set_image_style: op("edit", "按笔记附件块 ID 设置对齐、百分比宽度和说明", {
    ...write,
    blockId: id,
    style: imageStyleSchema,
  }),
  complete_attachment: op("edit", "校验有序分片并关联附件", {
    ...write,
    ...manifest.shape,
    repairAssetId: hash.optional(),
    replaceBlockId: id.optional(),
    recordId: id.optional(),
    fieldId: id.optional(),
  }),
  upload_attachment: op(
    "edit",
    "上传附件并追加到笔记或表格记录，data 为 base64 data URL",
    {
      ...write,
      name: title,
      repairAssetId: hash.optional(),
      replaceBlockId: id.optional(),
      data: z
        .string()
        .max(6000000)
        .regex(/^data:[\w.+-]+\/[\w.+-]+;base64,[a-zA-Z0-9+/]+=*$/),
      recordId: id.optional(),
      fieldId: id.optional(),
    },
  ),
  download_attachment: op("read", "按资源与附件 ID 下载附件", {
    id,
    part: z.number().int().nonnegative().optional(),
    assetId: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  attachment_inventory: op(
    "read",
    "工作区附件清单、缺失状态与当前可见引用，支持分页和未引用筛选",
    { ...page, unused: z.boolean().optional() },
  ),
  list_attachments: op("read", "列出资源引用的附件", { id }),
  remove_attachment: op("manage", "从当前资源移除附件引用，保留历史", {
    ...write,
    assetId: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  export_resource: op("read", "导出 Markdown、CSV 或 XLSX，二进制使用 base64", {
    id,
    ...files,
  }),
  import_resource: op(
    "edit",
    "从 Markdown、CSV 或 XLSX 新建资源，二进制使用 base64",
    { ...create, ...files, data: z.string().max(4000000) },
  ),
};
export type Action = keyof typeof extraTools;
export type Command = {
  [K in Action]: { action: K } & z.output<
    z.ZodObject<(typeof extraTools)[K]["inputSchema"]>
  >;
}[Action];
