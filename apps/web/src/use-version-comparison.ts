import { useMemo } from "react";
import {
  replay,
  timeline,
  type Entry,
  type Annotation,
  type Resource,
} from "@luma/contracts";
import { versionDiff } from "./version-diff";

export type CompareMode = "previous" | "current" | "custom";
export function useVersionComparison(
  item: Resource,
  log: Entry[],
  marks: Map<string, Annotation>,
  index: number,
  all: boolean,
  mode: CompareMode,
  base: number,
  restoring: boolean,
  highlight: boolean,
) {
  const groups = useMemo(() => {
    if (all) return log.map((_, end) => ({ start: end, end })).reverse();
    // Keep different people and local calendar days in separate timeline groups.
    const boundaries = new Map(marks);
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1],
        b = log[i];
      if (
        i - 1 === index ||
        (mode === "custom" && i - 1 === base) ||
        a.actorId !== b.actorId ||
        new Date(a.createdAt).toDateString() !==
          new Date(b.createdAt).toDateString()
      )
        boundaries.set(a.id, {
          id: a.id,
          name: "",
          message: "",
          starred: false,
        });
    }
    return timeline(log, boundaries);
  }, [log, marks, all, index, mode, base]);
  const start = groups.find((g) => g.end === index)?.start ?? index;
  // The baseline has no predecessor. Compare from current to show the initial snapshot.
  const forward = !restoring && mode === "current";
  const other =
    restoring || forward ? -1 : mode === "custom" ? base : start - 1;
  const snapshot = useMemo(
    () => (log[index] ? replay(log, index) : null),
    [index, log],
  );
  const reference = useMemo(
    () => (log[other] ? replay(log, other) : item),
    [item, log, other],
  );
  const before = forward ? snapshot : reference,
    after = forward ? reference : snapshot;
  const changes = useMemo(
    () => (before && after ? versionDiff(before, after, item) : null),
    [before, after, item],
  );
  const visible = useMemo(
    () =>
      highlight ? changes : snapshot && versionDiff(snapshot, snapshot, item),
    [changes, highlight, item, snapshot],
  );
  return {
    groups,
    snapshot,
    before,
    after,
    changes,
    visible,
    shown: highlight ? after : snapshot,
  };
}
