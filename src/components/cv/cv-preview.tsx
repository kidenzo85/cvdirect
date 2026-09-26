'use client'

// ============================================================
// CVDirect — Aperçu en direct du CV (feuille A4 + export PDF)
// ============================================================

import { Eye, FileDown, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScaledA4 } from "@/components/shared/scaled-a4";
import { getAccentColor } from "@/lib/constants";
import { printDocument } from "@/lib/print";
import { useCvStore } from "@/store/cv-store";
import { TemplateClassique } from "./templates/template-classique";
import { TemplateElegant } from "./templates/template-elegant";
import { TemplateMinimal } from "./templates/template-minimal";
import { TemplateModerne } from "./templates/template-moderne";
import { isCvBlank } from "./templates/shared";

export function CvPreview() {
  const data = useCvStore((state) => state.data);
  const loadSample = useCvStore((state) => state.loadSample);
  const accent = getAccentColor(data.accentColor);
  const blank = isCvBlank(data);

  const handlePrint = () => {
    const name = data.fullName.trim() || "document";
    printDocument(`CV - ${name}`);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 pb-1">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Eye className="size-4" aria-hidden="true" />
          <span>Aperçu en direct</span>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-11 cursor-pointer"
          onClick={handlePrint}
        >
          <FileDown aria-hidden="true" />
          Exporter en PDF
        </Button>
      </div>

      <ScaledA4 sheetClassName={blank ? "rounded-md border-2 border-dashed border-border" : undefined}>
        {blank ? (
          <div className="flex min-h-[1123px] flex-col items-center justify-center gap-4 px-8 text-center">
            <FileText className="size-12 text-border" aria-hidden="true" />
            <div>
              <p className="text-base font-semibold text-[#111827]">Votre CV apparaîtra ici</p>
              <p className="mt-1 text-sm text-[#6b7280]">
                Commencez par remplir vos informations, ou chargez l&apos;exemple.
              </p>
            </div>
            <Button
              type="button"
              className="h-11 cursor-pointer print:hidden"
              onClick={() => loadSample()}
            >
              Charger l&apos;exemple
            </Button>
          </div>
        ) : data.template === "classique" ? (
          <TemplateClassique data={data} accent={accent} />
        ) : data.template === "elegant" ? (
          <TemplateElegant data={data} accent={accent} />
        ) : data.template === "minimal" ? (
          <TemplateMinimal data={data} accent={accent} />
        ) : (
          <TemplateModerne data={data} accent={accent} />
        )}
      </ScaledA4>
    </div>
  );
}
