'use client'

// ============================================================
// CVDirect — Aperçu de la lettre de motivation (A4 + PDF)
// ============================================================

import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Eye, FileDown, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScaledA4 } from "@/components/shared/scaled-a4";
import { getAccentColor } from "@/lib/constants";
import { printDocument } from "@/lib/print";
import { useLetterStore } from "@/store/letter-store";

const PAGE_FONT =
  "var(--font-geist-sans), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

export function LetterPreview() {
  const data = useLetterStore((state) => state.data);
  const accent = getAccentColor("emerald");
  const blank =
    data.subject.trim() === "" &&
    data.salutation.trim() === "" &&
    data.body.trim() === "";

  const handlePrint = () => {
    const label = data.jobTitle.trim() || "motivation";
    printDocument(`Lettre - ${label}`);
  };

  const today = format(new Date(), "d MMMM yyyy", { locale: fr });
  const senderLines = data.senderAddress
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const recipientLines = data.recipientAddress
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const paragraphs = data.body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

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
            <Mail className="size-12 text-border" aria-hidden="true" />
            <div>
              <p className="text-base font-semibold text-[#111827]">Votre lettre apparaîtra ici</p>
              <p className="mt-1 text-sm text-[#6b7280]">
                Renseignez le poste visé, puis générez un premier jet avec l&apos;IA.
              </p>
            </div>
          </div>
        ) : (
          <article
            style={{
              minHeight: "1123px",
              padding: "64px 68px",
              fontFamily: PAGE_FONT,
              fontSize: "12.5px",
              color: "#111827",
              lineHeight: 1.6,
            }}
          >
            {/* Expéditeur + date */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "24px",
              }}
            >
              <div style={{ maxWidth: "260px" }}>
                {data.senderName.trim() ? (
                  <div style={{ fontWeight: 600, marginBottom: "2px" }}>{data.senderName}</div>
                ) : null}
                {senderLines.map((line) => (
                  <div key={line} style={{ color: "#6b7280", fontSize: "11.5px" }}>
                    {line}
                  </div>
                ))}
                {data.senderEmail.trim() ? (
                  <div style={{ color: "#6b7280", fontSize: "11.5px" }}>{data.senderEmail}</div>
                ) : null}
                {data.senderPhone.trim() ? (
                  <div style={{ color: "#6b7280", fontSize: "11.5px" }}>{data.senderPhone}</div>
                ) : null}
              </div>
              <div style={{ textAlign: "right", fontSize: "11.5px", color: "#374151" }}>
                {data.city.trim() ? `Fait à ${data.city.trim()}, le ${today}` : `Le ${today}`}
              </div>
            </div>

            {/* Destinataire */}
            {(data.recipientName.trim() ||
              data.recipientCompany.trim() ||
              recipientLines.length > 0) && (
              <div
                style={{
                  marginTop: "40px",
                  marginLeft: "auto",
                  textAlign: "right",
                  maxWidth: "280px",
                }}
              >
                {data.recipientName.trim() ? (
                  <div style={{ fontWeight: 700 }}>{data.recipientName}</div>
                ) : null}
                {data.recipientCompany.trim() ? <div>{data.recipientCompany}</div> : null}
                {recipientLines.map((line) => (
                  <div key={line} style={{ color: "#6b7280", fontSize: "11.5px" }}>
                    {line}
                  </div>
                ))}
              </div>
            )}

            {/* Objet */}
            {data.subject.trim() ? (
              <p style={{ marginTop: "36px", fontWeight: 600 }}>
                <span style={{ color: accent.hex, fontWeight: 700 }}>Objet : </span>
                {data.subject}
              </p>
            ) : null}

            {/* Corps */}
            <div style={{ marginTop: "26px" }}>
              {data.salutation.trim() ? <p style={{ margin: "0 0 18px" }}>{data.salutation}</p> : null}
              {paragraphs.map((paragraph, index) => (
                <p
                  key={index}
                  style={{
                    margin: "0 0 16px",
                    textAlign: "justify",
                    lineHeight: 1.65,
                    color: "#111827",
                  }}
                >
                  {paragraph}
                </p>
              ))}
              {data.closing.trim() ? (
                <p style={{ margin: "26px 0 0", fontStyle: "italic", color: "#374151" }}>
                  {data.closing}
                </p>
              ) : null}
            </div>

            {/* Signature */}
            {(data.signature.trim() || data.senderName.trim()) && (
              <p
                style={{
                  marginTop: "40px",
                  textAlign: "right",
                  fontWeight: 600,
                }}
              >
                {data.signature.trim() || data.senderName}
              </p>
            )}
          </article>
        )}
      </ScaledA4>
    </div>
  );
}
