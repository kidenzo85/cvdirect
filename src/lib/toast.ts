// ============================================================
// CVDirect — Notification éphémère (fermeture automatique)
// use-toast laisse les toasts affichés très longtemps par défaut ;
// ce helper programme leur fermeture après quelques secondes.
// ============================================================

import { toast } from "@/hooks/use-toast";

type ToastInput = Parameters<typeof toast>[0];

const AUTO_DISMISS_MS = 4500;

/** Affiche un toast qui se referme automatiquement. */
export function appToast(input: ToastInput): { dismiss: () => void } {
  const result = toast(input);
  const timer = setTimeout(() => {
    result.dismiss();
  }, AUTO_DISMISS_MS);
  return {
    dismiss: () => {
      clearTimeout(timer);
      result.dismiss();
    },
  };
}
