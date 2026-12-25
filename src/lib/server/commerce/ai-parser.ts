// ============================================================
// Service n°2 — Moteur IA commercial (DeepSeek + règles déterministes
// économiques + garde-fous anti-erreurs + import catalogue).
// RÈGLE : L'IA interprète et structure ; le backend valide et calcule.
// ============================================================

import { z } from "zod";
import { relayCompleteWithMeta, relayVision } from "@/lib/server/ai-relay";
import { db } from "@/lib/server/db";
import { extractPdfText } from "@/lib/server/whatsapp/pdf";
import { inferExpenseCategoryName } from "./expenses";
import {
  deaccentLower,
  normalizeUnitName,
  parseFrenchNumber,
  sanitizeText,
  type ComRole,
  type PaymentMethodKind,
} from "./types";

export interface ComAiConfig {
  deepseekModel: string;
  groqModel: string;
  confidenceThreshold: number;
  maxContextProducts: number;
  enableDeterministicFastPath: boolean;
  monthlyAiCallQuotaDefault: number;
}

const AI_CONFIG_KEY = "commerce_ai_config";

export const DEFAULT_AI_CONFIG: ComAiConfig = {
  deepseekModel: "deepseek-chat",
  groqModel: "whisper-large-v3-turbo",
  confidenceThreshold: 0.65,
  maxContextProducts: 60,
  enableDeterministicFastPath: true,
  monthlyAiCallQuotaDefault: 2000,
};

export async function getCommerceAiConfig(): Promise<ComAiConfig> {
  try {
    const row = await db.wSetting.findUnique({ where: { key: AI_CONFIG_KEY } });
    if (!row || !row.value || typeof row.value !== "object") return { ...DEFAULT_AI_CONFIG };
    const v = row.value as Record<string, unknown>;
    return {
      deepseekModel: typeof v.deepseekModel === "string" && v.deepseekModel ? v.deepseekModel : DEFAULT_AI_CONFIG.deepseekModel,
      groqModel: typeof v.groqModel === "string" && v.groqModel ? v.groqModel : DEFAULT_AI_CONFIG.groqModel,
      confidenceThreshold:
        typeof v.confidenceThreshold === "number" && v.confidenceThreshold >= 0.2 && v.confidenceThreshold <= 0.99
          ? v.confidenceThreshold
          : DEFAULT_AI_CONFIG.confidenceThreshold,
      maxContextProducts:
        typeof v.maxContextProducts === "number" && v.maxContextProducts >= 10 && v.maxContextProducts <= 200
          ? Math.round(v.maxContextProducts)
          : DEFAULT_AI_CONFIG.maxContextProducts,
      enableDeterministicFastPath:
        typeof v.enableDeterministicFastPath === "boolean"
          ? v.enableDeterministicFastPath
          : DEFAULT_AI_CONFIG.enableDeterministicFastPath,
      monthlyAiCallQuotaDefault:
        typeof v.monthlyAiCallQuotaDefault === "number" && v.monthlyAiCallQuotaDefault > 0
          ? Math.round(v.monthlyAiCallQuotaDefault)
          : DEFAULT_AI_CONFIG.monthlyAiCallQuotaDefault,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export async function saveCommerceAiConfig(patch: Partial<ComAiConfig>): Promise<ComAiConfig> {
  const current = await getCommerceAiConfig();
  const next: ComAiConfig = {
    deepseekModel: patch.deepseekModel?.trim() || current.deepseekModel,
    groqModel: patch.groqModel?.trim() || current.groqModel,
    confidenceThreshold:
      patch.confidenceThreshold !== undefined
        ? Math.min(0.99, Math.max(0.2, patch.confidenceThreshold))
        : current.confidenceThreshold,
    maxContextProducts:
      patch.maxContextProducts !== undefined
        ? Math.min(200, Math.max(10, Math.round(patch.maxContextProducts)))
        : current.maxContextProducts,
    enableDeterministicFastPath:
      patch.enableDeterministicFastPath !== undefined
        ? patch.enableDeterministicFastPath
        : current.enableDeterministicFastPath,
    monthlyAiCallQuotaDefault:
      patch.monthlyAiCallQuotaDefault !== undefined
        ? Math.max(50, Math.round(patch.monthlyAiCallQuotaDefault))
        : current.monthlyAiCallQuotaDefault,
  };
  await db.wSetting.upsert({
    where: { key: AI_CONFIG_KEY },
    create: { key: AI_CONFIG_KEY, value: next as unknown as object },
    update: { value: next as unknown as object },
  });
  return next;
}

export type ParsedCommerceIntent =
  | { intent: "show_commerce_menu"; confidence: number; source: "deterministic" | "ai" }
  | { intent: "open_cash"; confidence: number; source: "deterministic" | "ai" }
  | { intent: "close_cash"; physicalBalance?: number; confidence: number; source: "deterministic" | "ai" }
  | { intent: "switch_store"; targetStoreName?: string; confidence: number; source: "deterministic" | "ai" }
  | { intent: "manage_subscription"; confidence: number; source: "deterministic" | "ai" }
  | {
      intent: "create_sale";
      confidence: number;
      source: "deterministic" | "ai";
      items: Array<{
        productName: string;
        quantity: number;
        unit: string;
        unitPrice?: number;
        discountAmount?: number;
      }>;
      payments: Array<{ method: PaymentMethodKind; amount?: number }>;
      customerName?: string;
      discountAmount?: number;
      uncertainNumber?: boolean;
    }
  | {
      intent: "create_purchase";
      confidence: number;
      source: "deterministic" | "ai";
      items: Array<{
        productName: string;
        quantity: number;
        unit: string;
        unitCost?: number;
      }>;
      supplierName?: string;
      transportFee?: number;
      paymentMethod?: PaymentMethodKind;
      paidAmount?: number;
    }
  | {
      intent: "create_expense";
      confidence: number;
      source: "deterministic" | "ai";
      amount?: number;
      categoryName?: string;
      description?: string;
      paymentMethod?: "cash" | "mobile_money" | "bank";
    }
  | {
      intent: "owner_withdrawal";
      confidence: number;
      source: "deterministic" | "ai";
      amount?: number;
      reason?: string;
      paymentMethod?: "cash" | "mobile_money" | "bank";
    }
  | {
      intent: "cash_in";
      confidence: number;
      source: "deterministic" | "ai";
      amount?: number;
      sourceParty?: string;
      description?: string;
      paymentMethod?: "cash" | "mobile_money" | "bank";
    }
  | {
      intent: "debt_payment";
      confidence: number;
      source: "deterministic" | "ai";
      customerName?: string;
      amount?: number;
      paymentMethod?: "cash" | "mobile_money" | "bank";
    }
  | {
      intent: "supplier_payment";
      confidence: number;
      source: "deterministic" | "ai";
      supplierName?: string;
      amount?: number;
      paymentMethod?: "cash" | "mobile_money" | "bank";
    }
  | {
      intent: "record_customer_debt";
      confidence: number;
      source: "deterministic" | "ai";
      customerName: string;
      amount: number;
    }
  | {
      intent: "transfer_stock";
      confidence: number;
      source: "deterministic" | "ai";
      productName?: string;
      quantity?: number;
      unit?: string;
      fromStoreName?: string;
      toStoreName?: string;
    }
  | {
      intent: "add_stock";
      confidence: number;
      source: "deterministic" | "ai";
      items: Array<{
        productName: string;
        quantity: number;
        unit: string;
        unitCost?: number;
      }>;
    }
  | {
      intent: "adjust_stock";
      confidence: number;
      source: "deterministic" | "ai";
      productName: string;
      quantity: number;
      unit?: string;
      /** set = nouveau stock constaté · remove = casse/perte · add = surplus */
      mode: "set" | "remove" | "add";
      reason?: string;
    }
  | {
      intent: "query_stock";
      confidence: number;
      source: "deterministic" | "ai";
      productName?: string;
    }
  | { intent: "query_low_stock"; confidence: number; source: "deterministic" | "ai" }
  | { intent: "query_cash"; confidence: number; source: "deterministic" | "ai" }
  | {
      intent: "query_report";
      confidence: number;
      source: "deterministic" | "ai";
      period: "today" | "week" | "month" | "all";
      consolidated?: boolean;
      storeName?: string;
    }
  | {
      intent: "query_expenses";
      confidence: number;
      source: "deterministic" | "ai";
      period: "today" | "week" | "month" | "all";
    }
  | {
      intent: "query_debtors";
      confidence: number;
      source: "deterministic" | "ai";
      customerName?: string;
    }
  | { intent: "query_top_products"; confidence: number; source: "deterministic" | "ai" }
  | { intent: "query_profitable_products"; confidence: number; source: "deterministic" | "ai" }
  | {
      intent: "query_employee_perf";
      confidence: number;
      source: "deterministic" | "ai";
      employeeQuery?: string;
      period: "today" | "week" | "month" | "all";
    }
  | { intent: "query_insights"; confidence: number; source: "deterministic" | "ai" }
  | { intent: "query_forecast"; confidence: number; source: "deterministic" | "ai" }
  | {
      intent: "export_pdf";
      confidence: number;
      source: "deterministic" | "ai";
      period: "today" | "week" | "month" | "all";
    }
  | {
      intent: "export_excel";
      confidence: number;
      source: "deterministic" | "ai";
      exportKind: "sales" | "inventory" | "debtors" | "expenses" | "accounting" | "all";
    }
  | { intent: "cancel_last_sale"; confidence: number; source: "deterministic" | "ai" }
  | { intent: "answer_pending"; confidence: number; source: "deterministic" | "ai" }
  | {
      intent: "batch_operations";
      confidence: number;
      source: "deterministic" | "ai";
      operations: ParsedCommerceIntent[];
    }
  | { intent: "unknown"; confidence: number; source: "deterministic" | "ai"; clarificationPrompt?: string };

const NUMBER_WORD_REGEX =
  "(?:\\d+(?:[\\s.,]\\d{3})*(?:[.,]\\d+)?(?:\\s*(?:mille|milles|k|million|millions))?|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent|cents|mille)";

function detectPeriod(flat: string): "today" | "week" | "month" | "all" {
  if (flat.includes("aujourd") || flat.includes("jour") || flat.includes("today")) return "today";
  if (flat.includes("semaine") || flat.includes("hebdo") || flat.includes("week")) return "week";
  if (flat.includes("mois") || flat.includes("mensuel") || flat.includes("month")) return "month";
  return "today";
}

function detectPaymentMethod(flat: string): PaymentMethodKind | undefined {
  if (
    flat.includes("mobile money") ||
    flat.includes("momo") ||
    flat.includes("orange money") ||
    flat.includes("mtn money") ||
    /\bom\b/.test(flat)
  ) {
    return "mobile_money";
  }
  if (flat.includes("banque") || flat.includes("virement") || flat.includes("carte") || flat.includes("cheque")) {
    return "bank";
  }
  if (flat.includes("credit") || flat.includes("dette") || flat.includes("doit encore") || flat.includes("a credit")) {
    return "credit";
  }
  if (flat.includes("espece") || flat.includes("cash") || flat.includes("liquide")) {
    return "cash";
  }
  return undefined;
}

function parseSingleItemClause(clause: string): {
  quantity: number;
  unit: string;
  productName: string;
  unitPrice?: number;
} | null {
  const flat = deaccentLower(clause)
    .replace(
      /\b(?:je viens de vendre|viens de vendre|vient de vendre|on vient de vendre|on a vendu|nous avons vendu|je vends|j'ai vendu|jai vendu|vendu|vente de|le client a pris|je viens d'acheter|viens d'acheter|je viens d achete|j'ai achete|jai achete|achete|approvisionnement|stock recu|achat de|achat|vente|entree de stock|entree en stock|entree stock|entree|rajoute|ajoute|ajouter|rentre|rentrer|j'ai recu|jai recu|recu|recus|reception de|reception|livraison de|livraison|(?:au|en|dans le) stock)\b/g,
      " ",
    )
    .replace(/\b(?:chacun|chaque|l'unite|la piece|le sac|le carton|la bouteille|fcfa|xaf|francs?|cfa|f)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Pattern : "<qty> [<unit> de] <product> [a <price>]"
  const re = new RegExp(
    `^(${NUMBER_WORD_REGEX})\\s+(?:(sacs?|cartons?|bouteilles?|paquets?|pieces?|unites?|kg|kilos?|kilogrammes?|litres?|boites?|bidons?|casiers?|douzaines?|palettes?|plats?|verres?)\\s+(?:de\\s+|d')?)?(.+?)(?:\\s+(?:a|au prix de|pour|x|@)\\s+(${NUMBER_WORD_REGEX})|\\s+(\\d+(?:[.,]\\d+)?(?:\\s*(?:k|mille))?))?$`,
    "i",
  );
  const m = flat.match(re);
  if (!m) return null;

  const qty = parseFrenchNumber(m[1]);
  if (qty === null || qty <= 0) return null;

  const unit = m[2] ? normalizeUnitName(m[2]) : "pièce";
  let productName = m[3].replace(/\b(?:chez|avec|et|le|la|les|du|des|un|une)\s*$/g, "").trim();
  // Retirer trailing "chez mon fournisseur..."
  productName = productName.replace(/\bchez\s+.+$/i, "").trim();
  const rawPrice = m[4] ?? m[5];
  const unitPrice = rawPrice ? parseFrenchNumber(rawPrice) ?? undefined : undefined;

  if (!productName || productName.length < 2) return null;
  return { quantity: qty, unit, productName, unitPrice };
}

const UNIT_WORDS_RE =
  "(?:sacs?|cartons?|bouteilles?|paquets?|pieces?|unites?|kg|kilos?|kilogrammes?|litres?|boites?|bidons?|casiers?|douzaines?|palettes?|plats?|verres?)";

/**
 * Détection déterministe (hors-ligne) des saisies de stock en une phrase :
 *  - entrée : « entrée stock 20 sacs de riz », « ajoute 50 savons au stock », « reçu 10 cartons de lait »
 *  - inventaire : « il reste 12 savons », « inventaire savon 12 », « stock savon = 12 »
 *  - casse / perte : « j'ai cassé 2 huiles », « perte 3 savons »
 */
function tryParseStockMessage(text: string, flat: string): ParsedCommerceIntent | null {
  if (flat.includes("?") || flat.includes("combien")) return null;
  const MONEY_RE = /\b(?:fcfa|xaf|francs?|cfa)\b/;

  // ---- Casse / perte ----
  const removeMatch = flat.match(
    new RegExp(
      `^(?:j'ai\\s+|jai\\s+|on a\\s+|nous avons\\s+)?(?:casse|perdu|perte(?:\\s+de)?|jete|abime|vole|avarie|periment|perime)\\s*:?\\s+(${NUMBER_WORD_REGEX})\\s+(?:(${UNIT_WORDS_RE})\\s+(?:de\\s+|d')?)?(.+)$`,
    ),
  );
  if (removeMatch && !MONEY_RE.test(flat)) {
    const qty = parseFrenchNumber(removeMatch[1]);
    const product = removeMatch[3].replace(/\b(?:aujourd'?hui|ce matin|hier)\b/g, "").trim();
    if (qty !== null && qty > 0 && product.length >= 2) {
      return {
        intent: "adjust_stock",
        productName: product,
        quantity: qty,
        unit: removeMatch[2] ? normalizeUnitName(removeMatch[2]) : undefined,
        mode: "remove",
        reason: "Casse / Perte",
        confidence: 0.93,
        source: "deterministic",
      };
    }
  }

  // ---- Inventaire (nouveau stock constaté) ----
  const setA = flat.match(
    new RegExp(
      `^(?:il\\s+(?:ne\\s+)?(?:me\\s+)?reste|il\\s+y\\s+a\\s+encore|inventaire|comptage|j'ai\\s+compte)\\s*:?\\s+(${NUMBER_WORD_REGEX})\\s+(?:(${UNIT_WORDS_RE})\\s+(?:de\\s+|d')?)?(.+)$`,
    ),
  );
  if (setA && !MONEY_RE.test(flat)) {
    const qty = parseFrenchNumber(setA[1]);
    const product = setA[3].replace(/\b(?:en stock|au stock|dans le stock|maintenant)\b/g, "").trim();
    if (qty !== null && qty >= 0 && product.length >= 2) {
      return {
        intent: "adjust_stock",
        productName: product,
        quantity: qty,
        unit: setA[2] ? normalizeUnitName(setA[2]) : undefined,
        mode: "set",
        reason: "Inventaire physique",
        confidence: 0.93,
        source: "deterministic",
      };
    }
  }
  const setB = flat.match(
    new RegExp(
      `^(?:inventaire|comptage|stock(?:\\s+reel)?)\\s+(?:de\\s+|du\\s+|des\\s+)?([a-z][a-z0-9\\s'-]{1,40}?)\\s*(?:=|:|est de|egale?|a)?\\s*(${NUMBER_WORD_REGEX})$`,
    ),
  );
  if (setB && !MONEY_RE.test(flat)) {
    const qty = parseFrenchNumber(setB[2]);
    const product = setB[1].trim();
    if (qty !== null && qty >= 0 && product.length >= 2) {
      return {
        intent: "adjust_stock",
        productName: product,
        quantity: qty,
        mode: "set",
        reason: "Inventaire physique",
        confidence: 0.92,
        source: "deterministic",
      };
    }
  }

  // ---- Entrée de stock (sans caisse) ----
  const inMatch = flat.match(
    /^(?:j'ai\s+|jai\s+|on a\s+|je viens de\s+)?(entree(?:\s+en|\s+de)?\s+stock|entree|ajoute(?:r)?|rajoute(?:r)?|rentre(?:r)?|stock\s+recu|recu|recus|recois|reception(?:\s+de)?|livraison(?:\s+de)?)\s*:?\s+(.+)$/,
  );
  if (inMatch) {
    const verb = inMatch[1];
    const rest = inMatch[2];
    const startsWithQty = new RegExp(`^${NUMBER_WORD_REGEX}\\s+\\S`).test(rest);
    const weakVerb = /^(?:recu|recus|recois|reception|livraison|stock\s+recu)/.test(verb);
    const hasStockEvidence = new RegExp(UNIT_WORDS_RE).test(rest) || /\bstock\b/.test(flat) || /\bstock\b/.test(verb);
    if (startsWithQty && (!weakVerb || (hasStockEvidence && !MONEY_RE.test(flat))) && !/\bvendeur|employe|boutique\b/.test(rest)) {
      const clauses = rest
        .replace(/\b(?:au|en|dans le|dans mon)\s+stock\b/g, " ")
        .split(/\s*(?:,|\bet\b)\s*/)
        .map((c) => c.trim())
        .filter(Boolean);
      const items: Array<{ productName: string; quantity: number; unit: string; unitCost?: number }> = [];
      for (const clause of clauses) {
        const it = parseSingleItemClause(clause);
        if (it) {
          items.push({
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitCost: it.unitPrice,
          });
        }
      }
      if (items.length > 0) {
        return { intent: "add_stock", items, confidence: 0.93, source: "deterministic" };
      }
    }
  }
  return null;
}

export function tryDeterministicParse(rawText: string): ParsedCommerceIntent | null {
  const text = sanitizeText(rawText, 1200);
  if (!text) return null;
  const flat = deaccentLower(text);

  // ---- 1. Commandes directes & requêtes sans LLM ----
  if (
    flat === "menu commerce" ||
    flat === "commerce" ||
    flat === "gestion" ||
    flat === "gerer mon commerce" ||
    flat === "mon commerce" ||
    flat === "boutique"
  ) {
    return { intent: "show_commerce_menu", confidence: 1, source: "deterministic" };
  }

  if (
    flat === "changer boutique" ||
    flat === "changer de boutique" ||
    flat === "mes boutiques" ||
    flat === "points de vente" ||
    flat.startsWith("passe sur ") ||
    flat.startsWith("changer pour ")
  ) {
    const storeMatch = flat.match(/(?:passe sur|changer pour|boutique)\s+([a-z0-9\s-]{2,40})$/);
    return {
      intent: "switch_store",
      targetStoreName: storeMatch ? storeMatch[1].trim() : undefined,
      confidence: 0.95,
      source: "deterministic",
    };
  }

  if (flat === "mon stock" || flat === "stock" || flat === "inventaire" || flat === "voir le stock") {
    return { intent: "query_stock", confidence: 1, source: "deterministic" };
  }

  if (
    flat === "mon solde" ||
    flat === "caisse" ||
    flat === "ma caisse" ||
    flat.includes("combien d'argent ai-je en caisse") ||
    flat.includes("combien ai-je en caisse") ||
    flat.includes("solde de caisse") ||
    flat.includes("quel est mon solde")
  ) {
    return { intent: "query_cash", confidence: 0.98, source: "deterministic" };
  }

  if (
    flat.includes("presque epuise") ||
    flat.includes("rupture de stock") ||
    flat === "ruptures" ||
    flat === "stock faible" ||
    flat === "alertes stock"
  ) {
    return { intent: "query_low_stock", confidence: 0.98, source: "deterministic" };
  }

  if (flat.includes("plus vendu") || flat.includes("meilleur produit") || flat === "top ventes") {
    return { intent: "query_top_products", confidence: 0.97, source: "deterministic" };
  }

  if (flat.includes("plus rentable") || flat.includes("produits rentables")) {
    return { intent: "query_profitable_products", confidence: 0.97, source: "deterministic" };
  }

  if (flat.includes("prevision") || flat.includes("tendance")) {
    return { intent: "query_forecast", confidence: 0.95, source: "deterministic" };
  }

  if (flat === "conseils" || flat === "analyse" || flat.includes("recommandation")) {
    return { intent: "query_insights", confidence: 0.95, source: "deterministic" };
  }

  if (flat.includes("rapport pdf") || flat.includes("bilan pdf") || flat === "pdf") {
    return { intent: "export_pdf", period: detectPeriod(flat), confidence: 0.96, source: "deterministic" };
  }

  if (flat.includes("excel") || flat.includes("xlsx")) {
    const exportKind = flat.includes("vente")
      ? "sales"
      : flat.includes("stock") || flat.includes("inventaire")
        ? "inventory"
        : flat.includes("dette") || flat.includes("client")
          ? "debtors"
          : flat.includes("depense")
            ? "expenses"
            : flat.includes("compta") || flat.includes("journal") || flat.includes("balance")
              ? "accounting"
              : "all";
    return { intent: "export_excel", exportKind, confidence: 0.96, source: "deterministic" };
  }

  if (flat.includes("annuler la derniere") || flat.includes("annuler derniere vente")) {
    return { intent: "cancel_last_sale", confidence: 0.96, source: "deterministic" };
  }

  if (flat === "ouvrir caisse" || flat === "ouvrir la caisse" || flat === "ouverture caisse" || flat === "ouvre la caisse") {
    return { intent: "open_cash", confidence: 0.96, source: "deterministic" };
  }

  const closeCashMatch = flat.match(
    new RegExp(`^(?:fermer|cloturer|cloture|ferme)\s+(?:la\s+)?caisse(?:\s+(?:avec\s+|a\s+)?(${NUMBER_WORD_REGEX}))?`),
  );
  if (closeCashMatch) {
    const physicalBalance = closeCashMatch[1] ? parseFrenchNumber(closeCashMatch[1]) ?? undefined : undefined;
    return { intent: "close_cash", physicalBalance, confidence: 0.95, source: "deterministic" };
  }

  // ---- 2. Multi-opérations dans un même message ----
  const splitParts = text.split(/\s*(?:;| puis | ensuite )\s*/i).filter((p) => p.trim().length > 5);
  if (splitParts.length >= 2) {
    const subOps = splitParts
      .map((part) => tryDeterministicParse(part))
      .filter((op): op is ParsedCommerceIntent => op !== null && op.intent !== "unknown");
    if (subOps.length >= 2) {
      return { intent: "batch_operations", operations: subOps, confidence: 0.9, source: "deterministic" };
    }
  }

  // ---- 2b. Entrée de stock / inventaire / casse en UN message ----
  const stockOps = tryParseStockMessage(text, flat);
  if (stockOps) return stockOps;

  // ---- 3. Questions de consultation naturelle ----
  const stockAskMatch = flat.match(
    /(?:combien\s+(?:de\s+|d')?(?:sacs?|cartons?|bouteilles?|paquets?|pieces?|kg|litres?)?\s*(?:de\s+|d')?([a-z0-9\s-]{2,40}?)\s+(?:me\s+)?reste|stock\s+(?:de\s+|du\s+)?([a-z0-9\s-]{2,40}))/,
  );
  if (stockAskMatch) {
    const prod = (stockAskMatch[1] || stockAskMatch[2] || "").replace(/\?+$/, "").trim();
    if (prod) {
      return { intent: "query_stock", productName: prod, confidence: 0.94, source: "deterministic" };
    }
  }

  const empMatch = flat.match(
    /combien\s+([a-z0-9-]{2,30})\s+(?:a-t-il|a t il|a)\s+vendu/,
  );
  if (empMatch) {
    return {
      intent: "query_employee_perf",
      employeeQuery: empMatch[1].trim(),
      period: detectPeriod(flat),
      confidence: 0.95,
      source: "deterministic",
    };
  }
  if (flat.includes("quel vendeur") || flat.includes("meilleur vendeur")) {
    return { intent: "query_employee_perf", period: detectPeriod(flat), confidence: 0.94, source: "deterministic" };
  }

  const debtAskMatch = flat.match(/combien\s+(?:le client\s+)?([a-z0-9\s-]{2,30}?)\s+me\s+doit/);
  if (debtAskMatch) {
    return {
      intent: "query_debtors",
      customerName: debtAskMatch[1].trim(),
      confidence: 0.95,
      source: "deterministic",
    };
  }
  if (
    flat === "mes dettes" ||
    flat === "creances" ||
    flat.includes("quels clients me doivent") ||
    flat.includes("qui me doit") ||
    flat.includes("clients debiteurs")
  ) {
    return { intent: "query_debtors", confidence: 0.96, source: "deterministic" };
  }

  if (
    flat.includes("combien ai-je depense") ||
    flat.includes("mes depenses") ||
    flat.includes("total des depenses")
  ) {
    return {
      intent: "query_expenses",
      period: detectPeriod(flat),
      confidence: 0.95,
      source: "deterministic",
    };
  }

  if (
    flat === "mon bilan" ||
    flat === "mes performances" ||
    flat === "performances" ||
    flat.includes("fais-moi le bilan") ||
    flat.includes("fais moi le bilan") ||
    flat.includes("combien ai-je vendu") ||
    flat.includes("quel est mon benefice") ||
    flat.includes("quelle boutique fonctionne") ||
    flat.includes("bilan consolide") ||
    flat.includes("rapport journalier") ||
    flat.includes("resume du jour") ||
    flat.includes("toutes mes boutiques")
  ) {
    const consolidated =
      flat.includes("toutes") ||
      flat.includes("global") ||
      flat.includes("consolide") ||
      flat.includes("quelle boutique") ||
      flat.includes("compar");
    return {
      intent: "query_report",
      period: flat.includes("quelle boutique") ? "month" : detectPeriod(flat),
      consolidated,
      confidence: 0.95,
      source: "deterministic",
    };
  }

  // ---- 4. Transfert entre points de vente ----
  const transferMatch = flat.match(
    new RegExp(
      `transfere[rz]?\\s+(${NUMBER_WORD_REGEX})\\s+(?:(sacs?|cartons?|bouteilles?|paquets?|pieces?|kg|litres?)\\s+(?:de\\s+|d')?)?(.+?)\\s+(?:de|depuis)\\s+(?:ma boutique\\s+|boutique\\s+)?(.+?)\\s+(?:vers|a)\\s+(?:ma boutique\\s+|boutique\\s+)?(.+)$`,
    ),
  );
  if (transferMatch) {
    const qty = parseFrenchNumber(transferMatch[1]);
    if (qty !== null && qty > 0) {
      return {
        intent: "transfer_stock",
        quantity: qty,
        unit: transferMatch[2] ? normalizeUnitName(transferMatch[2]) : "pièce",
        productName: transferMatch[3].trim(),
        fromStoreName: transferMatch[4].trim(),
        toStoreName: transferMatch[5].trim(),
        confidence: 0.95,
        source: "deterministic",
      };
    }
  }
  const transferShortMatch = flat.match(
    new RegExp(
      `transfere[rz]?\\s+(${NUMBER_WORD_REGEX})\\s+(?:(${UNIT_WORDS_RE})\\s+(?:de\\s+|d')?)?(.+?)\\s+(?:vers|a)\\s+(?:ma boutique\\s+|boutique\\s+)?(.+)$`,
    ),
  );
  if (transferShortMatch) {
    const qty = parseFrenchNumber(transferShortMatch[1]);
    if (qty !== null && qty > 0) {
      return {
        intent: "transfer_stock",
        quantity: qty,
        unit: transferShortMatch[2] ? normalizeUnitName(transferShortMatch[2]) : "pièce",
        productName: transferShortMatch[3].trim(),
        toStoreName: transferShortMatch[4].trim(),
        confidence: 0.93,
        source: "deterministic",
      };
    }
  }

  // ---- 5. Retrait personnel / caisse ----
  if (
    (flat.includes("retire") || flat.includes("sorti") || flat.includes("retrait")) &&
    (flat.includes("caisse") || flat.includes("personnel") || flat.includes("pour moi") || flat.includes("vendeur"))
  ) {
    const numMatch = flat.match(new RegExp(`(${NUMBER_WORD_REGEX})`));
    const amount = numMatch ? parseFrenchNumber(numMatch[1]) ?? undefined : undefined;
    return {
      intent: "owner_withdrawal",
      amount,
      reason: text,
      paymentMethod: detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined,
      confidence: amount ? 0.93 : 0.78,
      source: "deterministic",
    };
  }

  // ---- 6. Règlement d'une dette client / entrée d'argent ----
  const debtPayMatch = flat.match(
    new RegExp(
      `(?:le client\\s+)?([a-z0-9-]{2,30})\\s+(?:vient de me donner|m'a donne|ma donne|m'a paye|ma paye|m'a envoye|ma envoye|m'a rembourse|ma rembourse|m'a regle|ma regle|a paye|a regle|a rembourse|a envoye)\\s+(${NUMBER_WORD_REGEX})`,
    ),
  );
  const looksLikeSaleOrExpense =
    flat.includes("vendu") ||
    flat.includes("vente") ||
    flat.includes("achete") ||
    flat.includes("depense") ||
    flat.includes("fournisseur");
  if (
    debtPayMatch &&
    !looksLikeSaleOrExpense &&
    !["j", "je", "on", "nous", "il", "elle", "ca"].includes(debtPayMatch[1])
  ) {
    const amount = parseFrenchNumber(debtPayMatch[2]) ?? undefined;
    return {
      intent: "debt_payment",
      customerName: debtPayMatch[1].trim(),
      amount,
      paymentMethod: (detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined) ?? "cash",
      confidence: 0.95,
      source: "deterministic",
    };
  }

  // Client me doit encore X francs
  const custDebtMatch = flat.match(
    new RegExp(`(?:le client\\s+)?([a-z0-9-]{2,30})\\s+me doit(?:\\s+encore)?\\s+(${NUMBER_WORD_REGEX})`),
  );
  if (custDebtMatch) {
    const amount = parseFrenchNumber(custDebtMatch[2]);
    if (amount && amount > 0) {
      return {
        intent: "record_customer_debt",
        customerName: custDebtMatch[1].trim(),
        amount,
        confidence: 0.94,
        source: "deterministic",
      };
    }
  }

  // Entrée d'argent fournisseur / diverse (« J'ai reçu 100 000 francs de mon fournisseur »)
  if (
    flat.startsWith("j'ai recu") ||
    flat.startsWith("jai recu") ||
    flat.startsWith("on m'a donne") ||
    flat.startsWith("on ma donne")
  ) {
    const numMatch = flat.match(new RegExp(`(${NUMBER_WORD_REGEX})`));
    const amount = numMatch ? parseFrenchNumber(numMatch[1]) ?? undefined : undefined;
    const fromMatch = flat.match(/(?:de|par)\s+(?:mon\s+|le\s+|client\s+)?([a-z0-9\s-]{2,40})$/);
    const party = fromMatch ? fromMatch[1].trim() : undefined;
    if (party && !party.includes("fournisseur")) {
      return {
        intent: "debt_payment",
        customerName: party,
        amount,
        paymentMethod: (detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined) ?? "cash",
        confidence: 0.85,
        source: "deterministic",
      };
    }
    return {
      intent: "cash_in",
      amount,
      sourceParty: party,
      description: text,
      paymentMethod: (detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined) ?? "cash",
      confidence: 0.88,
      source: "deterministic",
    };
  }

  // ---- 6b. Règlement fournisseur ----
  if (flat.includes("fournisseur")) {
    const supMatch = flat.match(
      new RegExp(
        `(?:j'ai\\s+|jai\\s+)?(?:paye|regle|verse|rembourse|envoye)\\s+(${NUMBER_WORD_REGEX})\\s*(?:fcfa|xaf|francs?|cfa|f)?\\s+(?:a|au|aux|chez)\\s+(?:mon\\s+|le\\s+|notre\\s+)?(?:fournisseur\\s+)?([a-z0-9][a-z0-9\\s-]{1,40}?)(?:\\s+(?:en|par|via|avec)\\s+.+)?$`,
      ),
    );
    const supMatch2 = flat.match(
      new RegExp(
        `(?:paye|regle|reglement|paiement)\\s+(?:du\\s+|de\\s+|le\\s+)?(?:fournisseur\\s+)([a-z0-9][a-z0-9\\s-]{1,40}?)\\s*:?\\s+(${NUMBER_WORD_REGEX})`,
      ),
    );
    const supName = supMatch?.[2] ?? supMatch2?.[1];
    const supAmount = parseFrenchNumber(supMatch?.[1] ?? supMatch2?.[2] ?? "");
    if (supName && supAmount && supAmount > 0 && !flat.includes("achete")) {
      return {
        intent: "supplier_payment",
        supplierName: supName.replace(/^fournisseur\s+/, "").trim(),
        amount: supAmount,
        paymentMethod: (detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined) ?? "cash",
        confidence: 0.93,
        source: "deterministic",
      };
    }
  }

  // ---- 7. Dépense professionnelle ----
  const EXPENSE_WORDS =
    "transport|loyer|electricite|courant|eau|internet|forfait|salaire|taxi|moto|carburant|essence|gasoil|repas|nourriture|reparation|emballage|licence|patente|taxe|impot|publicite|telephone|credit telephonique";
  const terseExpense =
    flat.match(new RegExp(`^(${NUMBER_WORD_REGEX})\\s*(?:fcfa|xaf|francs?|cfa|f)?\\s+(?:de\\s+|pour\\s+|en\\s+)?(?:${EXPENSE_WORDS})\\b`)) ??
    flat.match(new RegExp(`^(?:${EXPENSE_WORDS})\\s*:?\\s+(${NUMBER_WORD_REGEX})\\s*(?:fcfa|xaf|francs?|cfa|f)?$`));
  if (terseExpense) {
    const amount = parseFrenchNumber(terseExpense[1]) ?? undefined;
    if (amount && amount > 0) {
      return {
        intent: "create_expense",
        amount,
        categoryName: inferExpenseCategoryName(text),
        description: text,
        paymentMethod: detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined,
        confidence: 0.92,
        source: "deterministic",
      };
    }
  }
  if (
    flat.includes("depense") ||
    flat.includes("j'ai paye") ||
    flat.includes("jai paye") ||
    flat.startsWith("paye ") ||
    flat.includes("pour le transport") ||
    flat.includes("pour l'electricite") ||
    flat.includes("pour le loyer")
  ) {
    const numMatch = flat.match(new RegExp(`(${NUMBER_WORD_REGEX})`));
    const amount = numMatch ? parseFrenchNumber(numMatch[1]) ?? undefined : undefined;
    const cat = inferExpenseCategoryName(text);
    return {
      intent: "create_expense",
      amount,
      categoryName: cat,
      description: text,
      paymentMethod: detectPaymentMethod(flat) as "cash" | "mobile_money" | "bank" | undefined,
      confidence: amount ? 0.93 : 0.78,
      source: "deterministic",
    };
  }

  // ---- 8. Achat / approvisionnement ----
  if (
    flat.includes("achete") ||
    /^achat\b/.test(flat) ||
    flat.includes("viens d'acheter") ||
    flat.includes("viens d acheter") ||
    flat.includes("approvisionnement") ||
    flat.includes("stock recu") ||
    flat.includes("commande fournisseur")
  ) {
    let supplierName: string | undefined;
    const supMatch = flat.match(
      new RegExp(`chez\\s+(.+?)(?:$|,|\\s+avec|\\s+(?:a|au prix de|pour)\\s+${NUMBER_WORD_REGEX}|\\s+(?:en|par)\\s+(?:espece|cash|momo|mobile|credit|banque))`),
    );
    if (supMatch) supplierName = supMatch[1].trim();

    let transportFee: number | undefined;
    const trfMatch = flat.match(new RegExp(`(?:transport|livraison)\\s+(?:de\\s+)?(${NUMBER_WORD_REGEX})`));
    if (trfMatch) transportFee = parseFrenchNumber(trfMatch[1]) ?? undefined;

    const cleanClause = text
      .replace(new RegExp(`\\bchez\\s+.+?(?=\\s+(?:a|au prix de|pour)\\s+${NUMBER_WORD_REGEX}|$|,|\\s+avec)`, "i"), "")
      .replace(/avec\s+.*transport.*$/i, "")
      .replace(/\s+(?:en|par|via)\s+(?:esp[eè]ces?|cash|mobile\s+money|momo|orange\s+money|mtn\s+money|[aà]\s+cr[eé]dit|cr[eé]dit|banque|om)\b.*$/i, "")
      .trim();
    const item = parseSingleItemClause(cleanClause);
    if (item) {
      return {
        intent: "create_purchase",
        items: [
          {
            productName: item.productName,
            quantity: item.quantity,
            unit: item.unit,
            unitCost: item.unitPrice,
          },
        ],
        supplierName,
        transportFee,
        paymentMethod: detectPaymentMethod(flat),
        confidence: 0.92,
        source: "deterministic",
      };
    }
  }

  // ---- 9. Vente (multi-produits, paiement partiel / mixte, crédit) ----
  if (
    flat.includes("vendu") ||
    flat.includes("viens de vendre") ||
    flat.includes("vient de vendre") ||
    flat.startsWith("vente de") ||
    /^vente\s+\d/.test(flat) ||
    flat.startsWith("je vends ") ||
    flat.includes("client a pris")
  ) {
    // Paiement partiel explicite : "m'a donné 10 mille et doit encore 14 mille"
    let payments: Array<{ method: PaymentMethodKind; amount?: number }> = [];
    let mainPart = text;

    const splitPaidCredit = flat.match(
      new RegExp(
        `(?:m'a donne|ma donne|paye|donne)\\s+(${NUMBER_WORD_REGEX}).*?(?:doit encore|reste)\\s+(${NUMBER_WORD_REGEX})`,
      ),
    );
    if (splitPaidCredit) {
      const paidAmt = parseFrenchNumber(splitPaidCredit[1]);
      const creditAmt = parseFrenchNumber(splitPaidCredit[2]);
      if (paidAmt !== null && creditAmt !== null) {
        payments = [
          { method: detectPaymentMethod(flat) === "mobile_money" ? "mobile_money" : "cash", amount: paidAmt },
          { method: "credit", amount: creditAmt },
        ];
        mainPart = text.split(",")[0];
      }
    } else {
      const detectedMethod = detectPaymentMethod(flat);
      if (detectedMethod) {
        payments = [{ method: detectedMethod }];
      }
    }

    let customerName: string | undefined;
    const custMatch = flat.match(/(?:au client|pour le client|client|a credit a|a credit pour)\s+([a-z0-9-]{2,25})(?:\s|$|,)/);
    if (custMatch && !["a", "m", "ma", "me", "qui", "cash", "momo", "credit", "espece", "especes"].includes(custMatch[1])) {
      customerName = custMatch[1].trim();
    }

    const cleanedSale = mainPart
      .replace(
        /^(?:je viens de vendre|viens de vendre|vient de vendre|on vient de vendre|on a vendu|nous avons vendu|je vends|j'ai vendu|jai vendu|vente de|vente|le client a pris)\s+/i,
        "",
      )
      .replace(/\s+(?:au client|pour le client)\s+[a-z0-9À-ÿ-]+.*$/i, "")
      .replace(/\s+(?:en|par|via)?\s*(?:esp[eè]ces?|cash|mobile\s+money|momo|orange\s+money|mtn\s+money|[aà]\s+cr[eé]dit|banque|\bom\b)(?:\s+(?:a|pour)\s+[a-z0-9À-ÿ-]+)?\s*$/i, "")
      .trim();

    const itemClauses = cleanedSale
      .split(/\s+et\s+/i)
      .map((c) => c.trim())
      .filter(Boolean);

    const parsedItems: ParsedCommerceIntent extends { intent: "create_sale" } ? never : Array<{
      productName: string;
      quantity: number;
      unit: string;
      unitPrice?: number;
    }> = [];

    for (const clause of itemClauses) {
      const parsed = parseSingleItemClause(clause);
      if (parsed) parsedItems.push(parsed);
    }

    if (parsedItems.length > 0) {
      return {
        intent: "create_sale",
        items: parsedItems,
        payments,
        customerName,
        confidence: 0.92,
        source: "deterministic",
      };
    }
  }

  return null;
}

const aiIntentSchema = z.object({
  intent: z.enum([
    "show_commerce_menu",
    "switch_store",
    "manage_subscription",
    "create_sale",
    "create_purchase",
    "create_expense",
    "owner_withdrawal",
    "cash_in",
    "debt_payment",
    "supplier_payment",
    "record_customer_debt",
    "transfer_stock",
    "add_stock",
    "adjust_stock",
    "query_stock",
    "query_low_stock",
    "query_cash",
    "query_report",
    "query_expenses",
    "query_debtors",
    "query_top_products",
    "query_profitable_products",
    "query_employee_perf",
    "query_insights",
    "query_forecast",
    "export_pdf",
    "export_excel",
    "cancel_last_sale",
    "answer_pending",
    "unknown",
  ]),
  stockMode: z.enum(["set", "remove", "add"]).optional(),
  confidence: z.number().min(0).max(1).default(0.7),
  uncertain_number: z.boolean().optional(),
  clarification_prompt: z.string().optional(),
  items: z
    .array(
      z.object({
        productName: z.string(),
        quantity: z.number(),
        unit: z.string().default("pièce"),
        unitPrice: z.number().optional(),
        unitCost: z.number().optional(),
      }),
    )
    .optional(),
  payments: z
    .array(
      z.object({
        method: z.enum(["cash", "mobile_money", "bank", "credit"]),
        amount: z.number().optional(),
      }),
    )
    .optional(),
  amount: z.number().optional(),
  transportFee: z.number().optional(),
  customerName: z.string().optional(),
  supplierName: z.string().optional(),
  categoryName: z.string().optional(),
  description: z.string().optional(),
  productName: z.string().optional(),
  fromStoreName: z.string().optional(),
  toStoreName: z.string().optional(),
  targetStoreName: z.string().optional(),
  employeeQuery: z.string().optional(),
  period: z.enum(["today", "week", "month", "all"]).optional(),
  consolidated: z.boolean().optional(),
  exportKind: z.enum(["sales", "inventory", "debtors", "expenses", "accounting", "all"]).optional(),
});

function estimateDeepSeekCostUsd(promptTokens: number, completionTokens: number): number {
  // Tarif indicatif DeepSeek-chat : $0.27/M input, $1.10/M output
  return Math.round(((promptTokens * 0.27 + completionTokens * 1.1) / 1_000_000) * 1_000_000) / 1_000_000;
}

export async function interpretCommerceMessage(params: {
  userId: string;
  businessId?: string;
  storeId?: string;
  storeName?: string;
  role: ComRole;
  text: string;
  products: Array<{ name: string; baseUnit: string; sellPrice: number }>;
  customers?: string[];
  suppliers?: string[];
  pendingContext?: {
    kind: string;
    awaitingField?: string;
    questionSummary?: string;
  };
}): Promise<ParsedCommerceIntent> {
  const config = await getCommerceAiConfig();

  if (config.enableDeterministicFastPath) {
    const fast = tryDeterministicParse(params.text);
    // Quand une question est en attente, on ne court-circuite DeepSeek que
    // sur une nouvelle commande/action explicite à forte confiance (>= 0.88).
    const allowFast =
      fast !== null &&
      (!params.pendingContext || (fast.confidence >= 0.88 && fast.intent !== "unknown"));
    if (allowFast) {
      await db.comAiInteraction
        .create({
          data: {
            userId: params.userId,
            businessId: params.businessId ?? null,
            storeId: params.storeId ?? null,
            provider: "deterministic",
            model: "rules-v1",
            intent: fast.intent,
            confidence: fast.confidence,
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
            latencyMs: 1,
            success: true,
            inputPreview: params.text.slice(0, 120),
          },
        })
        .catch(() => undefined);
      return fast;
    }
  }

  // Si aucune clé IA externe ni environnement IA actif, repli propre sans crash
  const productSummary = params.products
    .slice(0, config.maxContextProducts)
    .map((p) => `${p.name} (${p.baseUnit}, ${p.sellPrice})`)
    .join(" ; ");

  const pendingInstruction = params.pendingContext
    ? [
        `CONTEXTE CONVERSATIONNEL ACTIF : l'assistant attend actuellement la réponse à : "${params.pendingContext.questionSummary ?? params.pendingContext.kind}" (opération=${params.pendingContext.kind}, champ=${params.pendingContext.awaitingField ?? "libre"}).`,
        "Analyse d'abord si le message de l'utilisateur répond à cette question en attente (ex: un nom de client/produit, un montant simple, oui/non, un moyen de paiement) -> dans ce cas retourne EXCLUSIVEMENT { \"intent\": \"answer_pending\", \"confidence\": 0.95 }.",
        "Si au contraire l'utilisateur change d'avis, ignore la question ou formule une NOUVELLE demande/action commerciale (ex: nouvelle vente, dépense, achat, bilan, stock, dette, retrait, menu), extrais cette NOUVELLE intention complète en JSON.",
      ].join("\n")
    : "";

  const system = [
    "Tu es l'analyseur d'intentions commerciales d'un assistant WhatsApp pour commerçants africains (devise par défaut XAF / FCFA).",
    "Transforme le message naturel (français courant, abréviations, camerounismes ou anglais) en JSON STRICT sans aucun texte autour.",
    "Ne devine JAMAIS un chiffre incertain : si un montant ou une quantité semble ambiguë, mets uncertain_number: true et pose une clarification_prompt courte.",
    "N'exécute rien : structure uniquement l'intention.",
    `Rôle de l'utilisateur : ${params.role}. Boutique active : ${params.storeName ?? "Principale"}.`,
    pendingInstruction,
    productSummary ? `Produits connus (nom, unité, prix vente) : ${productSummary}` : "",
    params.customers?.length ? `Clients connus : ${params.customers.slice(0, 20).join(", ")}` : "",
    params.suppliers?.length ? `Fournisseurs connus : ${params.suppliers.slice(0, 15).join(", ")}` : "",
    `Intents autorisés : show_commerce_menu, switch_store, manage_subscription, create_sale, create_purchase, create_expense, owner_withdrawal, cash_in, debt_payment, supplier_payment, record_customer_debt, transfer_stock, add_stock (entrée de stock: items[]), adjust_stock (inventaire/casse: items[0] + stockMode set|remove|add), query_stock, query_low_stock, query_cash, query_report, query_expenses, query_debtors, query_top_products, query_profitable_products, query_employee_perf, query_insights, query_forecast, export_pdf, export_excel, cancel_last_sale${params.pendingContext ? ", answer_pending" : ""}, unknown.`,
  ]
    .filter(Boolean)
    .join("\n");

  const startedAt = Date.now();
  try {
    const meta = await relayCompleteWithMeta(system, params.text.slice(0, 1500), {
      modelOverride: config.deepseekModel,
      jsonMode: true,
      temperature: 0.1,
    });
    const cleaned = meta.text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const jsonSlice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    const rawObj = JSON.parse(jsonSlice) as unknown;
    const parsed = aiIntentSchema.parse(rawObj);

    await db.comAiInteraction
      .create({
        data: {
          userId: params.userId,
          businessId: params.businessId ?? null,
          storeId: params.storeId ?? null,
          provider: meta.provider,
          model: meta.model,
          intent: parsed.intent,
          confidence: parsed.confidence,
          promptTokens: meta.promptTokens,
          completionTokens: meta.completionTokens,
          estimatedCostUsd: estimateDeepSeekCostUsd(meta.promptTokens, meta.completionTokens),
          latencyMs: meta.durationMs,
          success: parsed.confidence >= config.confidenceThreshold && parsed.intent !== "unknown",
          inputPreview: params.text.slice(0, 120),
        },
      })
      .catch(() => undefined);

    if (parsed.uncertain_number || parsed.confidence < config.confidenceThreshold) {
      return {
        intent: "unknown",
        confidence: parsed.confidence,
        source: "ai",
        clarificationPrompt:
          parsed.clarification_prompt ||
          "Je veux être sûr des chiffres avant d'enregistrer. Pouvez-vous préciser le produit, la quantité ou le montant exact ?",
      };
    }

    switch (parsed.intent) {
      case "create_sale":
        return {
          intent: "create_sale",
          confidence: parsed.confidence,
          source: "ai",
          items: (parsed.items ?? []).map((i) => ({
            productName: i.productName,
            quantity: i.quantity,
            unit: i.unit || "pièce",
            unitPrice: i.unitPrice,
          })),
          payments: parsed.payments ?? [],
          customerName: parsed.customerName,
          uncertainNumber: parsed.uncertain_number,
        };
      case "create_purchase":
        return {
          intent: "create_purchase",
          confidence: parsed.confidence,
          source: "ai",
          items: (parsed.items ?? []).map((i) => ({
            productName: i.productName,
            quantity: i.quantity,
            unit: i.unit || "pièce",
            unitCost: i.unitCost,
          })),
          supplierName: parsed.supplierName,
          transportFee: parsed.transportFee,
          paymentMethod: parsed.payments?.[0]?.method,
          paidAmount: parsed.payments?.[0]?.amount,
        };
      case "add_stock":
        return {
          intent: "add_stock",
          confidence: parsed.confidence,
          source: "ai",
          items: (parsed.items ?? []).map((i) => ({
            productName: i.productName,
            quantity: i.quantity,
            unit: i.unit || "pièce",
            unitCost: i.unitCost,
          })),
        };
      case "adjust_stock": {
        const first = parsed.items?.[0];
        return {
          intent: "adjust_stock",
          confidence: parsed.confidence,
          source: "ai",
          productName: first?.productName ?? parsed.productName ?? "",
          quantity: first?.quantity ?? parsed.amount ?? 0,
          unit: first?.unit,
          mode: parsed.stockMode ?? "set",
          reason: parsed.description,
        };
      }
      case "create_expense":
        return {
          intent: "create_expense",
          confidence: parsed.confidence,
          source: "ai",
          amount: parsed.amount,
          categoryName: parsed.categoryName || inferExpenseCategoryName(params.text),
          description: parsed.description || params.text,
          paymentMethod: (parsed.payments?.[0]?.method as "cash" | "mobile_money" | "bank" | undefined),
        };
      case "owner_withdrawal":
        return {
          intent: "owner_withdrawal",
          confidence: parsed.confidence,
          source: "ai",
          amount: parsed.amount,
          reason: parsed.description || params.text,
          paymentMethod: (parsed.payments?.[0]?.method as "cash" | "mobile_money" | "bank" | undefined),
        };
      case "debt_payment":
        return {
          intent: "debt_payment",
          confidence: parsed.confidence,
          source: "ai",
          customerName: parsed.customerName,
          amount: parsed.amount,
          paymentMethod: (parsed.payments?.[0]?.method as "cash" | "mobile_money" | "bank" | undefined),
        };
      case "transfer_stock":
        return {
          intent: "transfer_stock",
          confidence: parsed.confidence,
          source: "ai",
          productName: parsed.productName || parsed.items?.[0]?.productName,
          quantity: parsed.items?.[0]?.quantity ?? parsed.amount,
          unit: parsed.items?.[0]?.unit,
          fromStoreName: parsed.fromStoreName,
          toStoreName: parsed.toStoreName,
        };
      case "query_report":
        return {
          intent: "query_report",
          confidence: parsed.confidence,
          source: "ai",
          period: parsed.period ?? "today",
          consolidated: parsed.consolidated,
        };
      case "query_stock":
        return {
          intent: "query_stock",
          confidence: parsed.confidence,
          source: "ai",
          productName: parsed.productName,
        };
      case "query_debtors":
        return {
          intent: "query_debtors",
          confidence: parsed.confidence,
          source: "ai",
          customerName: parsed.customerName,
        };
      case "query_employee_perf":
        return {
          intent: "query_employee_perf",
          confidence: parsed.confidence,
          source: "ai",
          employeeQuery: parsed.employeeQuery,
          period: parsed.period ?? "today",
        };
      case "export_pdf":
        return { intent: "export_pdf", confidence: parsed.confidence, source: "ai", period: parsed.period ?? "month" };
      case "export_excel":
        return {
          intent: "export_excel",
          confidence: parsed.confidence,
          source: "ai",
          exportKind: parsed.exportKind ?? "all",
        };
      default:
        return { intent: parsed.intent, confidence: parsed.confidence, source: "ai" } as ParsedCommerceIntent;
    }
  } catch (error) {
    await db.comAiInteraction
      .create({
        data: {
          userId: params.userId,
          businessId: params.businessId ?? null,
          storeId: params.storeId ?? null,
          provider: "deepseek",
          model: config.deepseekModel,
          intent: "unknown",
          confidence: 0,
          latencyMs: Date.now() - startedAt,
          success: false,
          errorDetail: (error instanceof Error ? error.message : String(error)).slice(0, 200),
          inputPreview: params.text.slice(0, 120),
        },
      })
      .catch(() => undefined);

    return {
      intent: "unknown",
      confidence: 0,
      source: "deterministic",
      clarificationPrompt: undefined,
    };
  }
}

export interface CatalogExtractItem {
  name: string;
  costPrice: number | null;
  sellPrice: number;
  initialStock: number | null;
  unit: string;
  category?: string;
}

/**
 * Extrait un catalogue produits depuis du texte, une photo ou un PDF (Onboarding Étape 3).
 */
export async function extractCatalogItems(input: {
  text?: string;
  imageBase64?: string;
  imageMime?: string;
  documentBase64?: string;
}): Promise<CatalogExtractItem[]> {
  let rawText = input.text?.trim() ?? "";

  if (input.documentBase64) {
    try {
      const pdfBytes = Buffer.from(input.documentBase64, "base64");
      const extracted = await extractPdfText(pdfBytes);
      if (extracted) rawText = extracted;
    } catch {
      // Ignore pdf error
    }
  }

  // Parsing déterministe rapide ligne par ligne si texte structuré (« Riz 18000 10 sac » ou « Savon : achat 500, vente 750, stock 20 »)
  if (rawText && !input.imageBase64) {
    const lines = rawText
      .split(/[\n;]+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 3);
    const simpleItems: CatalogExtractItem[] = [];
    for (const line of lines) {
      const m = line.match(
        /^([a-zA-ZÀ-ÿ0-9\s'’-]{2,60}?)\s*[:-]?\s*(?:vente\s*)?(\d[\d\s]{1,9})(?:\s*(?:fcfa|f|xaf))?(?:\s*[,/-]\s*(?:achat\s*)?(\d[\d\s]{1,9}))?(?:\s*[,/-]\s*(?:stock\s*)?(\d+))?(?:\s+([a-zA-ZÀ-ÿ]{2,20}))?$/i,
      );
      if (m) {
        const p1 = Number(m[2].replace(/\s+/g, ""));
        const p2 = m[3] ? Number(m[3].replace(/\s+/g, "")) : null;
        const qty = m[4] ? Number(m[4]) : null;
        if (Number.isFinite(p1) && p1 > 0) {
          simpleItems.push({
            name: sanitizeText(m[1], 80),
            sellPrice: p2 !== null && p2 > p1 ? p2 : p1,
            costPrice: p2 !== null && p2 < p1 ? p2 : null,
            initialStock: qty,
            unit: m[5] ? normalizeUnitName(m[5]) : "pièce",
          });
        }
      }
    }
    if (simpleItems.length > 0 && simpleItems.length >= lines.length * 0.6) {
      return simpleItems.slice(0, 40);
    }
  }

  const prompt =
    'Extrait tous les produits de ce document/message en JSON strict au format : {"items":[{"name":"Nom","costPrice":null,"sellPrice":1000,"initialStock":null,"unit":"pièce","category":"Général"}]}. N\'invente aucun prix ni quantité : mets null si inconnu.';

  try {
    let rawJson = "";
    if (input.imageBase64) {
      rawJson = await relayVision(
        "Tu extrais des catalogues produits depuis des photos de listes ou factures.",
        prompt,
        input.imageBase64,
        input.imageMime || "image/jpeg",
      );
    } else if (rawText) {
      const meta = await relayCompleteWithMeta(
        "Tu extrais des produits commerciaux en JSON structuré.",
        `${prompt}\n\nTexte :\n${rawText.slice(0, 3500)}`,
        { jsonMode: true, temperature: 0.1 },
      );
      rawJson = meta.text;
    } else {
      return [];
    }

    const cleaned = rawJson.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end <= start) return [];
    const obj = JSON.parse(cleaned.slice(start, end + 1)) as { items?: unknown[] };
    if (!Array.isArray(obj.items)) return [];

    return obj.items
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object"))
      .map((it) => ({
        name: sanitizeText(String(it.name ?? ""), 80),
        costPrice: typeof it.costPrice === "number" && it.costPrice >= 0 ? it.costPrice : null,
        sellPrice: typeof it.sellPrice === "number" && it.sellPrice >= 0 ? it.sellPrice : 0,
        initialStock: typeof it.initialStock === "number" && it.initialStock >= 0 ? it.initialStock : null,
        unit: typeof it.unit === "string" && it.unit ? normalizeUnitName(it.unit) : "pièce",
        category: typeof it.category === "string" ? sanitizeText(it.category, 60) : undefined,
      }))
      .filter((it) => it.name.length >= 2 && it.sellPrice >= 0)
      .slice(0, 40);
  } catch {
    return [];
  }
}
