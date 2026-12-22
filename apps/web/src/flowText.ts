import { tr } from "./i18n";
export const triggers = {
  create: "新增记录",
  change: "字段值变化",
  enter: "首次满足条件",
  manual: "手动运行",
  daily: "每天定时",
  document: "笔记内容变化",
};
export const actions = {
  set: "更新当前记录",
  insert: "向其他表新增记录",
  append: "追加到笔记",
  note: "创建笔记",
  notify: "发送通知",
  remind: "创建提醒",
  cancel: "取消提醒",
  webhook: "发送 Webhook",
  http: "HTTP 请求",
  ai: "AI 总结",
};
const reasons: Record<string, string> = {
  revision: "数据已更改，请检查后重新运行",
  path: "响应路径不存在",
  symbol: "股票代码必须为六位数字",
  quote: "行情返回格式或股票代码不匹配",
  params: "连接参数不匹配",
  connection: "请检查连接和请求参数",
  quota: "AI 今日额度已用完",
  provider: "模型服务不可用",
  model: "模型调用失败",
  service: "模型服务不可用",
  binding: "未配置 Workers AI",
  timeout: "请求超时",
  request: "请求失败",
  server: "远程服务异常",
  size: "响应过大",
  json: "无法解析 JSON",
  value: "字段类型或写入值不匹配",
  empty: "未返回内容",
  snapshot: "请检查快照表、日期和字段映射",
  external: "请检查云端服务、外部步骤和触发方式",
  limit: "超出执行限制",
  destination: "请检查目标表和写入字段",
  input: "请检查输入字段",
  zone: "无效时区",
  invalid: "请检查字段、表达式和目标资源",
};
export function reasonText(code: string) {
  return /^http-\d+$/.test(code)
    ? "HTTP " + code.slice(5)
    : tr(reasons[code] ?? "请检查字段、表达式和目标资源") + " · " + code;
}
