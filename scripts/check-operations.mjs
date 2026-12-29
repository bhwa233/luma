// Keep this check offline so typecheck and Cloudflare Builds can run it.
import ts from "typescript";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const read = (p) => readFileSync(p, "utf8");
const names = [
  ...read("packages/contracts/src/operationNames.ts").matchAll(/^\s+(\w+):/gm),
]
  .map((m) => m[1])
  .sort();
const registered = [
  ...Array.from(
    read("apps/worker/src/index.ts").matchAll(/\bregister\(\s*["'](\w+)["']/g),
    (m) => m[1],
  ),
  ...Array.from(
    read("apps/worker/src/operations.ts").matchAll(/^\s+(\w+):\s*op\(/gm),
    (m) => m[1],
  ),
].sort();
assert.deepEqual(
  registered,
  names,
  "HTTP/MCP registration and operation labels differ",
);
const calls = new Set(
  ["coverage", "operations", "directory", "web-clipper"].flatMap((file) =>
    Array.from(
      read("integration/" + file + ".mjs").matchAll(
        /\b(?:rest|tool|both)\(\s*["'](\w+)["']/g,
      ),
      (m) => m[1],
    ),
  ),
);
for (const op of names)
  assert(calls.has(op), "Missing integration case for " + op);

const writes = {
  document: "replace_note append_note",
  command: "",
  field: "create_field update_field delete_field",
  view: "create_view update_view delete_view",
  create: "create_note create_table create_board",
  metadata: "update_resource trash_resource restore_resource",
  cell: "update_record",
  insert: "create_record",
};
const contracts = ts.createSourceFile(
  "index.ts",
  read("packages/contracts/src/index.ts"),
  ts.ScriptTarget.Latest,
  true,
);
const aliases = new Map(
  contracts.statements
    .filter(ts.isTypeAliasDeclaration)
    .map((t) => [t.name.text, t.type]),
);
function discriminants(t) {
  if (ts.isUnionTypeNode(t)) return t.types.flatMap(discriminants);
  if (ts.isTypeReferenceNode(t))
    return discriminants(aliases.get(t.typeName.getText()));
  assert(ts.isTypeLiteralNode(t), "Unrecognized Change type");
  return [
    t.members.find((m) => m.name?.getText() === "op")?.type?.literal?.text,
  ];
}
assert.deepEqual(
  discriminants(aliases.get("Change")).sort(),
  Object.keys(writes).sort(),
  "Map each Change variant to its business operations",
);
const mappings = {
  ...writes,
  左侧插入字段: "create_field update_view",
  右侧插入字段: "create_field update_view",
  工作流:
    "draft_workflow update_workflow publish_workflow set_workflow_enabled delete_workflow",
  快捷规则: "save_rule delete_rule set_rule_enabled",
  手动运行: "run_workflow",
  详情布局: "set_detail_layout",
  导入: "import_resource",
  公式草稿: "draft_formula apply_formula",
  删除字段: "delete_field delete_fields",
  复制字段: "duplicate_fields",
  删除记录: "delete_record",
  复制记录: "duplicate_records",
  拖动记录: "move_record",
  调整记录层级: "set_record_parent create_child_record",
  批量删除: "batch_records",
  批量修改: "batch_records",
  填充选区: "edit_range",
  清空选区: "edit_range",
  批量粘贴: "edit_range",
  从记录模板新建: "apply_record_template",
  记录备注: "comment_record",
  自动化: "list_automations run_workflow",
  移动视图: "set_table_options",
  设置行详情模式: "set_table_options ensure_record_detail",
  主字段: "set_table_options",
  编辑地点: "update_place",
  更新提醒: "change_reminder",
  添加提醒: "change_reminder",
  编辑反向关联: "set_inverse_links",
  新建关联记录: "create_record set_links",
  记录模板: "save_record_template delete_record_template",
  批量恢复: "restore_removed_batch",
  恢复: "restore_removed",
  编辑同步块: "update_block",
  提取历史块: "read_version insert_block",
  恢复版本: "restore_version",
  整理收集: "update_resource",
  转为笔记: "create_note append_note upload_attachment update_resource",
  快速记录: "create_note append_note create_record quick_capture",
  设置日记与任务: "set_daily_config",
  编辑任务来源: "update_task",
  更新工作台:
    "ensure_note_map ensure_default_board create_board duplicate_board query_board edit_board_tiles reset_board_layout set_page_style",
  工作台更新任务: "update_record",
  移动资源: "update_resource",
  撤销: "list_history restore_version",
  重做: "restore_version",
  跨表移动: "transfer_records",
  合并重复记录: "merge_records",
  编辑记录: "update_record",
  转为子页面: "block_to_page",
  转为正文块: "page_to_blocks",
  页面设置: "set_page_style",
  批量设置图标: "batch_resources",
  页面图标: "set_page_style",
  笔记地图: "list_blocks set_page_style",
  设置笔记属性与视图: "set_note_library query_note_library",
  编辑笔记属性: "set_note_properties",
  编辑笔记元数据: "set_note_metadata",
  设置笔记语义关联: "set_note_relation",
  转为多维表格: "convert_map",
  "Luma AI": "ai_suggest",
  增量导入: "preview_import commit_import",
  查找替换: "preview_note_replace replace_note_text",
  自适应列宽: "fit_columns",
  列排序: "update_view",
};
for (const [label, operations] of Object.entries(mappings))
  for (const name of operations.split(" ").filter(Boolean))
    assert(names.includes(name), label + " requires " + name);
const seen = new Set();
for (const file of readdirSync("apps/web/src", { recursive: true }).filter(
  (f) => /\.tsx?$/.test(f),
)) {
  const src = ts.createSourceFile(
    file,
    read("apps/web/src/" + file),
    ts.ScriptTarget.Latest,
    true,
  );
  function visit(n) {
    if (ts.isObjectLiteralExpression(n)) {
      const prop = (k) =>
        n.properties.find((p) => p.name?.getText() === k)?.initializer;
      const op = prop("op")?.text;
      if (op === "command") {
        const label = prop("label");
        if (label) {
          if (ts.isStringLiteral(label) && label.text.trim())
            assert(
              Object.hasOwn(mappings, label.text.trim()),
              file + ": unmapped literal " + label.text,
            );
          const labels = [];
          function strings(e) {
            if (
              ts.isStringLiteral(e) &&
              e.text.trim() &&
              /[\u4e00-\u9fff]|Luma AI/.test(e.text)
            )
              labels.push(e.text.trim());
            else ts.forEachChild(e, strings);
          }
          // e.g. "批量粘贴 " + count + " 行" has only one command prefix.
          let prefix = label;
          while (
            ts.isBinaryExpression(prefix) &&
            prefix.operatorToken.kind === ts.SyntaxKind.PlusToken
          )
            prefix = prefix.left;
          strings(prefix);
          for (const value of labels) {
            assert(
              Object.hasOwn(mappings, value),
              file + ": unmapped UI command " + value,
            );
            seen.add(value);
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(src);
}
console.log(
  names.length +
    " named operations with integration cases; " +
    seen.size +
    " static UI command labels checked",
);
