// Keep the public entry independent of the account bootstrap and offline store.
void import("./LiveTable").catch(() => {
  const preview = document.getElementById("live-preview");
  const status =
    preview?.querySelector(".lp-tools") ?? document.getElementById("root")!;
  preview?.removeAttribute("aria-busy");
  status.setAttribute("role", "alert");
  status.textContent = "表格加载失败，请刷新重试";
});
