import { createContext, useContext, useEffect, useState } from "react";
import type { LinkPort, LinkRule } from "@luma/contracts";
export const LinkScope = createContext<{
  bus: EventTarget;
  ports: Map<string, LinkPort>;
} | null>(null);
type Selection = {
  indices: Set<number>;
  action: LinkRule["action"];
  scroll: boolean;
  local?: boolean;
};
export function revealLinked(node?: Element | null) {
  if (node?.getClientRects().length) {
    const rect = node.getBoundingClientRect();
    if (rect.top < 60 || rect.bottom > innerHeight - 12)
      node.scrollIntoView({ block: "center", inline: "nearest" });
  }
}
// Shared maps and grids mount in separate bundles. Private pages own a scoped bus.
export function useLink(input?: LinkPort | string) {
  const scope = useContext(LinkScope);
  const port = typeof input === "string" ? scope?.ports.get(input) : input;
  const bus = scope?.bus ?? document;
  const [selection, set] = useState<Selection>();
  useEffect(() => {
    set(undefined);
    if (!port) return;
    const key = "luma-selection-" + port.id;
    const receive = (e: Event) => set((e as CustomEvent<Selection>).detail);
    bus.addEventListener(key, receive);
    return () => bus.removeEventListener(key, receive);
  }, [port, bus]);
  function emit(index?: number | number[]) {
    const chosen = Array.isArray(index)
      ? index
      : index === undefined
        ? []
        : [index];
    if (!port) return false;
    let sent = false,
      scrolled = false;
    for (const edge of port.edges) {
      const tokens = new Set(chosen.map((i) => edge.keys[i]).filter(Boolean));
      const indices = new Set<number>();
      if (tokens.size)
        edge.targets.forEach((v, i) => {
          if (tokens.has(v)) indices.add(i);
        });
      const match =
        index !== undefined && (indices.size || edge.action === "navigate");
      const scroll: boolean =
        !!match && (edge.scroll || edge.action === "navigate") && !scrolled;
      scrolled ||= scroll;
      sent ||= !!match;
      bus.dispatchEvent(
        new CustomEvent("luma-selection-" + edge.to, {
          detail: match ? { indices, action: edge.action, scroll } : undefined,
        }),
      );
    }
    set(
      sent && index !== undefined
        ? {
            indices: new Set(chosen),
            action: "select",
            scroll: false,
            local: true,
          }
        : undefined,
    );
    return sent;
  }
  return {
    port,
    selection,
    emit,
    clear: () => {
      emit();
    },
  };
}
