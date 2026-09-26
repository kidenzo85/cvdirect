// ============================================================
// CVDirect — Éléments partagés des modèles de CV
// Toutes les couleurs sont explicites : les aperçus simulent
// une feuille de papier blanche, quel que soit le thème.
// ============================================================

import type { CSSProperties, ReactNode } from "react";
import { Globe, Linkedin, Mail, MapPin, Phone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { AccentColorDef } from "@/lib/constants";
import type { CvData } from "@/lib/types";

export interface TemplateProps {
  data: CvData;
  accent: AccentColorDef;
}

export const SANS_STACK =
  "var(--font-geist-sans), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
export const SERIF_STACK = "Georgia, 'Times New Roman', Times, serif";

export const INK = "#111827";
export const INK_SOFT = "#374151";
export const INK_MUTED = "#6b7280";
export const HAIRLINE = "#e5e7eb";

/** Convertit #rrggbb en rgba(r,g,b,a). */
export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Initiales (AN) à partir du nom complet. */
export function initials(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** « 01/2022 – Aujourd'hui » ou « 01/2022 – 03/2024 ». */
export function formatPeriod(start: string, end: string, current: boolean): string {
  const left = start.trim();
  const right = current ? "Aujourd'hui" : end.trim();
  if (left.length === 0 && right.length === 0) return "";
  if (left.length === 0) return right;
  if (right.length === 0) return left;
  return `${left} – ${right}`;
}

/** Liste à puces à partir d'une description (une réalisation par ligne). */
export function Bullets({
  text,
  marker = "disc",
  color = INK_SOFT,
}: {
  text: string;
  marker?: "disc" | "square" | "none";
  color?: string;
}) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) return null;

  return (
    <ul
      style={{
        margin: "4px 0 0",
        paddingLeft: "16px",
        listStyleType: marker === "none" ? "none" : marker,
        color,
        fontSize: "12px",
        lineHeight: 1.5,
      }}
    >
      {lines.map((line, index) => (
        <li key={index} style={{ marginBottom: index === lines.length - 1 ? 0 : "2px" }}>
          {line}
        </li>
      ))}
    </ul>
  );
}

/** Ligne de contact compacte avec icône. */
export function ContactLine({
  icon: Icon,
  text,
  color = INK_SOFT,
  iconColor,
}: {
  icon: LucideIcon;
  text: string;
  color?: string;
  iconColor?: string;
}) {
  if (!text.trim()) return null;
  return (
    <span
      style={{
        display: "flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "11.5px",
        color,
        lineHeight: 1.45,
        wordBreak: "break-word",
      }}
    >
      <Icon size={12} strokeWidth={2} style={{ flexShrink: 0, color: iconColor ?? color }} />
      <span>{text.trim()}</span>
    </span>
  );
}

export const CONTACT_ICONS = {
  mail: Mail,
  phone: Phone,
  mapPin: MapPin,
  globe: Globe,
  linkedin: Linkedin,
} as const;

/** Barre de niveau de compétence (1 à 5). */
export function SkillBar({ name, level, accent }: { name: string; level: number; accent: AccentColorDef }) {
  const ratio = Math.min(5, Math.max(1, level)) / 5;
  return (
    <div style={{ marginBottom: "8px" }}>
      <div style={{ fontSize: "11.5px", color: INK_SOFT, marginBottom: "3px" }}>{name}</div>
      <div style={{ height: "4px", borderRadius: "2px", background: HAIRLINE, overflow: "hidden" }}>
        <div
          style={{
            width: `${ratio * 100}%`,
            height: "100%",
            borderRadius: "2px",
            background: accent.hex,
          }}
        />
      </div>
    </div>
  );
}

/** Points de niveau de compétence (5 pastilles). */
export function SkillDots({ level, accent }: { level: number; accent: AccentColorDef }) {
  const safe = Math.min(5, Math.max(1, level));
  return (
    <span style={{ display: "inline-flex", gap: "3px", alignItems: "center" }}>
      {[1, 2, 3, 4, 5].map((rank) => (
        <span
          key={rank}
          style={{
            width: "6px",
            height: "6px",
            borderRadius: "50%",
            background: rank <= safe ? accent.hex : HAIRLINE,
            display: "inline-block",
          }}
        />
      ))}
    </span>
  );
}

/** Titre de section standard (majuscules + filet accent). */
export function SectionTitle({
  children,
  accent,
  style,
}: {
  children: ReactNode;
  accent?: AccentColorDef;
  style?: CSSProperties;
}) {
  return (
    <div style={{ marginBottom: "10px" }}>
      <div
        style={{
          fontSize: "12.5px",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          color: INK,
          ...style,
        }}
      >
        {children}
      </div>
      {accent ? (
        <div
          style={{
            width: "26px",
            height: "2px",
            background: accent.hex,
            marginTop: "4px",
            borderRadius: "1px",
          }}
        />
      ) : null}
    </div>
  );
}

/** Le CV est-il vide de tout contenu utile ? */
export function isCvBlank(data: CvData): boolean {
  return (
    data.fullName.trim() === "" &&
    data.experiences.length === 0 &&
    data.education.length === 0
  );
}
