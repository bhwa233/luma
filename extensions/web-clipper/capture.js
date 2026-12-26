// Standalone function injected only into the active tab after opening the popup.
// Its source contains no token, extension state or network code.
export function capturePage() {
  const max = 100000;
  function clean(text) {
    return String(text ?? "")
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  const candidates = [
    ...document.querySelectorAll("article, main, [role=main]"),
  ];
  const article =
    candidates.sort(
      (a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0),
    )[0] ?? document.body;
  const selector =
    "script,style,noscript,template,iframe,object,embed,nav,aside,footer,header,form,input,textarea,select,button,canvas,svg,[hidden],[inert],[aria-hidden=true],[contenteditable=true],dialog";
  const blocks = new Set([
    "P",
    "DIV",
    "SECTION",
    "BLOCKQUOTE",
    "LI",
    "UL",
    "OL",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "PRE",
    "TR",
    "TABLE",
    "ARTICLE",
    "MAIN",
    "BR",
  ]);
  const parts = [];
  let size = 0;
  function boundary() {
    if (parts.length && parts.at(-1) !== "\n") {
      parts.push("\n");
      size++;
    }
  }
  function visit(node) {
    if (size > max + 10000) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent ?? "";
      parts.push(t.slice(0, max + 10000 - size));
      size += t.length;
      return;
    }
    if (!(node instanceof Element) || node.matches(selector)) return;
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return;
    if (blocks.has(node.tagName)) boundary();
    for (const child of node.childNodes) visit(child);
    if (blocks.has(node.tagName)) boundary();
  }
  if (article) visit(article);
  const body = clean(parts.join(""));
  const selection = clean(window.getSelection()?.toString());
  return {
    title: clean(document.title).slice(0, 500) || location.hostname,
    url: location.href,
    site: location.hostname,
    capturedAt: new Date().toISOString(),
    selection: selection.slice(0, max),
    article: body.slice(0, max),
    truncated: {
      selection: selection.length > max,
      article: body.length > max || size > max + 10000,
    },
  };
}
