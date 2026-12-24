import { createContext } from "react";
import type { Resource } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
export const Workspace = createContext<{
  guest?: "read" | "edit" | "full";
  db: LocalRepository;
  items: Resource[];
  all: Resource[];
  ready: boolean;
  saveLinked: (
    source: import("@luma/contracts").SheetResource,
    target: import("@luma/contracts").SheetResource,
  ) => Promise<boolean | void> | undefined;
  convertMap: (noteId: string, mapId: string) => void;
  transfer: (
    id: string,
    input: import("@luma/contracts").Transfer,
    token: string,
  ) => void;
  merge: (
    id: string,
    selection: import("@luma/contracts").MergeSelection,
    token: string,
  ) => void;
  save: (
    item: Resource,
    c: import("@luma/contracts").Change,
  ) => Promise<boolean | void> | undefined;
  open: (r: Resource) => void;
}>(null!);
