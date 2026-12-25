import { TABLE_EVENT_TYPE, type ListTable } from "@visactor/vtable";

// The page owns the entire scroll range. Only the visible slice is a canvas.
// VTable still performs hit testing, keyboard navigation and drag autoscroll.
export function bindGridViewport(
  table: ListTable,
  host: HTMLElement,
  key: string,
) {
  const area = host.closest<HTMLElement>(".page-table > .page-grid")!;
  const main = area.closest("main")!;
  const sheet = area.querySelector<HTMLElement>(".canvas-sheet")!;
  const tools = area.parentElement!.querySelector<HTMLElement>(".view-tools")!;
  const header = main.querySelector("header")!;
  const summary = sheet.querySelector<HTMLElement>(".grid-summary")!;
  const add = sheet.querySelector<HTMLElement>(".addrow")!;
  const rail = sheet.querySelector<HTMLElement>(".grid-horizontal")!;
  const span = rail.firstElementChild as HTMLElement;
  const saved = sessionStorage.getItem(key)?.split(",").map(Number);
  // start is the distance the title and secondary controls travel before
  // the sheet sticks. The last 40px bring the add-row action into view.
  let start = 0,
    syncing = false,
    ready = false,
    frame = 0;
  let previous = "";
  function update() {
    syncing = true;
    const top =
      area.getBoundingClientRect().top - main.getBoundingClientRect().top;
    const pin = header.offsetHeight + tools.offsetHeight;
    start = Math.round(top + main.scrollTop - pin);
    rail.style.bottom = summary.offsetHeight + "px";
    const footer = summary.offsetHeight + rail.offsetHeight;
    const total = Math.max(
      table.getAllRowsHeight() + 1,
      table.rowCount <= table.columnHeaderLevelCount ? 91 : 0,
    );
    const usable =
      main.clientHeight - parseFloat(getComputedStyle(main).paddingBottom);
    const height = Math.max(120, usable - Math.max(top, pin) - footer);
    // Reserve the full page range, even when the canvas shows only a few rows.
    const room = Math.max(120, usable - top - main.scrollTop - footer);
    const range = Math.max(room, total + add.offsetHeight);
    area.style.height = range + footer + "px";
    tools.style.top = header.offsetHeight + "px";
    sheet.style.top = pin + "px";
    sheet.style.height = height + footer + "px";
    const offset = Math.max(
      0,
      Math.min(main.scrollTop - start, range - room - start),
    );
    const size = Math.min(total - offset, height);
    add.style.top = total - offset + "px";
    add.style.visibility = total - offset >= height ? "hidden" : "visible";
    const old = host.clientHeight;
    host.style.height = size + "px";
    if (old !== host.clientHeight) table.resize();
    if (table.scrollTop !== offset) table.scrollTop = offset;
    span.style.width =
      rail.clientWidth +
      Math.max(0, table.getAllColsWidth() - table.tableNoFrameWidth) +
      "px";
    if (rail.scrollLeft !== table.scrollLeft)
      rail.scrollLeft = table.scrollLeft;
    syncing = false;
  }
  function remember() {
    sessionStorage.setItem(key, main.scrollTop + "," + table.scrollLeft);
  }
  function scroll() {
    if (!ready || syncing) return;
    update();
    remember();
  }
  function wheel(event: WheelEvent) {
    if (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX))
      event.stopPropagation();
  }
  function horizontal() {
    if (ready && rail.scrollLeft !== table.scrollLeft)
      table.scrollLeft = rail.scrollLeft;
  }
  function measure() {
    const next = [
      table.getAllRowsHeight(),
      table.getAllColsWidth(),
      table.tableNoFrameWidth,
    ].join();
    if (previous === next) return;
    previous = next;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      update();
      if (!ready) {
        main.scrollTop = saved?.[0] || 0;
        if (!table.scrollLeft) table.scrollLeft = saved?.[1] || 0;
        ready = true;
        update();
      }
    });
  }
  table.on(TABLE_EVENT_TYPE.AFTER_RENDER, measure);
  let last = 0;
  table.on(TABLE_EVENT_TYPE.SCROLL, () => {
    const moved = last !== table.scrollTop;
    last = table.scrollTop;
    if (syncing || !ready) return;
    if (moved) main.scrollTop = start + table.scrollTop;
    rail.scrollLeft = table.scrollLeft;
    remember();
  });
  const observer = new ResizeObserver(scroll);
  for (const node of [main, header, tools, summary, area.parentElement!])
    observer.observe(node);
  main.addEventListener("scroll", scroll);
  host.addEventListener("wheel", wheel, { capture: true, passive: true });
  rail.addEventListener("scroll", horizontal);
  measure();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    main.removeEventListener("scroll", scroll);
    rail.removeEventListener("scroll", horizontal);
    host.removeEventListener("wheel", wheel, true);
    tools.style.removeProperty("top");
    area.style.removeProperty("height");
    sheet.style.removeProperty("top");
    sheet.style.removeProperty("height");
    add.style.removeProperty("top");
    add.style.removeProperty("visibility");
  };
}
