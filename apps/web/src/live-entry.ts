// Keep the public entry independent of the account bootstrap and offline store.
void import("./LiveTable").catch(() => {
  document.getElementById("root")!.textContent = "表格加载失败，请刷新重试";
});
