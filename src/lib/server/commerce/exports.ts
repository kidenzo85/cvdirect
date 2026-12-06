// ============================================================
// Service n°2 — Exports PDF (reçus numériques, rapports financiers,
// inventaire, débiteurs) et classeurs Excel (.xlsx) avec tokens
// de téléchargement sécurisés.
// ============================================================

import { randomBytes } from "node:crypto";
import { PDFDocument, rgb } from "pdf-lib";
import { db } from "@/lib/server/db";
import { embedFonts, sanitizeText } from "@/lib/server/whatsapp/pdf";
import { getJournalReport, getTrialBalance } from "./accounting";
import { listDebtors } from "./customers";
import { assertStoreAccess, CommerceError } from "./permissions";
import { getConsolidatedReport, getStoreDashboardReport, type ReportPeriodKey } from "./reports";
import { assertCommerceEntitlement } from "./subscriptions";
import { ACCOUNTING_LEGAL_DISCLAIMER, formatMoney } from "./types";
import { buildXlsxBuffer, type XlsxSheet } from "./xlsx";

const EXPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EMERALD = rgb(5 / 255, 150 / 255, 105 / 255);
const DARK = rgb(17 / 255, 24 / 255, 39 / 255);
const MUTED = rgb(107 / 255, 114 / 255, 128 / 255);
const LIGHT_BG = rgb(243 / 255, 244 / 255, 246 / 255);

async function persistExportFile(params: {
  ownerId: string;
  businessId?: string;
  storeId?: string;
  kind: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}) {
  const token = randomBytes(20).toString("hex");
  const record = await db.comExportFile.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId ?? null,
      storeId: params.storeId ?? null,
      token,
      kind: params.kind,
      filename: params.filename,
      mimeType: params.mimeType,
      contentBase64: params.buffer.toString("base64"),
      expiresAt: new Date(Date.now() + EXPORT_TTL_MS),
    },
  });
  return {
    id: record.id,
    token: record.token,
    filename: record.filename,
    mimeType: record.mimeType,
    base64: record.contentBase64,
    downloadPath: `/api/commerce/exports/${record.token}`,
  };
}

export async function generateSaleReceiptPdf(userId: string, saleId: string) {
  const sale = await db.comSale.findUnique({
    where: { id: saleId },
    include: {
      business: true,
      store: true,
      customer: true,
      items: true,
      payments: true,
      seller: { select: { name: true } },
    },
  });
  if (!sale) throw new CommerceError(404, "SALE_NOT_FOUND", "Vente introuvable.");
  await assertStoreAccess(userId, sale.storeId, "canSell");

  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  const page = doc.addPage([420, 620]);
  const { height, width } = page.getSize();

  page.drawRectangle({ x: 0, y: height - 74, width, height: 74, color: EMERALD });
  page.drawText(sanitizeText(sale.business.name), {
    x: 24,
    y: height - 32,
    size: 16,
    font: fonts.sansBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(sanitizeText(`Point de vente : ${sale.store.name}`), {
    x: 24,
    y: height - 52,
    size: 10,
    font: fonts.sans,
    color: rgb(0.9, 0.98, 0.94),
  });

  let y = height - 102;
  page.drawText(`REÇU DE VENTE N° ${sale.receiptNumber}`, {
    x: 24,
    y,
    size: 12,
    font: fonts.sansBold,
    color: DARK,
  });
  y -= 18;
  page.drawText(
    `Date : ${sale.soldAt.toLocaleString("fr-FR")} · Vendeur : ${sanitizeText(sale.seller.name || "Équipe")}`,
    { x: 24, y, size: 9, font: fonts.sans, color: MUTED },
  );
  y -= 15;
  if (sale.customer) {
    page.drawText(`Client : ${sanitizeText(sale.customer.name)}`, {
      x: 24,
      y,
      size: 9.5,
      font: fonts.sansBold,
      color: DARK,
    });
    y -= 15;
  }

  y -= 8;
  page.drawRectangle({ x: 24, y: y - 4, width: width - 48, height: 20, color: LIGHT_BG });
  page.drawText("Article", { x: 30, y: y + 2, size: 9, font: fonts.sansBold, color: DARK });
  page.drawText("Qté", { x: 225, y: y + 2, size: 9, font: fonts.sansBold, color: DARK });
  page.drawText("Total", { x: 315, y: y + 2, size: 9, font: fonts.sansBold, color: DARK });
  y -= 22;

  for (const item of sale.items) {
    if (y < 110) break;
    page.drawText(sanitizeText(item.productName).slice(0, 32), {
      x: 30,
      y,
      size: 9.5,
      font: fonts.sans,
      color: DARK,
    });
    page.drawText(`${item.quantityInput} ${sanitizeText(item.unitInput).slice(0, 8)}`, {
      x: 215,
      y,
      size: 9,
      font: fonts.sans,
      color: DARK,
    });
    page.drawText(formatMoney(item.lineTotal, sale.currency), {
      x: 310,
      y,
      size: 9.5,
      font: fonts.sansBold,
      color: DARK,
    });
    y -= 17;
  }

  y -= 10;
  page.drawLine({ start: { x: 24, y }, end: { x: width - 24, y }, thickness: 0.7, color: MUTED });
  y -= 18;
  if (sale.discountAmount > 0) {
    page.drawText(`Remise : -${formatMoney(sale.discountAmount, sale.currency)}`, {
      x: 24,
      y,
      size: 9.5,
      font: fonts.sans,
      color: MUTED,
    });
    y -= 16;
  }
  page.drawText(`TOTAL : ${formatMoney(sale.totalAmount, sale.currency)}`, {
    x: 24,
    y,
    size: 13,
    font: fonts.sansBold,
    color: EMERALD,
  });
  y -= 18;
  page.drawText(`Encaissé : ${formatMoney(sale.paidAmount, sale.currency)}`, {
    x: 24,
    y,
    size: 10,
    font: fonts.sans,
    color: DARK,
  });
  y -= 15;
  if (sale.creditAmount > 0) {
    page.drawText(`Reste à payer (Crédit) : ${formatMoney(sale.creditAmount, sale.currency)}`, {
      x: 24,
      y,
      size: 10,
      font: fonts.sansBold,
      color: rgb(180 / 255, 83 / 255, 9 / 255),
    });
    y -= 15;
  }

  page.drawText("Merci pour votre confiance !", {
    x: 24,
    y: 36,
    size: 9.5,
    font: fonts.sansBold,
    color: EMERALD,
  });

  const bytes = Buffer.from(await doc.save());
  return persistExportFile({
    ownerId: sale.ownerId,
    businessId: sale.businessId,
    storeId: sale.storeId,
    kind: "pdf_receipt",
    filename: `Recu-${sale.receiptNumber}.pdf`,
    mimeType: "application/pdf",
    buffer: bytes,
  });
}

export async function generateFinancialReportPdf(
  userId: string,
  params: { storeId?: string; businessId?: string; period?: ReportPeriodKey },
) {
  let ownerId = userId;
  if (params.storeId) {
    const access = await assertStoreAccess(userId, params.storeId);
    if (!access.permissions.canViewProfits) {
      throw new CommerceError(403, "FORBIDDEN", "Rapport financier réservé au propriétaire.");
    }
    ownerId = access.ownerId;
  }
  await assertCommerceEntitlement(ownerId, "export");

  const period = params.period ?? "month";
  const report = params.storeId
    ? await getStoreDashboardReport(userId, params.storeId, period)
    : await getConsolidatedReport(ownerId, { businessId: params.businessId, period });

  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc);
  const page = doc.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();

  page.drawRectangle({ x: 0, y: height - 86, width, height: 86, color: EMERALD });
  page.drawText(
    report.scope === "store"
      ? `RAPPORT FINANCIER — ${sanitizeText(report.storeName)}`
      : `BILAN CONSOLIDÉ — TOUS VOS COMMERCES (${report.storesCount} boutiques)`,
    { x: 36, y: height - 38, size: 15, font: fonts.sansBold, color: rgb(1, 1, 1) },
  );
  page.drawText(`Période : ${report.periodLabel} · Généré le ${new Date().toLocaleDateString("fr-FR")}`, {
    x: 36,
    y: height - 60,
    size: 10,
    font: fonts.sans,
    color: rgb(0.92, 0.99, 0.95),
  });

  let y = height - 118;
  const rows: Array<[string, string]> = [
    ["Chiffre d'affaires (Ventes)", formatMoney(report.kpis.revenue, report.currency)],
    ["Coût des marchandises vendues", formatMoney(report.kpis.cogs, report.currency)],
    ["Marge brute", formatMoney(report.kpis.grossMargin, report.currency)],
    ["Dépenses professionnelles", formatMoney(report.kpis.expenses, report.currency)],
    ["Résultat net estimé (Bénéfice)", formatMoney(report.kpis.estimatedNetProfit, report.currency)],
    ["Sommes réellement encaissées", formatMoney(report.kpis.cashCollected, report.currency)],
    ["Trésorerie disponible (Caisses)", formatMoney(report.kpis.treasuryBalance, report.currency)],
    ["Valeur du stock disponible", formatMoney(report.kpis.stockValue, report.currency)],
    ["Créances clients à recouvrer", formatMoney(report.kpis.customerReceivables, report.currency)],
    ["Dettes fournisseurs à payer", formatMoney(report.kpis.supplierPayables, report.currency)],
    ["Retraits personnels exploitant", formatMoney(report.kpis.ownerWithdrawals, report.currency)],
  ];

  page.drawText("Indicateurs clés de gestion", {
    x: 36,
    y,
    size: 12,
    font: fonts.sansBold,
    color: DARK,
  });
  y -= 20;

  for (let i = 0; i < rows.length; i += 1) {
    const [label, val] = rows[i];
    if (i % 2 === 0) {
      page.drawRectangle({ x: 36, y: y - 5, width: width - 72, height: 20, color: LIGHT_BG });
    }
    page.drawText(label, { x: 44, y, size: 10, font: fonts.sans, color: DARK });
    page.drawText(val, { x: 375, y, size: 10, font: fonts.sansBold, color: DARK });
    y -= 22;
  }

  if (report.topProducts.length > 0) {
    y -= 14;
    page.drawText("Produits les plus vendus", {
      x: 36,
      y,
      size: 12,
      font: fonts.sansBold,
      color: DARK,
    });
    y -= 18;
    for (const p of report.topProducts) {
      page.drawText(
        `• ${sanitizeText(p.productName)} — ${p.quantityBase} unités — CA ${formatMoney(p.revenue, report.currency)}`,
        { x: 42, y, size: 9.5, font: fonts.sans, color: DARK },
      );
      y -= 16;
    }
  }

  if (report.scope === "consolidated" && report.storeBreakdowns.length > 1) {
    y -= 14;
    page.drawText("Comparatif par point de vente", {
      x: 36,
      y,
      size: 12,
      font: fonts.sansBold,
      color: DARK,
    });
    y -= 18;
    for (const st of report.storeBreakdowns) {
      if (y < 90) break;
      page.drawText(
        `• ${sanitizeText(st.storeName)} (${sanitizeText(st.businessName)}) : CA ${formatMoney(st.kpis.revenue, st.currency)} · Bénéfice ${formatMoney(st.kpis.estimatedNetProfit, st.currency)}`,
        { x: 42, y, size: 9.5, font: fonts.sans, color: DARK },
      );
      y -= 16;
    }
  }

  page.drawText(ACCOUNTING_LEGAL_DISCLAIMER.slice(0, 110), {
    x: 36,
    y: 44,
    size: 7.5,
    font: fonts.sans,
    color: MUTED,
  });
  page.drawText(ACCOUNTING_LEGAL_DISCLAIMER.slice(110), {
    x: 36,
    y: 33,
    size: 7.5,
    font: fonts.sans,
    color: MUTED,
  });

  const bytes = Buffer.from(await doc.save());
  return persistExportFile({
    ownerId,
    businessId: params.businessId,
    storeId: params.storeId,
    kind: "pdf_report",
    filename: `Bilan-Commercial-${new Date().toISOString().slice(0, 10)}.pdf`,
    mimeType: "application/pdf",
    buffer: bytes,
  });
}

export async function generateExcelExport(
  userId: string,
  params: {
    storeId?: string;
    businessId?: string;
    kind: "sales" | "inventory" | "debtors" | "expenses" | "accounting" | "all";
  },
) {
  let ownerId = userId;
  if (params.storeId) {
    const access = await assertStoreAccess(userId, params.storeId);
    if (!access.permissions.canViewProfits) {
      throw new CommerceError(403, "FORBIDDEN", "Export Excel réservé au propriétaire.");
    }
    ownerId = access.ownerId;
  }
  await assertCommerceEntitlement(ownerId, "export");

  const scopeWhere = {
    ownerId,
    ...(params.businessId ? { businessId: params.businessId } : {}),
    ...(params.storeId ? { storeId: params.storeId } : {}),
  };

  const sheets: XlsxSheet[] = [];

  if (params.kind === "sales" || params.kind === "all") {
    const sales = await db.comSale.findMany({
      where: scopeWhere,
      include: { store: { select: { name: true } }, customer: { select: { name: true } } },
      orderBy: { soldAt: "desc" },
      take: 500,
    });
    sheets.push({
      name: "Ventes",
      headers: ["Reçu", "Date", "Boutique", "Client", "Total", "Encaissé", "Crédit", "Marge brute", "Statut"],
      rows: sales.map((s) => [
        s.receiptNumber,
        s.soldAt.toISOString().slice(0, 16).replace("T", " "),
        s.store.name,
        s.customer?.name ?? "Comptoir",
        s.totalAmount,
        s.paidAmount,
        s.creditAmount,
        s.grossMarginAmount,
        s.status,
      ]),
    });
  }

  if (params.kind === "inventory" || params.kind === "all") {
    const products = await db.comProduct.findMany({
      where: { ...scopeWhere, isArchived: false },
      include: { inventory: true, store: { select: { name: true } } },
      orderBy: { name: "asc" },
    });
    sheets.push({
      name: "Inventaire",
      headers: ["Boutique", "Produit", "Unité", "Stock", "Seuil alerte", "Coût moyen", "Prix vente", "Valeur stock"],
      rows: products.map((p) => {
        const qty = p.inventory?.quantityBase;
        const avg = p.inventory?.avgUnitCost ?? 0;
        return [
          p.store.name,
          p.name,
          p.baseUnit,
          qty !== null && qty !== undefined ? qty : "Non renseigné",
          p.minStockThreshold,
          avg,
          p.sellPrice,
          qty !== null && qty !== undefined ? Math.round(qty * avg) : 0,
        ];
      }),
    });
  }

  if (params.kind === "debtors" || params.kind === "all") {
    const debtors = await listDebtors(ownerId, { storeId: params.storeId, ownerId });
    sheets.push({
      name: "Créances Clients",
      headers: ["Client", "Téléphone", "Boutique", "Créances ouvertes", "Montant dû", "Devise"],
      rows: debtors.map((d) => [
        d.customerName,
        d.phone,
        d.storeName,
        d.debtsCount,
        d.totalRemaining,
        d.currency,
      ]),
    });
  }

  if (params.kind === "expenses" || params.kind === "all") {
    const expenses = await db.comExpense.findMany({
      where: { ...scopeWhere, status: "completed" },
      include: { store: { select: { name: true } } },
      orderBy: { incurredAt: "desc" },
      take: 500,
    });
    sheets.push({
      name: "Dépenses",
      headers: ["Date", "Boutique", "Catégorie", "Description", "Mode paiement", "Montant", "Devise"],
      rows: expenses.map((e) => [
        e.incurredAt.toISOString().slice(0, 10),
        e.store.name,
        e.categoryName,
        e.description,
        e.paymentMethod,
        e.amount,
        e.currency,
      ]),
    });
  }

  if (params.kind === "accounting" || params.kind === "all") {
    const [trial, journals] = await Promise.all([
      getTrialBalance({ ownerId, businessId: params.businessId, storeId: params.storeId }),
      getJournalReport({ ownerId, businessId: params.businessId, storeId: params.storeId, limit: 200 }),
    ]);
    sheets.push({
      name: "Balance Comptable",
      headers: ["Compte", "Libellé", "Type", "Total Débit", "Total Crédit", "Solde Débiteur", "Solde Créditeur"],
      rows: trial.rows.map((r) => [
        r.accountCode,
        r.accountName,
        r.accountType,
        r.totalDebit,
        r.totalCredit,
        r.debitBalance,
        r.creditBalance,
      ]),
    });
    sheets.push({
      name: "Journal Écritures",
      headers: ["N° Écriture", "Date", "Journal", "Description", "Compte", "Débit", "Crédit"],
      rows: journals.flatMap((j) =>
        j.lines.map((l) => [
          j.entryNumber,
          j.entryDate.toISOString().slice(0, 10),
          j.journalType,
          j.description,
          `${l.accountCode} ${l.accountName}`,
          l.debit,
          l.credit,
        ]),
      ),
    });
  }

  const buffer = buildXlsxBuffer(sheets);
  return persistExportFile({
    ownerId,
    businessId: params.businessId,
    storeId: params.storeId,
    kind: `xlsx_${params.kind}`,
    filename: `Export-Gestion-${params.kind}-${new Date().toISOString().slice(0, 10)}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });
}
