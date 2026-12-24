import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { tr } from "./i18n";
export function useConsent() {
  const [request, set] = useState<{
    message: string;
    payload?: string;
  }>();
  const pending = useRef<(ok: boolean) => void>();
  useEffect(() => () => pending.current?.(false), []);
  const confirm = (message: string, payload?: string) =>
    new Promise<boolean>((resolve) => {
      pending.current?.(false);
      pending.current = resolve;
      set({ message, payload });
    });
  function finish(ok: boolean) {
    pending.current?.(ok);
    pending.current = undefined;
    set(undefined);
  }
  const dialog = request && (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) finish(false);
      }}
    >
      <DialogContent className="studio consent-panel sm:max-w-lg max-h-[85dvh] overflow-y-auto break-words">
        <DialogTitle>{tr("发送前确认")}</DialogTitle>
        <div className="whitespace-pre-wrap">{request.message}</div>
        {request.payload && (
          <details>
            <summary className="cursor-pointer">{tr("预览")}</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(JSON.parse(request.payload), null, 2)}
            </pre>
          </details>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => finish(false)}>
            {tr("取消")}
          </Button>
          <Button onClick={() => finish(true)}>{tr("确认发送")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { confirm, dialog };
}
