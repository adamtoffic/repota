import { toast } from "sonner";

export type ToastType = "success" | "error" | "info";

function showToast(
  message: string,
  type: ToastType = "success",
  action?: { label: string; onClick: () => void },
  toastOptions?: { duration?: number },
): string | number {
  const options =
    action || toastOptions?.duration !== undefined
      ? {
          ...(action
            ? {
                action: {
                  label: action.label,
                  onClick: action.onClick,
                },
              }
            : {}),
          ...(toastOptions?.duration !== undefined ? { duration: toastOptions.duration } : {}),
        }
      : undefined;

  switch (type) {
    case "success":
      return toast.success(message, options);
    case "error":
      return toast.error(message, options);
    case "info":
      return toast.info(message, options);
  }
}

function dismissToast(id?: string | number) {
  toast.dismiss(id);
}

const TOAST_API = { showToast, dismissToast };

export function useToast() {
  return TOAST_API;
}
