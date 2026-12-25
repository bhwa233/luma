import { toolsFor } from "./agent-lib.mjs";
// Opt-in only. Sends synthetic tool-selection cases to the configured Luma model.
// Never execute generated calls or send workspace documents.
import { randomUUID } from "node:crypto";
const key = process.env.LUMA_API_TOKEN;
if (!key) throw Error("LUMA_API_TOKEN required");
const headers = {
  Authorization: "Bearer " + key,
  "Content-Type": "application/json",
};
const url = "https://luma.bhwa233.com/api/v1";
const catalog = await fetch(url, { headers });
if (!catalog.ok) throw Error("catalog HTTP " + catalog.status);
const { operations } = await catalog.json();
const cases = [
  ["当前是普通笔记，转为多维表格", "transform_page"],
  ["在当前表中帮我加一行", "create_record"],
  ["帮我加一列预算", "create_field"],
  ["把这一列删了", "delete_field"],
  ["把这条任务标为完成", "update_record"],
  ["把当前视图改个名字", "update_view"],
  ["创建笔记，然后重命名", "create_note"],
  ["新建表格记录项目", "create_table"],
  ["整理一下笔记格式", "transform_page"],
  ["在当前表格中配置每天自动总结的草稿", "draft_workflow"],
];
const prompt = JSON.stringify({
  instructions:
    "为每条独立需求分别选择第一个业务操作。直接返回十个英文操作名组成的 JSON 字符串数组，按原顺序，不解释，不调用工具。",
  tools: operations.map((x) => x.name),
  requests: cases.map(([q]) => ({
    question: q,
    candidates: toolsFor(q).slice(0, 8),
  })),
});
const response = await fetch(url + "/ai_suggest", {
  method: "POST",
  headers,
  body: JSON.stringify({ prompt, mutationId: randomUUID() }),
});
if (!response.ok) throw Error("ai_suggest HTTP " + response.status);
const { text } = await response.json();
const names = JSON.parse(
  text.slice(text.indexOf("["), text.lastIndexOf("]") + 1),
);
const missed = cases.filter(([, expected], i) => names[i] !== expected);
console.log(
  "Model selection",
  cases.length - missed.length,
  "/",
  cases.length,
  "missed",
  missed.map(([q]) => q),
);
if (missed.length) process.exitCode = 1;
