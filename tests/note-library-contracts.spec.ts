import { test, expect } from "@playwright/test";
import {
  HOME_BOARD_ID,
  mapResource,
  emptyNoteMap,
  copyDraftNote,
  homeBoard,
  noteLibrary,
  noteLibrarySchema,
  withNoteLibrary,
  withNoteProperties,
  withNoteMetadata,
  applyNoteDefaults,
  noteMeta,
  mergeNoteTag,
  matchesNoteTag,
  tagPath,
  noteTagIds,
  searchParts,
  matchingParts,
  notePropertyCells,
  projectNoteLibrary,
  libraryPropertyFields,
  removeNoteProperty,
  copyNote,
  resourceSchema,
  validHome,
  type Resource,
  type NoteLibrary,
} from "../packages/contracts/src/index";

const config: NoteLibrary = {
  fields: [
    {
      id: "np-status",
      title: "状态",
      type: "choice",
      options: ["待读", "完成"],
    },
    { id: "np-tags", title: "标签", type: "multi", options: ["产品", "研究"] },
    { id: "np-rating", title: "评分", type: "number" },
    { id: "np-date", title: "日期", type: "date" },
    { id: "np-archived", title: "已归档", type: "check" },
    { id: "np-comment", title: "备注", type: "text" },
  ],
  views: [
    {
      id: "nv-todo",
      title: "待读",
      filter: "",
      sort: false,
      kind: "note",
      query: "",
      conditions: [{ field: "np-status", op: "is", value: "待读" }],
      sorts: [{ field: "np-rating", desc: true }],
    },
  ],
};
const note: Resource = {
  kind: "note",
  id: "note-1",
  parent: null,
  title: "A",
  revision: 1,
  doc: {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Original" }] },
    ],
  },
};
test("笔记属性类型校验、版本资源兼容和复制隔离", () => {
  const home = homeBoard([]);
  expect(home.id).toBe(HOME_BOARD_ID);
  const saved = withNoteLibrary(home, config);
  expect(resourceSchema.safeParse(saved).success).toBeTruthy();
  expect(noteLibrary([saved, note])).toEqual(config);
  const edited = withNoteProperties(note, config, {
    "np-status": "待读",
    "np-tags": "产品,研究,产品",
    "np-rating": "4.50",
    "np-date": "2024-02-29",
    "np-archived": false,
    "np-comment": "  note  ",
  });
  expect(edited.doc).toEqual(note.doc);
  expect(edited.noteMetadata.properties).toEqual({
    "np-status": "待读",
    "np-tags": ["产品", "研究"],
    "np-rating": 4.5,
    "np-date": "2024-02-29",
    "np-archived": false,
    "np-comment": "  note  ",
  });
  expect(resourceSchema.safeParse(edited).success).toBeTruthy();
  expect(resourceSchema.safeParse(note).success).toBeTruthy();
  expect(copyNote(edited, "Copy").noteMetadata?.properties).toEqual(
    edited.noteMetadata.properties,
  );
  const archived = copyNote(saved, "Conflict copy");
  expect(archived.noteLibraryConfig).toEqual(config);
  expect(validHome(archived)).toBeTruthy();
  expect(noteLibrary([archived, note]).fields).toHaveLength(0);
  const invalidPatches: Record<string, string>[] = [
    { "np-date": "2025-02-29" },
    { "np-rating": "Infinity" },
    { "np-status": "unknown" },
    { "np-tags": "研究，unknown" },
    { "np-archived": "yes" },
    { "np-unknown": "x" },
  ];
  for (const patch of invalidPatches)
    expect(() => withNoteProperties(edited, config, patch)).toThrow();
  expect(() =>
    withNoteProperties(
      { ...edited, pageStyle: { ...edited.pageStyle, locked: true } },
      config,
      { "np-rating": "5" },
    ),
  ).toThrow();
  expect(
    withNoteProperties(edited, config, { "np-rating": "" }).noteMetadata
      .properties?.["np-rating"],
  ).toBeUndefined();
  expect(
    noteLibrarySchema.safeParse({
      ...config,
      fields: [...config.fields, config.fields[0]],
    }).success,
  ).toBeFalsy();
  expect(() =>
    withNoteLibrary(saved, {
      ...config,
      fields: config.fields.map((f, i) =>
        i === 0 ? { ...f, type: "text", options: undefined } : f,
      ),
    }),
  ).toThrow();
});
test("保存视图查询与删除属性不复制或破坏笔记", () => {
  const a = withNoteProperties(note, config, {
    "np-status": "待读",
    "np-rating": "4.5",
  });
  const b = withNoteProperties({ ...note, id: "note-2" }, config, {
    "np-status": "待读",
    "np-rating": "9",
  });
  const c = withNoteProperties({ ...note, id: "note-3" }, config, {
    "np-status": "完成",
    "np-rating": "10",
  });
  const rows = [a, b, c].map((r) => ({
    id: r.id,
    cells: notePropertyCells(r, config),
  }));
  expect(
    projectNoteLibrary(
      rows,
      libraryPropertyFields(config),
      config.views[0],
      "",
      "zh-CN",
    ).map((r) => r.id),
  ).toEqual(["note-2", "note-1"]);
  const next = removeNoteProperty(config, "np-status");
  expect(next.views[0].conditions).toEqual([]);
  expect(noteLibrarySchema.safeParse(next).success).toBeTruthy();
  expect(a.noteMetadata.properties?.["np-status"]).toBe("待读");
  expect(notePropertyCells(a, next)["np-status"]).toBeUndefined();
});

test("笔记目录属性不能写入全局或文件夹私人白板", () => {
  for (const parent of [null, "folder-1"]) {
    const scene = mapResource(parent, emptyNoteMap());
    expect(validHome(scene)).toBeTruthy();
    expect(resourceSchema.safeParse(scene).success).toBeTruthy();
    expect(() =>
      withNoteProperties(scene, config, { "np-rating": "3" }),
    ).toThrow();
    expect(() => withNoteLibrary(scene, config)).toThrow();
    expect(notePropertyCells(scene, config)).toEqual({});
    const recovered = copyDraftNote(scene, "恢复白板");
    expect(recovered.pageStyle?.noteMap).toBeUndefined();
    expect(JSON.stringify(recovered.doc)).toContain("noteMap");
  }
});

test("层级标签改名合并保持笔记 ID，别名可检索，原生类型与引用校验", () => {
  const cfg: NoteLibrary = {
    ...config,
    fields: [
      ...config.fields,
      { id: "np-list", title: "List", type: "list" },
      { id: "np-ref", title: "Ref", type: "reference" },
    ],
    tags: [
      { id: "nt-reading", name: "阅读" },
      { id: "nt-product", name: "产品", parentId: "nt-reading" },
      { id: "nt-design", name: "设计" },
    ],
  };
  const target = { ...note, id: "target", title: "Research" };
  const edited = withNoteMetadata(
    note,
    cfg,
    {
      tagIds: ["nt-product", "nt-design"],
      aliases: ["Designing Design", "别名"],
      properties: {
        "np-rating": 4.8,
        "np-archived": false,
        "np-list": ["a", "b"],
        "np-ref": "target",
      },
    },
    [note, target],
  );
  expect(edited.id).toBe(note.id);
  expect(edited.doc).toEqual(note.doc);
  expect(edited.pageStyle?.noteProperties).toBeUndefined();
  expect(edited.noteMetadata.properties).toMatchObject({
    "np-rating": 4.8,
    "np-archived": false,
    "np-list": ["a", "b"],
    "np-ref": "target",
  });
  expect(matchesNoteTag(edited, cfg, "nt-reading")).toBeTruthy();
  expect(tagPath(cfg.tags!, "nt-product")).toBe("阅读/产品");
  const renamed = {
    ...cfg,
    tags: cfg.tags!.map((t) =>
      t.id === "nt-product" ? { ...t, name: "产品设计" } : t,
    ),
  };
  const merged = mergeNoteTag(renamed, "nt-design", "nt-product");
  expect(noteTagIds(edited, merged)).toEqual(["nt-product"]);
  expect(matchesNoteTag(edited, merged, "nt-design")).toBeTruthy();
  expect(edited.noteMetadata.tagIds).toEqual(["nt-product", "nt-design"]);
  const home = withNoteLibrary(homeBoard([]), merged);
  expect(
    matchingParts(
      searchParts([home, edited, target]).get(note.id)!,
      "Designing Design",
      "title",
    ).length,
  ).toBeGreaterThan(0);
  expect(() =>
    withNoteMetadata(note, cfg, { tagIds: ["nt-invalid"] }),
  ).toThrow();
  expect(() =>
    withNoteMetadata(note, cfg, { properties: { "np-ref": "missing" } }, [
      note,
      target,
    ]),
  ).toThrow();
  expect(() =>
    withNoteMetadata(note, cfg, { aliases: ["ABC", "ＡＢＣ"] }),
  ).toThrow();
  expect(() => mergeNoteTag(cfg, "nt-reading", "nt-product")).toThrow();
  expect(
    noteLibrarySchema.safeParse({
      ...cfg,
      tags: [
        ...cfg.tags!,
        { id: "nt-dupe", name: "产品", parentId: "nt-reading" },
      ],
    }).success,
  ).toBeFalsy();
});
test("旧 PageStyle 只读兼容并在后续属性编辑时迁至领域元数据", () => {
  const legacy = {
    ...note,
    pageStyle: { noteProperties: { "np-rating": "4.5", "np-comment": "旧值" } },
  };
  expect(noteMeta(legacy).properties?.["np-rating"]).toBe("4.5");
  const changed = withNoteProperties(legacy, config, { "np-rating": 5 });
  expect(changed.noteMetadata.properties).toEqual({
    "np-rating": 5,
    "np-comment": "旧值",
  });
  expect(changed.pageStyle?.noteProperties).toBeUndefined();
});
test("默认值只初始化新笔记，清空后不自动回填", () => {
  const cfg: NoteLibrary = {
    ...config,
    fields: [
      ...config.fields.map((f) =>
        f.id === "np-rating" ? { ...f, defaultValue: 4.8 } : f,
      ),
      {
        id: "np-list",
        title: "list",
        type: "list",
        defaultValue: ["a,b", "c"],
      },
    ],
  };
  expect(noteLibrarySchema.safeParse(cfg).success).toBeTruthy();
  const n = applyNoteDefaults({ ...note, revision: 0 }, cfg);
  expect(noteMeta(n).properties).toMatchObject({
    "np-rating": 4.8,
    "np-list": ["a,b", "c"],
  });
  expect(noteMeta(note).properties).toBeUndefined();
  const cleared = withNoteProperties(n, cfg, { "np-rating": null });
  expect(
    noteMeta(applyNoteDefaults(cleared, cfg)).properties?.["np-rating"],
  ).toBeUndefined();
  expect(
    noteLibrarySchema.safeParse({
      ...cfg,
      fields: cfg.fields.map((f) =>
        f.id === "np-rating" ? { ...f, defaultValue: "bad" } : f,
      ),
    }).success,
  ).toBeFalsy();
});
