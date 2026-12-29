// Android often includes the URL in EXTRA_TEXT instead of a separate field.
// Treat the whole share as one editable task, not a set of capture commands.
export function sharedTask(hash: string) {
  const prefix = "#/capture?";
  if (!hash.startsWith(prefix)) return;
  const params = new URLSearchParams(hash.slice(prefix.length));
  const parts: string[] = [];
  for (const key of ["title", "text", "url"]) {
    const value = params.get(key)?.replace(/\s+/gu, " ").trim();
    if (
      !value ||
      parts.some((part) => part === value || part.split(" ").includes(value))
    )
      continue;
    if (key === "text" && parts[0] && value.startsWith(parts[0] + " "))
      parts[0] = value;
    else parts.push(value);
  }
  if (!parts.length) return;
  const words = parts.join(" ").split(" ");
  // Some apps append an instruction after the link. Keep that text editable.
  const links = words.filter(
    (word) => /^https?:\/\//i.test(word) && URL.canParse(word),
  );
  if (links.length !== 1) return words.join(" ");
  return [...words.filter((word) => word !== links[0]), links[0]].join(" ");
}

// Keep the task title and its link separately actionable without changing
// the stored task model or accepting arbitrary URI schemes.
export function taskLink(title: string) {
  const match = title.match(/(?:^|\s)(https?:\/\/\S+)$/iu);
  if (!match || !URL.canParse(match[1])) return;
  return {
    url: match[1],
    title: title.slice(0, match.index).trim() || new URL(match[1]).hostname,
  };
}
