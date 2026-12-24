import { tr } from "./i18n";
import { useState, useRef, useEffect } from "react";
import { settings, serviceName, stream, unfence } from "./ai-client";
import { useConsent } from "./AIConsent";
import { boardSchema, type Board } from "@luma/contracts";
import { Dialog, DialogTitle, DialogContent } from "./ui/dialog";
import { Button } from "./ui/button";
export default function BoardAI({
  title,
  board,
  apply,
}: {
  title: string;
  board: Board;
  apply: (b: Board) => void;
}) {
  const [visible, show] = useState(false),
    [query, set] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const ctrl = useRef<AbortController>();
  useEffect(() => () => ctrl.current?.abort(), []);
  const { confirm, dialog } = useConsent();
  async function generate() {
    const controller = new AbortController();
    ctrl.current = controller;
    wait(true);
    warn("");
    try {
      const config = await settings();
      const prompt = JSON.stringify({
        request: query,
        existing: board.tiles.map(({ type, title, w, h }) => ({
          type,
          title,
          w,
          h,
        })),
        fields: board.sources.map((s) =>
          Object.keys(s).filter((k) => s[k as keyof typeof s]),
        ),
      });
      if (
        controller.signal.aborted ||
        !(await confirm(
          tr("将需求、现有组件标题、尺寸和映射角色发送至") +
            " " +
            serviceName(config) +
            "？",
          prompt,
        ))
      )
        return;
      let text = "";
      await stream(
        config,
        prompt,
        "Design extra Luma dashboard widgets. Return ONLY a JSON array of 1-8 objects {type,title,w,h,by,method}. type: metric,filter,tasks,calendar,map,list,bar,line,pie,rank,pivot,timeline. Chinese title. w integer 3-12 of 12 columns, h integer 2-16 units 60px (metric 2,map 12,others 6). by group/category/date/status; method count/sum/avg. Do not recreate existing widgets unless requested.",
        controller.signal,
        (t) => (text += t),
      );
      if (controller.signal.aborted) return;
      const result = JSON.parse(unfence(text));
      if (!Array.isArray(result) || !result.length || result.length > 8)
        throw Error();
      const tiles = result.map(({ type, title, w, h, by, method }) => {
        if (
          ![
            "metric",
            "filter",
            "tasks",
            "calendar",
            "map",
            "list",
            "bar",
            "line",
            "pie",
            "rank",
            "pivot",
            "timeline",
          ].includes(type)
        )
          throw Error();
        return {
          id: crypto.randomUUID(),
          type,
          title,
          w,
          h,
          by: by ?? undefined,
          method: method ?? undefined,
          public: false,
        };
      });
      apply(boardSchema.parse({ ...board, tiles: [...board.tiles, ...tiles] }));
      show(false);
    } catch {
      warn(tr("未生成可用布局，请检查 AI 设置或调整需求后重试。"));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        onClick={() => {
          warn("");
          show(true);
        }}
      >
        {tr("✦ AI 添加组件")}
      </button>
      {visible && (
        <Dialog
          open
          onOpenChange={() => {
            ctrl.current?.abort();
            show(false);
          }}
        >
          <DialogContent className="studio board-prompt wb-dialog">
            <DialogTitle>{tr("AI 添加组件")}</DialogTitle>
            <div className="prompt-scope">
              <span>{tr("工作台")}</span>
              <strong>{title}</strong>
            </div>
            <textarea
              placeholder={tr("例如，加一张全宽地图和城市排行榜")}
              value={query}
              onChange={(e) => set(e.target.value)}
            />
            <p>{tr("仅追加到布局草稿，默认不公开。点击完成后保存。")}</p>
            {error && <p role="alert">{error}</p>}
            <Button disabled={!query.trim() || busy} onClick={generate}>
              {busy ? tr("生成中…") : tr("生成草稿")}
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {dialog}
    </>
  );
}
