import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { tr } from "./i18n";
export function ConfirmChange({
  title,
  description,
  cancel = "取消",
  confirm,
  danger,
  accept,
  dismiss,
}: {
  title: string;
  description: string;
  cancel?: string;
  confirm: string;
  danger?: boolean;
  accept: () => void;
  dismiss: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) dismiss();
      }}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-sm gap-3 p-5">
        <DialogTitle>{tr(title)}</DialogTitle>
        <DialogDescription>{tr(description)}</DialogDescription>
        <div className="flex justify-end gap-2 mt-1">
          <Button variant="outline" size="sm" onClick={dismiss}>
            {tr(cancel)}
          </Button>
          <Button
            size="sm"
            variant={danger ? "destructive" : "default"}
            className={
              confirm === "确认更新"
                ? "bg-violet-600 text-white hover:bg-violet-500"
                : undefined
            }
            onClick={accept}
          >
            {tr(confirm)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
