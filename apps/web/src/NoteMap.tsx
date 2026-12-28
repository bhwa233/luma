import { NoteRelationshipGraph } from "./NoteRelationshipGraph";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Excalidraw,
  CaptureUpdateAction,
  convertToExcalidrawElements,
  restoreElements,
} from "@excalidraw/excalidraw";
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import "@excalidraw/excalidraw/index.css";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  initialLayout,
  mapAnnotation,
  noteMapLayout,
  noteMapSchema,
  plainText,
  type NoteMapLayout as Layout,
  type Resource,
  type MapNode,
} from "@luma/contracts";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderInput,
  Link2,
  LocateFixed,
  Scan,
  Table2,
  Workflow,
} from "lucide-react";
import { Combobox } from "@base-ui/react/combobox";
import { ComboboxContent } from "./ui/combobox";
import { Button } from "./ui/button";
import { locale, tr } from "./i18n";
import { prefix } from "./spaces";
import { download } from "./download";
import "./note-map.css";

const cardId = (id: string) => `luma-card:${id}`;
const edgeId = (id: string) => `luma-edge:${id}`;
const mapLink = (id: string) =>
  `https://luma.invalid/notes/${encodeURIComponent(id)}`;
const serialize = (x: Layout) => JSON.stringify(x);
// Excalidraw normalizes imported elements and emits onChange while mounting.
// Such view initialization is not an edit and must never write back to Luma.
const sceneStamp = (elements: readonly ExcalidrawElement[]) =>
  JSON.stringify(
    elements.map((e) => [
      e.id,
      e.type,
      e.version,
      e.versionNonce,
      e.isDeleted,
      e.x,
      e.y,
      e.width,
      e.height,
      e.angle,
    ]),
  );
// A tab-scoped safety draft keeps the debounce window recoverable on reload.
// It is never applied over a changed resource revision/scene.

type Draft = { base: string; state: Layout };
function readDraft(draftKey: string): Draft | undefined {
  try {
    const raw = JSON.parse(sessionStorage.getItem(draftKey) || "null");
    if (!raw || typeof raw.base !== "string" || raw.base.length > 450000)
      return;
    const state = noteMapSchema.safeParse(raw.state);
    if (state.success) return { base: raw.base, state: state.data };
  } catch {}
}
function keepDraft(draftKey: string, base: string, state: Layout) {
  try {
    sessionStorage.setItem(draftKey, JSON.stringify({ base, state }));
    return true;
  } catch {
    return false;
  }
}
function clearDraft(draftKey: string) {
  try {
    sessionStorage.removeItem(draftKey);
  } catch {}
}

const typeName = (r: Resource) =>
  tr(
    r.kind === "folder"
      ? "文件夹"
      : r.kind === "table"
        ? "多维表格"
        : r.kind === "shortcut"
          ? "快捷方式"
          : "笔记",
  );
function scene(nodes: MapNode[], state: Layout) {
  const skeleton: ExcalidrawElementSkeleton[] = nodes.map((n) => ({
    type: "rectangle",
    id: cardId(n.resource.id),
    x: n.x,
    y: n.y,
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    strokeColor: "#b9b9b9",
    backgroundColor: "transparent",
    roughness: 0,
    strokeWidth: 1,
  }));
  const byId = new Map(nodes.map((n) => [n.resource.id, n]));
  for (const n of nodes) {
    const parent = n.parent ? byId.get(n.parent) : undefined;
    if (!parent) continue;
    const right = n.x >= parent.x;
    const x = parent.x + (right ? CARD_WIDTH : 0),
      y = parent.y + CARD_HEIGHT / 2;
    const ex = n.x + (right ? 0 : CARD_WIDTH),
      ey = n.y + CARD_HEIGHT / 2;
    skeleton.push({
      type: "arrow",
      id: edgeId(n.resource.id),
      x,
      y,
      width: Math.abs(ex - x),
      height: Math.abs(ey - y),
      points: [
        [0, 0],
        [ex - x, ey - y],
      ],
      start: { id: cardId(parent.resource.id) },
      end: { id: cardId(n.resource.id) },
      strokeColor: "#9ca3af",
      roughness: 0,
      strokeWidth: 1,
      endArrowhead: null,
      locked: true,
    });
  }
  const source = new Map(nodes.map((n) => [cardId(n.resource.id), n.resource]));
  const cards = convertToExcalidrawElements(skeleton, {
    regenerateIds: false,
  }).map((e) => {
    const r = source.get(e.id);
    return r
      ? ({
          ...e,
          type: "embeddable" as const,
          link: mapLink(r.id),
          customData: { resourceId: r.id },
        } as ExcalidrawElement)
      : e;
  });
  return restoreElements(
    [
      ...cards,
      ...state.annotations.map((a) => ({
        ...a,
        // API/MCP shape payloads may omit optional native drawing defaults.
        ...(a.type === "text"
          ? {
              fontSize: a.fontSize || 20,
              fontFamily: a.fontFamily || 5,
              lineHeight: a.lineHeight || 1.25,
              originalText: a.originalText ?? a.text ?? "",
            }
          : {}),
        ...(a.type === "freedraw"
          ? {
              points:
                a.points && a.points.length >= 2
                  ? a.points
                  : [
                      [0, 0],
                      [a.width, a.height],
                    ],
              pressures: a.pressures ?? [],
              simulatePressure: a.simulatePressure ?? true,
            }
          : {}),
        isDeleted: false,
        link: null,
        frameId: null,
      })),
    ] as Parameters<typeof restoreElements>[0],
    null,
    { repairBindings: true },
  );
}

function DirectoryMap({
  owner,
  resources,
  initial,
  dark,
  open,
  move,
  persist,
}: {
  owner: string | null;
  resources: Resource[];
  initial?: Layout;
  dark: boolean;
  open: (r: Resource) => void;
  move: (r: Resource) => void;
  persist: (state: Layout, expected: string) => Promise<boolean>;
}) {
  const draftKey = prefix + "note-map-draft-v1" + (owner ? ":" + owner : "");
  const overflowKey = draftKey + ":overflow";
  const [overflow, setOverflow] = useState(() =>
    sessionStorage.getItem(overflowKey),
  );
  const paused = useRef(overflow);
  paused.current = overflow;
  function pause(raw: string) {
    paused.current = raw;
    setOverflow(raw);
    try {
      sessionStorage.setItem(overflowKey, raw);
    } catch {
      download("note-map-overflow.json", raw);
    }
  }
  const initialState = useMemo(
    () => noteMapSchema.safeParse(initial),
    [initial],
  );
  const [boot] = useState(() => {
    const state = initialState.success
      ? initialState.data
      : initialLayout(resources, owner);
    const base = initialState.success ? serialize(state) : "",
      draft = readDraft(draftKey);
    if (draft && serialize(draft.state) === base) clearDraft(draftKey);
    const recovery =
      draft && serialize(draft.state) !== base ? draft : undefined;
    return {
      recovering: recovery?.base === base,
      state: recovery?.base === base ? recovery.state : state,
      base,
      pristine: initialState.success ? "" : serialize(state),
      conflict: recovery && recovery.base !== base ? recovery : undefined,
    };
  });
  const map = useRef<Layout>(boot.state);
  const saved = useRef(boot.base);
  // No scene resource exists before the first real edit. Native text editing
  // can emit an empty draft before the user types, even while the canvas is
  // otherwise identical to its projected starting layout. Keep the empty
  // expected revision for the first write but do not persist that no-op.
  const pristine = useRef(boot.pristine);
  const [draftConflict, setDraftConflict] = useState<Draft | undefined>(
    boot.conflict,
  );
  const conflictRef = useRef(draftConflict);
  conflictRef.current = draftConflict;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const lastDraft = useRef("");
  const [collapsed, setCollapsed] = useState(map.current.collapsed);
  const [selected, select] = useState<string>();
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  const fitOnce = useRef(false);
  const [error, setError] = useState("");
  const apiRef = useRef<ExcalidrawImperativeAPI>();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const writing = useRef(false);
  const [completed, finishWrite] = useState(0);
  const dirty = useRef(boot.recovering);
  const live = useRef(true);
  const updating = useRef(false);
  const interaction = useRef(false);
  const lastScene = useRef("");
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const resourceRef = useRef(resources);
  resourceRef.current = resources;
  const byId = useMemo(
    () => new Map(resources.map((r) => [r.id, r])),
    [resources],
  );
  const nodeKey = JSON.stringify(
    resources.map((r) => [r.id, r.parent, r.order, r.kind]),
  );
  const [layoutEpoch, refreshLayout] = useState(0);
  const nodes = useMemo(
    () => noteMapLayout(resourceRef.current, { ...map.current, collapsed }),
    [nodeKey, collapsed, layoutEpoch],
  );
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const links = useMemo(
    () => new Set(nodes.map((n) => mapLink(n.resource.id))),
    [nodes],
  );
  const visibleIds = useMemo(
    () => new Set(nodes.map((n) => n.resource.id)),
    [nodes],
  );
  const childCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of resources)
      if (r.parent) counts.set(r.parent, (counts.get(r.parent) ?? 0) + 1);
    return counts;
  }, [resources]);
  const descriptions = useMemo(
    () =>
      new Map(
        resources
          .filter((r) => visibleIds.has(r.id))
          .map((r) => [
            r.id,
            r.kind === "note"
              ? plainText(r.doc).replace(/\s+/g, " ").slice(0, 100)
              : r.kind === "table"
                ? `${r.rows.length} ${tr("条记录")}`
                : "",
          ]),
      ),
    [resources, visibleIds],
  );
  const start = useRef<ReturnType<typeof scene>>();
  if (!start.current) start.current = scene(nodes, map.current);

  const flush = useCallback(async () => {
    if (writing.current || !dirty.current || conflictRef.current) return;
    const state = map.current,
      signature = serialize(state);
    if (
      signature === saved.current ||
      (!saved.current && signature === pristine.current)
    ) {
      dirty.current = false;
      clearDraft(draftKey);
      lastDraft.current = "";
      return;
    }
    writing.current = true;
    try {
      const ok = await persistRef.current(state, saved.current);
      if (ok) {
        saved.current = signature;
        dirty.current = serialize(map.current) !== signature;
        if (dirty.current) {
          keepDraft(draftKey, signature, map.current);
          lastDraft.current = serialize(map.current);
        } else {
          clearDraft(draftKey);
          lastDraft.current = "";
        }
        if (live.current) setError("");
      } else if (live.current) setError(tr("笔记地图未保存，请重试"));
    } catch {
      if (live.current) setError(tr("笔记地图未保存，请重试"));
    } finally {
      writing.current = false;
      if (live.current) finishWrite((v) => v + 1);
    }
    if (dirty.current && serialize(map.current) !== signature) void flush();
  }, []);
  const schedule = useCallback(() => {
    if (conflictRef.current) return;
    const signature = serialize(map.current);
    if (!noteMapSchema.safeParse(map.current).success) {
      pause(signature);
      return;
    }
    dirty.current =
      signature !== saved.current &&
      (writing.current || !!saved.current || signature !== pristine.current);
    if (!dirty.current) {
      clearTimeout(timer.current);
      if (!writing.current) {
        clearDraft(draftKey);
        lastDraft.current = "";
      }
      return;
    }
    // AppState-only events must not postpone an actual pending write.
    if (signature === lastDraft.current && timer.current) return;
    clearTimeout(timer.current);
    lastDraft.current = signature;
    if (!keepDraft(draftKey, saved.current, map.current)) {
      void flush();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void flush();
    }, 500);
  }, [flush]);

  const rebuild = useCallback((nextNodes = nodesRef.current) => {
    const instance = apiRef.current;
    if (!instance) return;
    interaction.current = false;
    updating.current = true;
    const elements = scene(nextNodes, map.current);
    lastScene.current = sceneStamp(elements);
    instance.updateScene({
      elements,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    updating.current = false;
  }, []);
  const capture = useCallback(
    (elements: readonly ExcalidrawElement[]) => {
      if (
        !apiRef.current ||
        updating.current ||
        conflictRef.current ||
        paused.current
      )
        return;
      const stamp = sceneStamp(elements);
      if (!interaction.current) {
        lastScene.current = stamp;
        return;
      }
      if (lastScene.current === stamp) return;
      lastScene.current = stamp;
      const visible = new Map(nodesRef.current.map((n) => [n.resource.id, n]));
      const allowed = new Set(visible.keys());
      const positions = new Map(map.current.positions.map((p) => [p.id, p]));
      const annotations: Layout["annotations"] = [];
      const previousAnnotations = new Map(
        map.current.annotations.map((a) => [a.id, a]),
      );
      const deletedAnnotations = new Set<string>();
      const observedAnnotations = new Set<string>();
      let invalid = false;
      let missing = false;
      const present = new Set<string>();
      const expectedEdges = new Set(
        nodesRef.current
          .filter((n) => n.parent)
          .map((n) => edgeId(n.resource.id)),
      );
      const presentEdges = new Set<string>();
      for (const e of elements) {
        if (e.isDeleted) {
          deletedAnnotations.add(e.id);
          continue;
        }
        if (e.id.startsWith("luma-card:")) {
          const id = e.id.slice("luma-card:".length);
          if (!allowed.has(id)) {
            missing = true;
            continue;
          }
          present.add(id);
          const initialNode = visible.get(id);
          if (
            initialNode &&
            (e.x !== initialNode.x ||
              e.y !== initialNode.y ||
              positions.has(id))
          )
            positions.set(id, { id, x: e.x, y: e.y });
        } else if (e.id.startsWith("luma-edge:")) {
          if (expectedEdges.has(e.id)) presentEdges.add(e.id);
          else missing = true;
        } else {
          observedAnnotations.add(e.id);
          const parsed = mapAnnotation(e);
          if (parsed.success) annotations.push(parsed.data);
          else if (e.type === "text" && !e.text) continue;
          else if (
            [
              "text",
              "rectangle",
              "ellipse",
              "diamond",
              "line",
              "arrow",
              "freedraw",
            ].includes(e.type)
          )
            invalid = true;
          else if (previousAnnotations.has(e.id)) {
            annotations.push(previousAnnotations.get(e.id)!);
            missing = true;
          } else if (
            e.type === "iframe" ||
            e.type === "embeddable" ||
            e.type === "image"
          )
            missing = true;
        }
      }
      // Only an explicit native deletion may remove an existing annotation.
      // A partial/invalid render is not consent to discard its stored data.
      for (const [id, prior] of previousAnnotations)
        if (!observedAnnotations.has(id) && !deletedAnnotations.has(id)) {
          annotations.push(prior);
          missing = true;
        }
      const next = noteMapSchema.safeParse({
        ...map.current,
        positions: [...positions.values()],
        annotations,
      });
      if (invalid || !next.success) {
        pause(
          JSON.stringify({
            version: 1,
            collapsed: map.current.collapsed,
            positions: [...positions.values()],
            annotations: elements.filter(
              (e) =>
                !e.isDeleted &&
                !e.id.startsWith("luma-") &&
                [
                  "text",
                  "rectangle",
                  "ellipse",
                  "diamond",
                  "line",
                  "arrow",
                  "freedraw",
                ].includes(e.type),
            ),
          }),
        );
        return;
      }
      map.current = next.data;
      schedule();
      if (
        missing ||
        present.size !== allowed.size ||
        presentEdges.size !== expectedEdges.size
      ) {
        // Managed cards cannot delete notes or be duplicated; restore projection while retaining free annotations.
        requestAnimationFrame(() => {
          if (live.current)
            rebuild(noteMapLayout(resourceRef.current, map.current));
        });
      }
    },
    [rebuild, schedule],
  );
  useEffect(() => {
    live.current = true;
    if (dirty.current) schedule();
    const leave = (event: BeforeUnloadEvent) => {
      if (dirty.current && !conflictRef.current) {
        keepDraft(draftKey, saved.current, map.current);
        event.preventDefault();
      }
    };
    const guardUpdate = (event: Event) => {
      if (dirty.current || writing.current || conflictRef.current)
        event.preventDefault();
    };
    window.addEventListener("luma-before-update", guardUpdate);
    window.addEventListener("beforeunload", leave);
    return () => {
      live.current = false;
      window.removeEventListener("luma-before-update", guardUpdate);
      window.removeEventListener("beforeunload", leave);
      clearTimeout(timer.current);
      void flush();
    };
  }, [flush, schedule]);
  useEffect(() => {
    if (api) {
      rebuild(nodes);
      if (!fitOnce.current) {
        fitOnce.current = true;
        const savedView = sessionStorage.getItem(
          draftKey + ":viewport:" + innerWidth,
        );
        if (savedView) {
          try {
            const { scrollX, scrollY, zoom } = JSON.parse(savedView);
            if (
              [scrollX, scrollY, zoom].every(Number.isFinite) &&
              zoom >= 0.1 &&
              zoom <= 30
            ) {
              api.updateScene({
                appState: { scrollX, scrollY, zoom: { value: zoom } },
              });
              return;
            }
          } catch {}
        }
        requestAnimationFrame(() =>
          api.scrollToContent(undefined, {
            fitToViewport: true,
            viewportZoomFactor: 0.8,
            animate: false,
          }),
        );
      }
    }
  }, [api, nodes, rebuild]);
  useEffect(() => {
    if (!initialState.success || writing.current || conflictRef.current) return;
    const sig = serialize(initialState.data);
    if (sig === saved.current) return;
    if (dirty.current && sig === serialize(map.current)) {
      saved.current = sig;
      dirty.current = false;
      clearDraft(draftKey);
      lastDraft.current = "";
      return;
    }
    if (dirty.current && sig !== serialize(map.current)) {
      const conflict = { base: saved.current, state: map.current };
      keepDraft(draftKey, conflict.base, conflict.state);
      conflictRef.current = conflict;
      setDraftConflict(conflict);
      dirty.current = false;
      clearTimeout(timer.current);
    }
    if (!dirty.current || conflictRef.current) {
      interaction.current = false;
      map.current = initialState.data;
      saved.current = sig;
      setCollapsed([...map.current.collapsed]);
    }
  }, [initialState, completed]);
  const change = (elements: readonly ExcalidrawElement[], state: AppState) => {
    const ids = Object.keys(state.selectedElementIds);
    const id = ids.find((id) => id.startsWith("luma-card:"));
    select(id?.slice("luma-card:".length));
    capture(elements);
  };
  const focus = (r: Resource) => {
    const ancestors = new Set<string>();
    let x: Resource | undefined = r;
    while (x?.parent && !ancestors.has(x.parent)) {
      ancestors.add(x.parent);
      x = byId.get(x.parent);
    }
    if (
      !conflictRef.current &&
      !paused.current &&
      map.current.collapsed.some((id) => ancestors.has(id))
    ) {
      map.current = {
        ...map.current,
        collapsed: map.current.collapsed.filter((id) => !ancestors.has(id)),
      };
      setCollapsed([...map.current.collapsed]);
      schedule();
    }
    const nextNodes = noteMapLayout(resourceRef.current, map.current);
    rebuild(nextNodes);
    requestAnimationFrame(() => {
      const e = apiRef.current
        ?.getSceneElements()
        .find((e) => e.id === cardId(r.id));
      if (e) {
        apiRef.current?.scrollToContent(e, {
          fitToViewport: innerWidth <= 760,
          viewportZoomFactor: 0.75,
          maxZoom: 1.2,
          animate: true,
        });
        apiRef.current?.updateScene({
          appState: { selectedElementIds: { [e.id]: true } },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
    });
  };
  const toggle = (id: string) => {
    if (conflictRef.current || paused.current) return;
    map.current = {
      ...map.current,
      collapsed: map.current.collapsed.includes(id)
        ? map.current.collapsed.filter((x) => x !== id)
        : [...map.current.collapsed, id],
    };
    setCollapsed([...map.current.collapsed]);
    schedule();
  };
  const reset = () => {
    if (conflictRef.current || paused.current) return;
    map.current = { ...map.current, positions: [] };
    refreshLayout((v) => v + 1);
    rebuild(noteMapLayout(resources, map.current));
    schedule();
    api?.scrollToContent(undefined, {
      fitToViewport: true,
      viewportZoomFactor: 0.8,
      animate: true,
    });
  };
  const chosen = selected ? byId.get(selected) : undefined;
  return (
    <div className="note-map-directory" aria-label={tr("目录地图")}>
      <div className="note-map-toolbar">
        <Combobox.Root
          items={resources}
          itemToStringLabel={(r: Resource) => r.title || tr("未命名")}
          value={null}
          onValueChange={(r: Resource | null) => {
            if (r) focus(r);
          }}
        >
          <div className="note-map-locate">
            <LocateFixed size={16} />
            <Combobox.Input
              placeholder={tr("定位节点…")}
              aria-label={tr("定位节点…")}
            />
          </div>
          <ComboboxContent>
            <Combobox.Empty className="p-2 text-sm">
              {tr("无结果")}
            </Combobox.Empty>
            <Combobox.List className="max-h-72 overflow-auto p-1">
              {(r: Resource) => (
                <Combobox.Item
                  key={r.id}
                  value={r}
                  className="p-2 text-sm cursor-pointer rounded data-highlighted:bg-muted"
                >
                  {r.title || tr("未命名")}
                </Combobox.Item>
              )}
            </Combobox.List>
          </ComboboxContent>
        </Combobox.Root>
        <Button
          variant="ghost"
          size="sm"
          onClick={reset}
          aria-label={tr("重排布局")}
        >
          <Workflow />
          <span>{tr("重排布局")}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            api?.scrollToContent(undefined, {
              fitToViewport: true,
              viewportZoomFactor: 0.8,
              animate: true,
            })
          }
          aria-label={tr("适应屏幕")}
        >
          <Scan />
          <span>{tr("适应屏幕")}</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!chosen}
          onClick={() => chosen && move(chosen)}
          aria-label={tr("移动资源")}
        >
          <FolderInput />
          <span>{tr("移动资源")}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!chosen}
          onClick={() => chosen && open(chosen)}
          aria-label={tr("打开")}
        >
          <FileText />
          <span>{tr("打开")}</span>
        </Button>
        {chosen && !!childCounts.get(chosen.id) && (
          <Button variant="ghost" size="sm" onClick={() => toggle(chosen.id)}>
            {collapsed.includes(chosen.id) ? <ChevronRight /> : <ChevronDown />}
            <span>
              {tr(collapsed.includes(chosen.id) ? "展开分支" : "折叠分支")}
            </span>
          </Button>
        )}
        {overflow && (
          <div role="alert" className="note-map-conflict">
            {tr("笔记地图超过保存容量")}
            <Button
              size="xs"
              variant="outline"
              onClick={() => download("note-map-overflow.json", overflow)}
            >
              {tr("导出草稿")}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (!confirm(tr("丢弃超限内容并恢复到最近有效画布？"))) return;
                sessionStorage.removeItem(overflowKey);
                setOverflow(null);
                interaction.current = false;
                rebuild(noteMapLayout(resources, map.current));
              }}
            >
              {tr("回退超限内容")}
            </Button>
          </div>
        )}
        {draftConflict && (
          <div role="alert" className="note-map-conflict">
            <span>{tr("笔记地图有冲突草稿，请先导出或丢弃")}</span>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                download("note-map-draft.json", serialize(draftConflict.state))
              }
            >
              {tr("导出草稿")}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (!confirmDiscard) {
                  setConfirmDiscard(true);
                  return;
                }
                clearDraft(draftKey);
                setConfirmDiscard(false);
                conflictRef.current = undefined;
                setDraftConflict(undefined);
                setError("");
              }}
            >
              {tr(confirmDiscard ? "确认丢弃" : "丢弃草稿")}
            </Button>
          </div>
        )}
        {error && !draftConflict && (
          <Button
            variant="destructive"
            size="sm"
            onClick={() => void flush()}
            role="alert"
          >
            {error}
          </Button>
        )}
      </div>
      <div
        className="note-map-canvas"
        data-testid="note-map-canvas"
        onDoubleClickCapture={(event) => {
          const instance = apiRef.current;
          if (!instance) return;
          const st = instance.getAppState();
          if (st.activeTool.type !== "selection") return;
          const x =
              (event.clientX - st.offsetLeft) / st.zoom.value - st.scrollX,
            y = (event.clientY - st.offsetTop) / st.zoom.value - st.scrollY;
          const hit = instance
            .getSceneElements()
            .findLast(
              (e) =>
                e.id.startsWith("luma-card:") &&
                x >= e.x &&
                x <= e.x + e.width &&
                y >= e.y &&
                y <= e.y + e.height,
            );
          const r = hit && byId.get(hit.id.slice("luma-card:".length));
          if (r) {
            event.stopPropagation();
            event.preventDefault();
            open(r);
          }
        }}
        onPointerDownCapture={() => {
          interaction.current = true;
        }}
        onKeyDownCapture={() => {
          interaction.current = true;
        }}
        onPasteCapture={() => {
          interaction.current = true;
        }}
      >
        <Excalidraw
          excalidrawAPI={(instance) => {
            apiRef.current = instance;
            setApi(instance);
          }}
          initialData={{
            elements: start.current,
            scrollToContent: false,
            appState: {
              viewBackgroundColor: "#f7f7f7",
              gridSize: 20,
            },
          }}
          theme={dark ? "dark" : "light"}
          langCode={locale === "en" ? "en" : "zh-CN"}
          gridModeEnabled
          viewModeEnabled={!!draftConflict || !!overflow}
          handleKeyboardGlobally={false}
          aiEnabled={false}
          validateEmbeddable={(link) => links.has(link)}
          onLinkOpen={(e, event) => {
            event.preventDefault();
            const id = e.id.startsWith("luma-card:")
              ? e.id.slice("luma-card:".length)
              : "";
            const r = byId.get(id);
            if (r) open(r);
          }}
          UIOptions={{
            tools: { image: false },
            canvasActions: {
              clearCanvas: false,
              loadScene: false,
              saveToActiveFile: false,
              saveAsImage: false,
              export: false,
              toggleTheme: false,
            },
          }}
          renderEmbeddable={(e, state) => {
            const id = e.id.startsWith("luma-card:")
              ? e.id.slice("luma-card:".length)
              : "";
            const r = byId.get(id);
            if (!r || !visibleIds.has(id) || e.link !== mapLink(id))
              return <div />;
            const Icon =
              r.kind === "folder"
                ? Folder
                : r.kind === "table"
                  ? Table2
                  : r.kind === "shortcut"
                    ? Link2
                    : FileText;
            const childCount = childCounts.get(r.id) ?? 0;
            return (
              <div
                className="note-map-card"
                data-resource-id={r.id}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  open(r);
                }}
                onKeyDown={(event) => event.stopPropagation()}
                onKeyUp={(event) => event.stopPropagation()}
              >
                <div className="note-map-card-title">
                  <Icon size={18} />
                  <strong>{r.title || tr("未命名")}</strong>
                  <small>{typeName(r)}</small>
                </div>
                <p>
                  {r.kind === "folder"
                    ? `${childCount} ${tr("个下级资源")}`
                    : descriptions.get(id)}
                </p>
                {state.selectedElementIds[e.id] && (
                  <div className="note-map-card-actions">
                    <Button variant="default" size="xs" onClick={() => open(r)}>
                      {tr("打开")}
                    </Button>
                    {childCount > 0 && (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => toggle(id)}
                      >
                        {collapsed.includes(id) ? (
                          <ChevronRight />
                        ) : (
                          <ChevronDown />
                        )}
                        {tr(collapsed.includes(id) ? "展开分支" : "折叠分支")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          }}
          onScrollChange={(scrollX, scrollY, zoom) => {
            if (fitOnce.current)
              try {
                sessionStorage.setItem(
                  draftKey + ":viewport:" + innerWidth,
                  JSON.stringify({ scrollX, scrollY, zoom: zoom.value }),
                );
              } catch {}
          }}
          onChange={change}
        />
      </div>
      {chosen && (
        <div className="note-map-mobile-selection">
          <span>{chosen.title || tr("未命名")}</span>
          <Button size="xs" onClick={() => open(chosen)}>
            {tr("打开")}
          </Button>
          {!!childCounts.get(chosen.id) && (
            <Button
              size="xs"
              variant="outline"
              onClick={() => toggle(chosen.id)}
            >
              {tr(collapsed.includes(chosen.id) ? "展开分支" : "折叠分支")}
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => move(chosen)}>
            {tr("移动资源")}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function NoteMap(props: Parameters<typeof DirectoryMap>[0]) {
  const routeCenter = () => location.hash.match(/^#\/note-map\/relationships\/([\w-]+)$/)?.[1];
  const [center, setCenter] = useState(routeCenter);
  const [semantic, setSemantic] = useState(!!center);
  useEffect(() => {
    const sync = () => {
      const current = routeCenter();
      if (current) { setCenter(current); setSemantic(true); }
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  return <section className="note-map" aria-label={tr("笔记地图")}>
    <div className="note-map-modes">
      <Button variant={semantic ? "ghost" : "secondary"} size="sm" aria-pressed={!semantic} onClick={() => { if (routeCenter()) location.hash = "/note-map"; setSemantic(false); }}>{tr("目录地图")}</Button>
      <Button variant={semantic ? "secondary" : "ghost"} size="sm" aria-pressed={semantic} onClick={() => setSemantic(true)}>{tr("语义关系")}</Button>
    </div>
    {semantic ? <NoteRelationshipGraph resources={props.resources} initialCenter={center}/> : <DirectoryMap {...props}/>}
  </section>;
}
