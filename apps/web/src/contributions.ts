import type { AnyExtension } from "@tiptap/react";
import type { Field } from "@luma/contracts";
// Only trusted, bundled modules are loaded by the Web host. The data-only
// manifest is also the boundary for a future isolated extension transport.
type HostActions = {
  history: () => void;
  rename: () => void;
  trash: () => void;
};
type Action = keyof HostActions;
type Grant =
  | "history:read"
  | "resource:write"
  | "editor:extend"
  | "table:format"
  | "theme:extend";
const permission: Record<Action, Grant> = {
  history: "history:read",
  rename: "resource:write",
  trash: "resource:write",
};
type Command = { id: string; slot: "page.more"; label: string; action: Action };
type Formatter = (value: string, titles: ReadonlyMap<string, string>) => string;
type Tokens = Partial<
  Record<"blue" | "ink" | "paper" | "line" | "selected" | "hover", string>
>;
type Addon = {
  id: string;
  permissions: Grant[];
  commands?: Command[];
  editor?: AnyExtension[];
  formatters?: Partial<Record<Field["type"], Formatter>>;
  themes?: { light: Tokens; dark: Tokens };
};
export class Contributions {
  private readonly active = new Map<string, Addon>();
  install(addon: Addon, granted: readonly Grant[]) {
    const needs = new Set(addon.commands?.map((c) => permission[c.action]));
    if (addon.editor) needs.add("editor:extend");
    if (addon.formatters) needs.add("table:format");
    if (addon.themes) needs.add("theme:extend");
    if (
      [...needs].some(
        (p) => !addon.permissions.includes(p) || !granted.includes(p),
      )
    )
      throw Error("Missing extension permission");
    const ids = addon.commands?.map((c) => c.id) ?? [];
    if (
      this.active.has(addon.id) ||
      new Set(ids).size !== ids.length ||
      this.commands.some((c) => ids.includes(c.id))
    )
      throw Error("Duplicate extension or command");
    this.active.set(addon.id, addon);
    return {
      dispose: () => {
        if (this.active.get(addon.id) === addon) this.active.delete(addon.id);
      },
    };
  }
  get editor() {
    return Array.from(this.active.values()).flatMap((a) => a.editor ?? []);
  }
  get commands() {
    return Array.from(this.active.values()).flatMap((a) => a.commands ?? []);
  }
  run(id: string, host: HostActions) {
    const command = this.commands.find((c) => c.id === id);
    if (!command) throw Error("Unknown command");
    host[command.action]();
  }
  formatter(type: Field["type"]) {
    return Array.from(this.active.values()).find((a) => a.formatters?.[type])
      ?.formatters?.[type];
  }
  theme(mode: "light" | "dark") {
    const result: Tokens = {};
    for (const a of this.active.values())
      Object.assign(result, a.themes?.[mode]);
    return result;
  }
}
export const contributions = new Contributions();
contributions.install(
  {
    id: "luma.workspace",
    permissions: [
      "history:read",
      "resource:write",
      "table:format",
      "theme:extend",
    ],
    commands: [
      {
        id: "page.history",
        action: "history",
        slot: "page.more",
        label: "版本历史",
      },
      {
        id: "page.rename",
        action: "rename",
        slot: "page.more",
        label: "重命名",
      },
      {
        id: "page.trash",
        action: "trash",
        slot: "page.more",
        label: "移到回收站",
      },
    ],
    formatters: {
      check: (value) => (value === "1" ? "☑" : "☐"),
      note: (value, titles) => titles.get(value) ?? "—",
    },
    themes: { light: { blue: "#0072f5" }, dark: { blue: "#5ca8ff" } },
  },
  ["history:read", "resource:write", "table:format", "theme:extend"],
);
