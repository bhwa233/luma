import { z } from "zod";
import {
  reminderPatch,
  fieldSchema,
  viewSchema,
  definitionSchema,
} from "@luma/contracts";

export const grant = z.enum(["edit", "manage", "share", "publish", "purge"]);
export const grants = z.array(grant).max(5);
export type Scope = z.infer<typeof grant> | "read";
export const id = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((v) => !["__proto__", "constructor", "prototype"].includes(v));
const title = z.string().trim().min(1).max(500);
const mutationId = z.string().uuid();
import { manifest, hash } from "./asset-parts";
const revision = z.number().int().nonnegative();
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
export const extraTools = {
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
    "按版本原子收藏、移动、排列收藏或移入和恢复回收站",
    {
      mutationId,
      targets,
      patch: z.union([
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
  create_table: op("edit", "创建多维表，字段 ID 自定义", {
    ...create,
    fields: z.array(field).min(1).max(200).optional(),
  }),
  update_resource: op("edit", "重命名、收藏、移动或排序资源", {
    ...write,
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
  replace_note: op("edit", "替换笔记全文为纯文本段落", { ...write, text }),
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
  list_fields: op("read", "列出字段及选项", { id }),
  list_views: op("read", "列出视图与筛选、分组和排序设置", { id }),
  list_blocks: op(
    "read",
    "分页读取笔记顶层内容块，旧块没有 block_id 时可使用 index 编号",
    { id, ...page },
  ),
  read_record: op("read", "按行 ID 读取记录和计算值", { id, recordId: id }),
  set_links: op("edit", "按 ID 设置记录关联或关联笔记，清空时传空数组", {
    ...write,
    recordId: id,
    fieldId: id,
    targets: z.array(id).max(200),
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
  query_records: op("read", "按条件查询记录，支持排序和分页", {
    id,
    viewId: id.optional(),
    ...page,
    conditions: view.shape.conditions,
    matchAny: z.boolean().optional(),
    sorts: view.shape.sorts,
  }),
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
    "新增字段，选项由 options 指定，defaultValue 用选项名称，多选以逗号分隔",
    {
      ...write,
      field,
    },
  ),
  update_field: op(
    "manage",
    "按 ID 更新字段和选项，提供完整定义，保留 optionIds 可重命名，defaultValue 使用新名称，多选以逗号分隔",
    { ...write, field },
  ),
  delete_field: op("manage", "删除未引用的非主字段", { ...write, fieldId: id }),
  create_view: op("manage", "新增视图，支持布局、分组、排序和过滤", {
    ...write,
    view,
  }),
  update_view: op("manage", "按 ID 替换视图设置", { ...write, view }),
  delete_view: op("manage", "删除视图，至少保留一个", { ...write, viewId: id }),
  apply_formula: op("manage", "应用公式草稿", { ...write, draftId: id }),
  update_workflow: op("edit", "更新已有工作流草稿", {
    ...flow,
    definition: definitionSchema,
  }),
  publish_workflow: op("publish", "发布并启用已审核的工作流草稿", flow),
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
  create_share: op("share", "创建公开分享，表格需指定行和列", {
    ...write,
    rows: z.array(id).optional(),
    fields: z.array(id).min(1).optional(),
  }),
  revoke_share: op("share", "撤销公开分享", write),
  list_shares: op("share", "列出已公开分享", {}),
  upload_attachment_part: op(
    "edit",
    "暂存纯 Base64 分片，partId 为该字符串的 digest，重复提交幂等",
    { ...write, partId: hash, data: z.string().min(4).max(4194304) },
  ),
  complete_attachment: op("edit", "校验有序分片并关联附件", {
    ...write,
    ...manifest.shape,
    recordId: id.optional(),
    fieldId: id.optional(),
  }),
  upload_attachment: op(
    "edit",
    "上传附件并追加到笔记或表格记录，data 为 base64 data URL",
    {
      ...write,
      name: title,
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
    "工作区附件清单与当前可见引用，支持分页和未引用筛选",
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
