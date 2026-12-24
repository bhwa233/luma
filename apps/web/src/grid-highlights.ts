import { TABLE_EVENT_TYPE, type ListTable } from "@visactor/vtable";
import type { HighlightHeaderWhenSelectCellPlugin } from "@visactor/vtable-plugins";

// The bundled plugin also repaints on every pointer move. Feed it selection
// changes only. A grid can be released while the chunk is loading.
export function bindHeaderHighlight(table: ListTable, host: HTMLElement) {
  let plugin: HighlightHeaderWhenSelectCellPlugin | undefined;
  let loading = false,
    disposed = false;
  function theme() {
    if (!plugin) return;
    const style = getComputedStyle(host);
    const dark = document.documentElement.dataset.theme === "dark";
    plugin.pluginOptions.colHighlightBGColor = dark ? "#152339" : "#e0ecff";
    plugin.pluginOptions.colHighlightColor = style
      .getPropertyValue("--ink")
      .trim();
    plugin.update();
  }
  const observer = new MutationObserver(theme);
  async function select() {
    if (plugin) {
      plugin.clearHighlight();
      plugin.updateHighlight();
      return;
    }
    if (loading) return;
    loading = true;
    try {
      const { HighlightHeaderWhenSelectCellPlugin } =
        await import("@visactor/vtable-plugins");
      if (disposed || table.isReleased) return;
      plugin = new HighlightHeaderWhenSelectCellPlugin({
        rowHighlight: false,
        colHighlight: true,
      });
      plugin.run(undefined, TABLE_EVENT_TYPE.INITIALIZED, table);
      theme();
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    } catch (error) {
      console.warn("VTable header highlight", error);
    } finally {
      loading = false;
    }
  }
  const change = table.on(TABLE_EVENT_TYPE.SELECTED_CELL, select);
  const clear = table.on(TABLE_EVENT_TYPE.SELECTED_CLEAR, () =>
    plugin?.clearHighlight(),
  );
  return () => {
    disposed = true;
    observer.disconnect();
    table.off(change);
    table.off(clear);
    plugin?.release();
  };
}
