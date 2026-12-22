// Shared by the Worker and the public controls. No workspace language storage.
const messages = {
  关闭: "Close",
  复制链接: "Copy link",
  复制代码: "Copy code",
  已复制: "Copied",
  复制失败: "Copy failed",
  更多: "More",
  跟随系统: "System",
  浅色: "Light",
  深色: "Dark",
  "打印或另存为 PDF": "Print or save as PDF",
  目录: "Contents",
  记录详情: "Record details",
  暂无记录: "No records",
  搜索: "Search",
  表格视图: "Table view",
  列表视图: "List view",
  还原: "Restore",
  放大: "Expand",
  筛选: "Filter",
  全部: "All",
  空值: "Empty",
  排序: "Sort",
  原始顺序: "Original order",
  降序: " descending",
  升序: " ascending",
  搜索记录: "Search records",
  未命名: "Untitled",
  只读分享: "Read-only",
  私有地图: "Private map",
  私有引用: "Private reference",
};
export const shareLanguage = (en: boolean) => (key: keyof typeof messages) =>
  en ? messages[key] : key;
export function recordCount(en: boolean, count: number) {
  if (!count) return shareLanguage(en)("暂无记录");
  return en
    ? count + " record" + (count === 1 ? "" : "s")
    : "共 " + count + " 条记录";
}
