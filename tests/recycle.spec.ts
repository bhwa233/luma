import { test, expect } from "@playwright/test";
import {
  entry,
  removedItems,
  restoreRemoved,
  patchResources,
  purgeTargets,
  type Resource,
  type SheetResource,
} from "../packages/contracts/src/index";

test("字段、视图及工作流可分别恢复，保留新内容且停用自动化", () => {
  const before: SheetResource = {
    id: "sheet",
    kind: "table",
    title: "test",
    revision: 0,
    parent: null,
    fields: [
      { id: "name", title: "Name", type: "text" },
      { id: "extra", title: "Extra", type: "text" },
    ],
    rows: [{ id: "row", cells: { name: "old", extra: "retained" } }],
    views: ["one", "two"].map((id) => ({
      id,
      title: id,
      sort: false,
      filter: "",
    })),
    workflows: [
      {
        id: "flow",
        version: 1,
        enabled: true,
        live: {
          name: "Flow",
          trigger: "manual",
          actions: [{ kind: "note", value: "new" }],
        },
      },
    ],
  };
  const deleted: SheetResource = {
    ...before,
    revision: 1,
    fields: before.fields!.slice(0, 1),
    views: before.views!.slice(0, 1),
    workflows: [],
    rows: [{ id: "row", cells: { name: "old" } }],
  };
  const edited: SheetResource = {
    ...deleted,
    revision: 2,
    rows: [{ id: "row", cells: { name: "new" } }],
  };
  const start = entry(before),
    remove = entry(deleted, before, start),
    log = [start, remove, entry(edited, deleted, remove)];
  const removed = removedItems(edited, log);
  expect(removed.map((x) => x.id)).toEqual(["extra", "two", "flow"]);
  let result: Resource = edited;
  for (const target of removed) result = restoreRemoved(result, log, target);
  expect(result).toMatchObject({
    fields: before.fields,
    views: before.views,
    workflows: [{ id: "flow", enabled: false }],
    rows: [{ cells: { name: "new", extra: "retained" } }],
  });
  expect(removedItems(result, log)).toHaveLength(0);
});
test("原目录失效时单独恢复到根目录，清空必须涵盖所有子项", () => {
  const folder: Resource = {
    id: "folder",
    kind: "folder",
    revision: 1,
    title: "folder",
    deleted: true,
    parent: null,
  };
  const note: Resource = {
    id: "n",
    kind: "note",
    revision: 1,
    title: "note",
    deleted: true,
    parent: "folder",
    doc: { type: "doc", content: [] },
  };
  const all = [folder, note];
  expect(patchResources([note], { deleted: false }, all)[0].parent).toBeNull();
  expect(patchResources(all, { deleted: false }, all)[1].parent).toBe("folder");
  expect(() => patchResources([folder], { purge: true }, all)).toThrow();
  expect(
    patchResources(purgeTargets([folder], all), { purge: true }, all).every(
      (x) => x.purged,
    ),
  ).toBe(true);
});
