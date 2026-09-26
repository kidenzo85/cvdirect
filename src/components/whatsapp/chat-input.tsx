'use client'

// ============================================================
// CVDirect WhatsApp — Barre de saisie du simulateur
// Textarea auto-resize (1 à 4 lignes, Entrée = envoyer,
// Maj+Entrée = saut de ligne) + envoi image + envoi PDF.
// Le champ vit ici (état local) pour ne PAS re-render le chat
// à chaque frappe.
// ============================================================

import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const MAX_FILE_BYTES = 6 * 1024 * 1024; // 6 Mo
const MAX_TEXT_LENGTH = 4000;

export interface ChatInputProps {
  disabled: boolean;
  onSendText: (text: string) => void;
  onSendImage: (imageBase64: string, imageMime: string) => void;
  onSendDocument: (documentBase64: string, documentFilename: string) => void;
}

/** Lit un fichier et renvoie son contenu base64 (sans préfixe data:). */
function readAsBase64(file: File): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve({ base64: comma >= 0 ? result.slice(comma + 1) : result, dataUrl: result });
    };
    reader.readAsDataURL(file);
  });
}

export function ChatInput({ disabled, onSendText, onSendImage, onSendDocument }: ChatInputProps) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-resize : 1 ligne au repos, 4 lignes maximum (~44 px chacune).
  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    const next = Math.min(element.scrollHeight, 44 * 4 + 8);
    element.style.height = `${Math.max(44, next)}px`;
  }, [value]);

  const trimmed = value.trim();
  const canSend = !disabled && trimmed.length > 0;

  const submit = () => {
    if (!canSend) return;
    const text = trimmed.slice(0, MAX_TEXT_LENGTH);
    setValue("");
    onSendText(text);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  /** Ouvre le sélecteur du champ caché puis traite le fichier choisi. */
  const openFilePicker = (
    input: React.RefObject<HTMLInputElement | null>,
    process: (file: File, base64: string, dataUrl: string) => void,
  ) => {
    const current = input.current;
    if (!current) return;
    current.onchange = () => {
      const file = current.files?.[0];
      current.value = ""; // permet de re-choisir le même fichier
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        toast.error("Fichier trop lourd", {
          description: "La taille maximum est de 6 Mo — choisissez un fichier plus léger.",
        });
        return;
      }
      readAsBase64(file)
        .then(({ base64, dataUrl }) => process(file, base64, dataUrl))
        .catch(() => {
          toast.error("Lecture impossible", { description: "Le fichier n'a pas pu être lu." });
        });
    };
    current.click();
  };

  return (
    <div
      className="flex items-end gap-1.5 border-t border-border/70 bg-background/95 p-2 sm:gap-2 sm:p-3"
      role="form"
      aria-label="Envoyer un message au bot CVDirect"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-emerald-600/10 hover:text-emerald-700 dark:hover:text-emerald-300"
        disabled={disabled}
        onClick={() =>
          openFilePicker(imageInputRef, (file, base64) => {
            // file.type = MIME autoritaire du navigateur (ex. « image/png ») ;
            // ne jamais extraire le MIME du data URL (contient « ;base64 »).
            const mime = (file.type || "image/png").toLowerCase();
            onSendImage(base64, mime);
          })
        }
        aria-label="Envoyer une image (PNG, JPEG ou WebP, 6 Mo maximum)"
      >
        <ImageIcon aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-emerald-600/10 hover:text-emerald-700 dark:hover:text-emerald-300"
        disabled={disabled}
        onClick={() =>
          openFilePicker(documentInputRef, (file, base64) => onSendDocument(base64, file.name))
        }
        aria-label="Envoyer un fichier PDF (6 Mo maximum)"
      >
        <Paperclip aria-hidden="true" />
      </Button>

      <label htmlFor="wa-chat-input" className="sr-only">
        Votre message
      </label>
      <textarea
        id="wa-chat-input"
        ref={textareaRef}
        rows={1}
        value={value}
        maxLength={MAX_TEXT_LENGTH}
        disabled={disabled}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Écrivez votre message…"
        autoComplete="off"
        className="min-h-11 flex-1 resize-none rounded-2xl border border-border bg-background px-4 py-2.5 text-sm leading-relaxed outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60"
      />

      <Button
        type="button"
        size="icon"
        className={cn(
          "size-11 shrink-0 cursor-pointer rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c] dark:hover:bg-emerald-400",
          !canSend && "opacity-50",
        )}
        disabled={!canSend}
        onClick={submit}
        aria-label="Envoyer le message"
      >
        <Send aria-hidden="true" />
      </Button>

      {/* Champs fichier cachés (déclenchés par les boutons ci-dessus). */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={documentInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  );
}
