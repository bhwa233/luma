export * from "./selection";
export * from "./pageTransform";
export * from "./columnLimits";
export * from "./boards";
export * from "./boardModel";
export * from "./mapViews";
export * from "./importPlan";
export * from "./search";
export * from "./transfer";
export * from "./range";
export * from "./schedule";
export * from "./charts";
export * from "./detailLayout";
export * from "./blockBatch";
export * from "./widgets";
export * from "./pages";
export * from "./pageIcon";
export * from "./linkage";
export * from "./noteMap";
export * from "./daily";
export * from "./collection";
export * from "./noteLinks";
export * from "./webClipper";
export type Block = {
  type?: string;
  attrs?: Record<string, unknown>;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: Block[];
};
export type RecordComment = {
  id: string;
  author: string;
  text: string;
  createdAt: string;
  updatedAt?: string;
  parentId?: string;
  resolved?: boolean;
};
export type Row = {
  parentId?: string;
  comments?: RecordComment[];
  id: string;
  cells: Record<string, string>;
};
export type Field = {
  constraints?: import("./constraints").Constraints;
  defaultValue?: string;
  sparkline?: boolean;
  multiline?: boolean;
  format?: "decimal" | "percent" | "currency";
  currency?: string;
  checkDisplay?: "checkbox" | "switch" | "radio";
  display?: "progress" | "ring" | "stars" | "hearts";
  ratingMax?: number;
  flowId?: string;
  buttonLabel?: string;
  buttonColor?: string;
  buttonIcon?: "play" | "bolt" | "check";
  precision?: number;
  colors?: string[];
  statusGroups?: false | ("todo" | "doing" | "done")[];
  description?: string;
  aggregate?: string;
  single?: boolean;
  inverse?: string;
  candidateView?: string;
  candidateLabel?: string;

  dateFormat?: "short" | "local" | "slash";
  system?: "created" | "modified" | "serial" | "creator" | "modifier";
  targetTable?: string;
  relation?: string;
  targetField?: string;
  formula?: string;
  dependencies?: string[];
  optionIds?: string[];
  id: string;
  title: string;
  type:
    | "text"
    | "date"
    | "choice"
    | "note"
    | "multi"
    | "number"
    | "check"
    | "url"
    | "relation"
    | "lookup"
    | "formula"
    | "button"
    | "location"
    | "attachment";
  options?: string[];
};
export type Condition = {
  field: string;
  op:
    | "contains"
    | "is"
    | "not"
    | "gt"
    | "lt"
    | "empty"
    | "filled"
    | "today"
    | "week"
    | "month"
    | "hasAny";
  value: string;
};
export type SortRule = { field: string; desc: boolean };
export type HighlightRule = {
  mode?: "background" | "text" | "scale";
  conditions: Condition[];
  any?: boolean;
  target?: string;
  color: string;
};
export type TableView = {
  tree?: boolean;
  treeMetric?: string;
  treeAverage?: boolean;
  locked?: boolean;
  readOnly?: boolean;
  highlights?: HighlightRule[];
  columnGroups?: { title: string; fields: string[]; collapsed: boolean }[];
  form?: import("./forms").FormConfig;
  autoRowHeight?: boolean;
  rowHeights?: Record<string, number>;
  height?: number;
  hideEmptyGroups?: boolean;
  subgroup?: string;
  stats?: Record<string, string>;
  extraConditions?: Condition[];
  extraAny?: boolean;
  eitherGroup?: boolean;
  schedule?: import("./schedule").Schedule;
  charts?: import("./charts").Chart[];
  map?: import("./mapViews").MapStyle;
  layout?:
    | "map"
    | "timeline"
    | "gantt"
    | "chart"
    | "dashboard"
    | "grid"
    | "board"
    | "calendar"
    | "gallery"
    | "list"
    | "form";
  layoutField?: string;
  conditions?: Condition[];
  matchAny?: boolean;
  sorts?: SortRule[];
  group?: string;
  hidden?: string[];
  order?: string[];
  frozen?: number;
  rightFrozenColCount?: number;
  widths?: Record<string, number>;
  id: string;
  title: string;
  filter: string;
  sort: boolean;
};
export type DetailMode = "off" | "on_demand" | "auto";
export type Resource = {
  reminders?: import("./reminders").Reminder[];
  workflows?: import("./workflow").Flow[];
  workflowRuns?: import("./workflow").FlowRun[];
  detailOf?: { table: string; row: string };
  id: string;
  parent: string | null;
  title: string;
  order?: number;
  revision: number;
  importBatch?: string;
  importRevision?: number;
  importPath?: string;
  favoriteOrder?: number;
  favorite?: boolean;
  deleted?: boolean;
  purged?: boolean;
} & (
  | {
      kind: "note";
      pageStyle?: import("./pages").PageStyle;
      doc: Block;
      noteMetadata?: import("./noteLibrary").NoteMetadata;
      webClips?: import("./webClipper").WebClipSource[];
      collection?: import("./collection").CollectionMeta;
      noteLibraryConfig?: import("./noteLibrary").NoteLibrary;
      dailyConfig?: import("./daily").DailyConfig;
      dailyDate?: string;
      noteRelations?: string[];
    }
  | { kind: "folder"; pageStyle?: { icon?: string } }
  | { kind: "shortcut"; target: string }
  | {
      kind: "table";
      pageStyle?: { icon?: string };
      mapOrigin?: { note: string; block: string };
      formulaDrafts?: { id: string; title: string; formula: string }[];
      rules?: import("./records").Rule[];
      runs?: import("./records").Run[];
      counters?: Record<string, number>;
      primary?: string;
      recordTemplates?: import("./recordTemplates").RecordTemplate[];
      recordDefaults?: Record<string, string>;
      detailLayout?: import("./detailLayout").DetailLayout;
      detailMode?: DetailMode;
      rows: Row[];
      fields?: Field[];
      views?: TableView[];
    }
);
export type DocumentChangeSet = {
  op: "document";
  format: "prosemirror-steps";
  steps: unknown[];
  paste?: boolean;
  imported?: boolean;
};
export type Change =
  | DocumentChangeSet
  | {
      op: "command";
      runFlow?: string;
      runRecord?: string;
      label: string;
      restoredFrom?: string;
      copyFrom?: string;
      copySources?: Record<string, string>;
      recordTemplateId?: string;
      templateRowId?: string;
      delta?: import("jsondiffpatch").Delta;
    }
  | {
      op: "field";
      before: Field | null;
      after: Field;
      edits: {
        recordId: string;
        before: string;
        after: string;
        causalParents: string[];
      }[];
      viewChanges: { before: TableView; after: TableView }[];
    }
  | { op: "view"; before: TableView | null; after: TableView | null }
  | { op: "create"; initial: Resource }
  | {
      op: "metadata";
      patch: Partial<Pick<Resource, "favorite" | "deleted" | "title">>;
    }
  | {
      op: "cell";
      recordId: string;
      fieldId: string;
      before: string;
      after: string;
      causalParents: string[];
    }
  | { op: "insert"; row: Row };
export interface Mutation {
  workspaceId: string;
  actorId: string;
  clientId: string;
  source: "web" | "mcp" | "api" | "import" | "form";
  mutationId: string;
  resourceId: string;
  baseRevision: number;
  schemaVersion: 1;
  occurredAt: string;
  change: Change;
}
export interface Repository {
  load(seed: Resource[]): Promise<Resource[]>;
  commit(next: Resource, change: Change): Promise<void>;
}
export * from "./history";

export function detailId(table: string, row: string) {
  return "detail-" + table + "-" + row;
}
export * from "./cells";
export * from "./document";
export * from "./records";
export * from "./journal";
export * from "./activity";
export * from "./workflow";
export * from "./reminders";
export * from "./maps";
export * from "./templates";
export * from "./projection";
export * from "./operationNames";
export * from "./resourceBatch";
export * from "./recycle";
export * from "./optionColors";
export * from "./forms";
export * from "./assets";

export * from "./recordTemplates";
export * from "./hierarchy";
export * from "./constraints";
export * from "./mergeRecords";

export * from "./noteLibrary";

export * from "./assistant";
export * from "./agentCatalog";
export * from "./geography";
