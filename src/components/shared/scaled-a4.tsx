'use client'

// ============================================================
// CVDirect — Feuille A4 à l'échelle (aperçu écran + impression)
// Le porteur de l'id « print-area » est unique dans le DOM : les
// onglets Radix démontent les contenus inactifs, donc seul
// l'aperçu visible porte la zone d'impression.
// ============================================================

import { useEffect, useRef, useState, type ReactNode } from "react";
import { A4_HEIGHT_PX, A4_WIDTH_PX } from "@/lib/constants";
import { cn } from "@/lib/utils";

interface ScaledA4Props {
  children: ReactNode;
  /** Classes additionnelles pour la feuille A4 (bordures, états vides…). */
  sheetClassName?: string;
}

export function ScaledA4({ children, sheetClassName }: ScaledA4Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [sheetHeight, setSheetHeight] = useState(A4_HEIGHT_PX);

  useEffect(() => {
    const container = containerRef.current;
    const sheet = sheetRef.current;
    if (!container || !sheet) return;

    const updateScale = () => {
      const width = container.clientWidth;
      if (width > 0) {
        setScale(Math.min(1, width / A4_WIDTH_PX));
      }
    };

    const updateHeight = () => {
      setSheetHeight(sheet.offsetHeight);
    };

    updateScale();
    updateHeight();

    const containerObserver = new ResizeObserver(updateScale);
    const sheetObserver = new ResizeObserver(updateHeight);
    containerObserver.observe(container);
    sheetObserver.observe(sheet);

    return () => {
      containerObserver.disconnect();
      sheetObserver.disconnect();
    };
  }, []);

  return (
    <div ref={containerRef} className="flex w-full justify-center overflow-hidden py-4">
      <div
        id="print-scale-wrapper"
        style={{
          width: `${A4_WIDTH_PX * scale}px`,
          height: `${sheetHeight * scale}px`,
        }}
      >
        <div
          ref={sheetRef}
          id="print-area"
          className={cn("bg-white text-[#111827] shadow-sm", sheetClassName)}
          style={{
            width: `${A4_WIDTH_PX}px`,
            minHeight: `${A4_HEIGHT_PX}px`,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            WebkitFontSmoothing: "antialiased",
            MozOsxFontSmoothing: "grayscale",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
