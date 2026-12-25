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
    "np-archived": "false",
    "np-comment": "  note  ",
  });
  expect(edited.doc).toEqual(note.doc);
  expect(edited.pageStyle.noteProperties).toEqual({
    "np-status": "待读",
    "np-tags": "产品，研究",
    "np-rating": "4.5",
    "np-date": "2024-02-29",
    "np-archived": "false",
    "np-comment": "  note  ",
  });
  expect(resourceSchema.safeParse(edited).success).toBeTruthy();
  expect(resourceSchema.safeParse(note).success).toBeTruthy();
  expect(copyNote(edited, "Copy").pageStyle?.noteProperties).toEqual(
    edited.pageStyle.noteProperties,
  );
  const archived = copyNote(saved, "Conflict copy");
  expect(archived.pageStyle?.noteLibrary).toEqual(config);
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
    withNoteProperties(edited, config, { "np-rating": "" }).pageStyle
      .noteProperties["np-rating"],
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
  expect(a.pageStyle.noteProperties["np-status"]).toBe("待读");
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
