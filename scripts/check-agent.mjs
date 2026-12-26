import assert from "node:assert/strict";
import {
  toolsFor,
  classifyCommand,
  operationNames,
  bindStep,
  mayExecute,
  requiresReview,
  createdTargets,
} from "./agent-lib.mjs";
const requests = {
  query_note_links: "查询笔记反链|查询笔记出链|note backlinks",
  query_note_relationships: "局部语义关系图|note relationships",
  insert_note_link: "插入笔记链接|引用笔记内容块|link to note",
  set_note_relation: "添加手工语义关联|移除手工语义关联",
  query_note_library: "查询关联笔记范围|查询全部笔记属性|query note base",
  set_note_metadata: "设置笔记别名|设置笔记标签|set note metadata",
  ensure_daily_note: "打开今天的日记|创建指定日期日记|open daily note",
  query_daily_notes: "查询每日笔记|查看每日笔记回顾",
  set_daily_config: "设置日记时区|配置速记模板",
  quick_capture: "在每日笔记记下|添加到今日笔记|quick capture",
  query_tasks: "查询统一任务|查找逾期笔记任务",
  update_task: "把笔记任务设为完成|修改笔记任务到期日|update note task",
  list_clip_targets: "查找网页剪藏目标|list clip targets",
  clip_web_page: "保存网页剪藏|剪藏提供的网页文本|clip web text",
  create_note:
    "新建笔记记录产品目标|写一篇复盘|创建笔记「项目计划」|给团队新建页面|new note for work",
  search_resources:
    "搜索工作区内所有复盘|搜索笔记找合同|查找笔记中的价格|查找页面 Luma|search notes about the budget",
  update_resource:
    "给此页面重命名|改名字叫里程碑|帮我改标题|移动到收件箱|收藏页面",
  create_field:
    "帮我加一列|加个字段叫日期|新增列费用|添加列保存结果|插入列地点|add column email",
  create_record:
    "帮我加一行|新增记录|在表里加一条|创建任务跟进|增加一个新增行|插入行保存这条消息|add row Alice|插入一行预算",
  update_record:
    "把这条任务标为完成|修改记录状态|更新任务进度|给今天的待办打勾|update row 2|改状态为处理中",
  delete_field:
    "把这一列删了|删除列价格|删掉这列|移除列城市|delete column email",
  delete_record: "把这行删了|删掉这行|删除行 2|移除行测试|delete row 4",
  update_view:
    "把视图改个名字|视图改名叫本月|重命名视图 A|修改视图筛选|rename view backlog",
  create_table:
    "新建多维表格|新建表格记录计划|新建一张表|创建多维表格任务|create table tasks",
  fit_columns: "自适应列宽|调整列宽|自动列宽|fit columns",
  query_records: "查询记录|筛选记录状态|查找记录餐厅|搜索表格|find records",
  draft_workflow: "保存草稿|保存草稿供下次运行",
};
let count = 0;
for (const [name, list] of Object.entries(requests))
  for (const text of list.split("|")) {
    assert.equal(toolsFor(text)[0].split(" ")[0], name, text);
    count++;
  }
for (const text of [
  "转为多维表格",
  "改为纯多维表格",
  "我意思把笔记改为纯多维表格",
  "把待办整理成一张表",
  "转为独立多维表格「项目」",
  "改成表格",
  "把笔记转换成表格",
  "convert to database",
  "生成一张表格",
  "换成多维表格",
]) {
  assert.ok(classifyCommand(text).table, text);
  assert.ok(!classifyCommand(text, true).table);
  count += 2;
}
for (const command of [
  "转为多维表格",
  "追加一段",
  "修改标题",
  "改为待办",
  "整理格式",
  "润色全文",
  "重写笔记",
  "生成表格",
]) {
  for (const phrase of [
    "不要" + command,
    "怎么" + command,
    "已经" + command,
    command + "？",
    "先别" + command,
  ]) {
    const r = classifyCommand(phrase);
    assert.ok(
      !r.automatic && !r.table && !r.tasks && !r.format && !r.edit,
      phrase,
    );
    count++;
  }
}
for (const origin of ["Ask", "Plan", "Agent"])
  for (const mode of ["Ask", "Plan", "Agent"])
    for (const readonly of [true, false])
      for (const scope of [
        "read",
        "edit",
        "manage",
        "share",
        "publish",
        "purge",
      ]) {
        const expected =
          scope === "read"
            ? origin !== "Plan" && mode !== "Plan"
            : origin === "Agent" && mode === "Agent" && !readonly;
        assert.equal(mayExecute(mode, origin, scope, readonly), expected);
        count++;
      }
for (const [name, scope] of [
  ["delete_field", "edit"],
  ["batch_resources", "edit"],
  ["replace_note", "edit"],
  ["set_live_table", "share"],
  ["save_rule", "publish"],
  ["purge_resources", "purge"],
]) {
  assert.equal(requiresReview(name, scope), true);
  count++;
}
for (let n = 1; n <= 4; n++) {
  const done = Array.from({ length: n }, (_, j) => ({
    id: "doc" + j,
    revision: j + 2,
  }));
  for (let j = 1; j <= n; j++) {
    const ref = "$" + j;
    const args = { id: ref + ".id", expectedRevision: ref + ".revision" };
    assert.deepEqual(bindStep(args, done), {
      id: "doc" + (j - 1),
      expectedRevision: j + 1,
    });
    assert.throws(() => bindStep(args, done.slice(0, j - 1)));
    count += 2;
  }
  const steps = done.map(() => ({ name: "create_note", args: {} }));
  assert.equal(createdTargets(steps, done).length, n);
  assert.equal(createdTargets(steps, done.slice(1)), undefined);
  assert.equal(
    createdTargets(
      [{ name: "update_resource", args: {} }, ...steps.slice(1)],
      done,
    ),
    undefined,
  );
  count += 3;
}
// Crossing page boundaries or adding a second goal must not run only the first shortcut.
const compoundTasks = [
  "把项目 A 改为多维表格",
  "把这篇笔记转为表格",
  "给今天的会议生成标题",
  "润色全文",
  "整理这篇笔记的格式",
  "把行程转为待办",
  "把这张表转为笔记",
  "在当前页追加一个结论",
  "生成一张表格",
  "把文档改为任务列表",
];
for (const first of compoundTasks)
  for (const next of [
    "然后移动到归档目录",
    "同时给项目页追加链接",
    "之后查询版本历史",
    "再把结论复制到周报",
    "并且更新看板",
    "接着创建项目视图",
    "并给负责人设置提醒",
    "再为每条记录生成摘要",
    "并将原文保留在收件箱",
    "再创建一篇会议纪要",
  ]) {
    const task = first + "，" + next;
    const c = classifyCommand(task);
    assert.ok(
      !c.table && !c.note && !c.tasks && !c.format && !c.edit && !c.automatic,
      task,
    );
    count++;
  }
for (const task of [
  "把表格的名称改为进度表",
  "帮我把多维表格中的状态改成完成",
  "把表格转成笔记",
  "把新建的表格换成列表视图",
]) {
  assert.equal(classifyCommand(task).table, false, task);
  count++;
}
for (const name of Object.keys(operationNames)) {
  assert.equal(toolsFor(name)[0].split(" ")[0], name);
}
assert.ok(count >= 200);
console.log(
  count +
    " offline agent assertions plus " +
    Object.keys(operationNames).length +
    " exact tool lookups",
);
