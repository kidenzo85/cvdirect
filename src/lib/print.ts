// ============================================================
// CVDirect — Export PDF via la fenêtre d'impression du navigateur
// Stratégie « source unique de vérité » : on imprime l'aperçu A4.
// ============================================================

/** Imprime la page en renommant provisoirement l'onglet (nom de fichier PDF). */
export function printDocument(title: string): void {
  if (typeof window === "undefined") return;
  const previous = document.title;
  document.title = title;
  window.print();
  window.setTimeout(() => {
    document.title = previous;
  }, 500);
}
