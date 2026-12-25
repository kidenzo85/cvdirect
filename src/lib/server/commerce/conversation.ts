// ============================================================
// Service n°2 — Moteur conversationnel WhatsApp (Gestion commerciale)
// Priorité UX :
//   - Une question à la fois, phrases courtes, zéro jargon comptable
//   - Texte libre ET messages vocaux (transcrits en amont)
//   - Récapitulatifs clairs et confirmation avant écriture sensible
//   - Isolation stricte par rôle (Mode vendeur intelligent)
// ============================================================

import { randomUUID } from "node:crypto";
import { db } from "@/lib/server/db";
import type { WOutMessage } from "@/lib/server/whatsapp/messages";
import { canonWaPhoneDigits } from "@/lib/server/whatsapp/phones";
import { getBalanceSheet, getIncomeStatement, getTrialBalance } from "./accounting";
import {
  extractCatalogItems,
  interpretCommerceMessage,
  type ParsedCommerceIntent,
} from "./ai-parser";
import { createBusinessWithStore, createStore, switchActiveStore } from "./bootstrap";
import {
  closeCashSession,
  getCashSummary,
  initializeRegisterBalance,
  openCashSession,
} from "./cash";
import {
  buildDebtReminderText,
  createCustomerWithOptionalDebt,
  getCustomerDebtSummary,
  listDebtors,
  recordDebtPayment,
} from "./customers";
import {
  getEmployeePerformance,
  inviteEmployee,
  listEmployees,
} from "./employees";
import { createExpense, recordOwnerWithdrawal } from "./expenses";
import {
  generateExcelExport,
  generateFinancialReportPdf,
  generateSaleReceiptPdf,
} from "./exports";
import { generateProactiveInsights, generateSalesForecast } from "./insights";
import {
  adjustInventory,
  createProduct,
  findProductFuzzy,
  getLowAndOutOfStockProducts,
  listStoreProducts,
  resolveUnitFactor,
  transferStock,
} from "./inventory";
import {
  CommerceError,
  resolveUserCommerceContext,
  type UserCommerceContext,
} from "./permissions";
import { createPurchase, paySupplierDebt } from "./purchases";
import {
  getConsolidatedReport,
  getExpensesBreakdownReport,
  getMostProfitableProducts,
  getStoreDashboardReport,
  getTopSellingProducts,
  type ReportPeriodKey,
} from "./reports";
import {
  cancelOrRefundSale,
  createSale,
  findRecentDuplicateSale,
} from "./sales";
import {
  assertCommerceEntitlement,
  createSubscriptionCheckout,
  getEffectiveCommerceSubscription,
  listActivePlans,
} from "./subscriptions";
import {
  deaccentLower,
  formatMoney,
  parseFrenchNumber,
  roundMoney,
  sanitizeText,
  type CommerceSessionContext,
  type PaymentMethodKind,
  type PendingCommerceOp,
  type StoreMemberAccess,
} from "./types";

export const COM_BUTTONS = {
  menuCommerce: "menu_commerce",
  menuSubscription: "menu_subscription",
  menuHelp: "menu_help",
  home: "com_home",
  sale: "com_sale",
  stock: "com_stock",
  purchases: "com_purchases",
  cash: "com_cash",
  expenses: "com_expenses",
  debts: "com_debts",
  reports: "com_reports",
  team: "com_team",
  stores: "com_stores",
  sub: "com_sub",
  settings: "com_settings",
  confirm: "com_confirm",
  edit: "com_edit",
  cancel: "com_cancel",
  skip: "com_skip",
  yes: "com_yes",
  no: "com_no",
  payCash: "com_pay_cash",
  payMomo: "com_pay_momo",
  payCredit: "com_pay_credit",
  payBank: "com_pay_bank",
  catChat: "com_cat_chat",
  catImport: "com_cat_import",
  catVoice: "com_cat_voice",
  addProduct: "com_add_product",
  stockIn: "com_stock_in",
  adjustStock: "com_adjust_stock",
  transferStock: "com_transfer_stock",
  lowStock: "com_low_stock",
  closeCash: "com_close_cash",
  openCash: "com_open_cash",
  withdrawal: "com_withdrawal",
  supplierPay: "com_supplier_pay",
  debtPay: "com_debt_pay",
  debtList: "com_debt_list",
  reportToday: "com_rep_today",
  reportWeek: "com_rep_week",
  reportMonth: "com_rep_month",
  reportConsolidated: "com_rep_all",
  reportAccounting: "com_rep_acc",
  reportInsights: "com_rep_insights",
  exportPdf: "com_exp_pdf",
  exportExcel: "com_exp_xlsx",
  switchStore: "com_switch_store",
  addStore: "com_add_store",
  addBusiness: "com_add_business",
  addEmployee: "com_add_employee",
  empPerf: "com_emp_perf",
  toggleFastMode: "com_fast_mode",
  undoLastSale: "com_undo_last",
  undoLastMove: "com_undo_move",
  onbFinish: "com_onb_finish",
  receiptLast: "com_receipt_last",
  subMyCoolPay: "com_sub_mycoolpay",
  subPayPal: "com_sub_paypal",
  editQty: "com_edit_qty",
  editPrice: "com_edit_price",
  editClient: "com_edit_client",
  reasonInv: "com_rsn_inv",
  reasonBreak: "com_rsn_break",
} as const;

export interface CommerceDispatchInput {
  userId: string;
  userName: string;
  whatsappNumber: string;
  step: string;
  text: string;
  action?: string;
  messageKind: "text" | "button" | "list_reply" | "image" | "document" | "audio";
  imageBase64?: string;
  imageMime?: string;
  documentBase64?: string;
  documentFilename?: string;
  commerceContext: CommerceSessionContext;
  lang: string;
}

export interface CommerceDispatchOutput {
  step: string;
  commerceContext: CommerceSessionContext;
  messages: WOutMessage[];
}

const COMMERCE_VOICE_HINT = "_🎙️ Vocal possible_";

function withVoiceHint(text: string): string {
  const trimmed = text.trimEnd();
  if (!trimmed) return text;
  if (/vocal|🎙️|🎤/i.test(trimmed)) return trimmed.slice(0, 3500);
  const maxBody = 3500 - COMMERCE_VOICE_HINT.length - 2;
  return `${trimmed.slice(0, maxBody)}\n${COMMERCE_VOICE_HINT}`;
}

function txt(text: string): WOutMessage {
  return { kind: "text", text: withVoiceHint(text) };
}

function btns(
  text: string,
  buttons: ReadonlyArray<{ id: string; label: string }>,
): WOutMessage {
  return {
    kind: "buttons",
    text: withVoiceHint(text),
    buttons: buttons.slice(0, 3).map((b) => ({ id: b.id, label: b.label.slice(0, 20) })),
  };
}

function listMsg(
  text: string,
  listTitle: string,
  options: ReadonlyArray<{ id: string; label: string; description?: string }>,
): WOutMessage {
  return {
    kind: "list",
    text: withVoiceHint(text),
    listTitle: listTitle.slice(0, 24),
    listOptions: options.slice(0, 10).map((o) => ({
      id: o.id,
      label: o.label.slice(0, 24),
      description: o.description?.slice(0, 72),
    })),
  };
}

function keyNormCom(text: string): string {
  return deaccentLower(text)
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isSkip(flat: string, action?: string): boolean {
  const bare = keyNormCom(flat);
  return (
    action === COM_BUTTONS.skip ||
    action === "skip_step" ||
    flat === "passer" ||
    bare === "passer" ||
    bare === "skip" ||
    bare === "ignorer" ||
    bare === "plus tard" ||
    bare === "non renseigne"
  );
}

function isYes(flat: string, action?: string): boolean {
  const bare = keyNormCom(flat);
  return (
    action === COM_BUTTONS.yes ||
    action === COM_BUTTONS.confirm ||
    flat === "oui" ||
    bare === "oui" ||
    bare === "yes" ||
    bare === "ok" ||
    bare === "confirmer" ||
    bare === "valider" ||
    bare === "importer" ||
    bare === "tout valider" ||
    bare === "daccord" ||
    bare === "cest bon"
  );
}

function isNo(flat: string, action?: string): boolean {
  const bare = keyNormCom(flat);
  return (
    action === COM_BUTTONS.no ||
    action === COM_BUTTONS.cancel ||
    flat === "non" ||
    bare === "non" ||
    bare === "no" ||
    bare === "non continuer" ||
    bare === "annuler" ||
    bare === "cancel" ||
    bare === "recommencer" ||
    bare === "garder"
  );
}

function friendlyMethodLabel(m: PaymentMethodKind): string {
  if (m === "mobile_money") return "Mobile Money";
  if (m === "bank") return "Banque";
  if (m === "credit") return "À crédit";
  return "Espèces";
}

function parsePaymentMethodInput(flat: string, action?: string): PaymentMethodKind | null {
  if (action === COM_BUTTONS.payCash || flat.includes("espece") || flat === "cash" || flat === "1") {
    return "cash";
  }
  if (
    action === COM_BUTTONS.payMomo ||
    flat.includes("mobile money") ||
    flat.includes("momo") ||
    flat.includes("orange") ||
    flat.includes("mtn") ||
    flat === "om" ||
    flat === "2"
  ) {
    return "mobile_money";
  }
  if (action === COM_BUTTONS.payCredit || flat.includes("credit") || flat.includes("dette") || flat === "3") {
    return "credit";
  }
  if (action === COM_BUTTONS.payBank || flat.includes("banque") || flat.includes("virement") || flat === "4") {
    return "bank";
  }
  return null;
}

function parseSplitPaymentText(
  text: string,
  totalAmount: number,
): Array<{ method: PaymentMethodKind; amount: number }> | null {
  const flat = deaccentLower(text);
  // « Moitié espèces, moitié Orange Money »
  if (flat.includes("moitie") && (flat.includes("espece") || flat.includes("cash"))) {
    const half = roundMoney(totalAmount / 2);
    const rest = roundMoney(totalAmount - half);
    const secondMethod: PaymentMethodKind =
      flat.includes("mobile") || flat.includes("orange") || flat.includes("mtn") || flat.includes("momo")
        ? "mobile_money"
        : flat.includes("banque")
          ? "bank"
          : "credit";
    return [
      { method: "cash", amount: half },
      { method: secondMethod, amount: rest },
    ];
  }
  return null;
}

function formatCommerceMenu(ctx: UserCommerceContext): WOutMessage[] {
  const store = ctx.activeStore;
  if (!store) {
    return [
      txt("Dites *« créer mon commerce »* pour démarrer."),
    ];
  }

  const header = `🏪 *${store.businessName}* — 📍 *${store.storeName}*`;

  if (store.role === "seller") {
    const sellerOpts = [
      { id: COM_BUTTONS.sale, label: "💰 Nouvelle vente", description: "Vente rapide ou à crédit" },
      { id: COM_BUTTONS.stock, label: "📦 Stock & Produits", description: "Prix et quantités disponibles" },
      { id: COM_BUTTONS.debts, label: "💵 Encaisser dette", description: "Règlement d'un client" },
      ...(ctx.accessibleStores.length > 1
        ? [{ id: COM_BUTTONS.switchStore, label: "🔄 Changer boutique", description: "Passer sur un autre point" }]
        : []),
    ];
    return [
      listMsg(
        `${header}\n👤 *Mode Vendeur* — Votre choix ?`,
        "Menu Vendeur",
        sellerOpts,
      ),
    ];
  }

  const options = [
    { id: COM_BUTTONS.sale, label: "💰 Nouvelle vente", description: "Espèces, Mobile Money ou crédit" },
    { id: COM_BUTTONS.stock, label: "📦 Stock & Produits", description: "Produits, alertes, inventaire, transfert" },
    { id: COM_BUTTONS.purchases, label: "🚚 Achats", description: "Approvisionnements et fournisseurs" },
    { id: COM_BUTTONS.cash, label: "💵 Caisse", description: "Solde, ouverture/fermeture, virements" },
    { id: COM_BUTTONS.expenses, label: "🧾 Dépenses", description: "Loyer, transport, électricité, retraits" },
    { id: COM_BUTTONS.debts, label: "👥 Clients & Dettes", description: "Créances, paiements, relances" },
    { id: COM_BUTTONS.reports, label: "📊 Mes bilans", description: "Rapports, bénéfices, PDF & Excel" },
    { id: COM_BUTTONS.team, label: "👥 Équipe & Vendeurs", description: "Ajouter un vendeur, performances" },
    { id: COM_BUTTONS.stores, label: "🏬 Mes boutiques", description: `${ctx.accessibleStores.length} point(s) de vente` },
    { id: COM_BUTTONS.sub, label: "💳 Mon abonnement", description: "Forfait, renouvellement, options" },
  ];

  return [
    listMsg(
      `${header}\nQue souhaitez-vous faire ?`,
      "Gestion Commerciale",
      options,
    ),
  ];
}

function buildSaleRecapText(
  op: Extract<PendingCommerceOp, { kind: "sale" }>,
  store: StoreMemberAccess,
): string {
  const lines = [`🧾 *Récapitulatif de la vente (${store.storeName})*`, ""];
  let subtotal = 0;
  for (const it of op.items) {
    const unitPrice = it.unitPrice ?? 0;
    const lineTotal = roundMoney(it.quantity * unitPrice - (it.discountAmount ?? 0), store.currency);
    subtotal = roundMoney(subtotal + lineTotal, store.currency);
    lines.push(
      `• ${it.quantity} ${it.unit} × *${it.productName}* à ${formatMoney(unitPrice, store.currency)} = *${formatMoney(lineTotal, store.currency)}*`,
    );
  }
  const discount = op.discountAmount ?? 0;
  const total = roundMoney(Math.max(0, subtotal - discount), store.currency);
  if (discount > 0) {
    lines.push(`• Remise : -${formatMoney(discount, store.currency)}`);
  }
  lines.push(`\n💰 *Total : ${formatMoney(total, store.currency)}*`);
  if (op.payments.length > 0) {
    lines.push(
      `💳 ${op.payments.map((p) => `${friendlyMethodLabel(p.method)} (${formatMoney(p.amount, store.currency)})`).join(" + ")}`,
    );
  }
  if (op.customerName) {
    lines.push(`👤 Client : *${op.customerName}*`);
  }
  if (op.stockWarning) {
    lines.push(`\n⚠️ ${op.stockWarning}`);
  }
  if (op.duplicateWarning) {
    lines.push(`\n⚠️ *Doublon potentiel* (< 2 min).`);
  }
  lines.push("\nConfirmer cette vente ?");
  return lines.join("\n");
}

async function resolvePendingSaleStep(
  op: Extract<PendingCommerceOp, { kind: "sale" }>,
  store: StoreMemberAccess,
  ctx: UserCommerceContext,
  comCtx: CommerceSessionContext,
  options?: { directComplete?: boolean },
): Promise<CommerceDispatchOutput> {
  // 1. Résoudre les produits + prix manquants un par un
  for (let i = 0; i < op.items.length; i += 1) {
    const item = op.items[i];
    if (!item.productId) {
      const found = await findProductFuzzy(db, store.storeId, item.productName);
      if (found) {
        item.productId = found.id;
        item.productName = found.name;
        if (item.unitPrice === undefined) {
          item.unitPrice = found.sellPrice;
        }
      }
    }
    if (item.unitPrice === undefined) {
      op.awaitingField = "unit_price";
      op.pendingItemIndex = i;
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt(`Prix unitaire : *${item.productName}* ?`)],
      };
    }
  }

  // Calcul du total
  let subtotal = 0;
  for (const it of op.items) {
    subtotal = roundMoney(subtotal + it.quantity * (it.unitPrice ?? 0) - (it.discountAmount ?? 0), store.currency);
  }
  const total = roundMoney(Math.max(0, subtotal - (op.discountAmount ?? 0)), store.currency);

  // 2. Mode de paiement manquant ?
  if (op.payments.length === 0 && total > 0) {
    op.awaitingField = "payment_method";
    comCtx.pendingOp = op;
    return {
      step: "com_pending",
      commerceContext: comCtx,
      messages: [
        btns(`Total *${formatMoney(total, store.currency)}* — comment payé ?`, [
          { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
          { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
          { id: COM_BUTTONS.payCredit, label: "📝 À crédit" },
        ]),
      ],
    };
  }

  const hasCredit = op.payments.some((p) => p.method === "credit");
  if (hasCredit && !op.customerName) {
    op.awaitingField = "customer_name";
    comCtx.pendingOp = op;
    return {
      step: "com_pending",
      commerceContext: comCtx,
      messages: [txt("Nom du client (crédit) ?")],
    };
  }

  // 3. Vérification des stocks disponibles & détection doublon
  const warnings: string[] = [];
  const productIds: string[] = [];
  for (const it of op.items) {
    if (!it.productId) continue;
    productIds.push(it.productId);
    const prod = await db.comProduct.findUnique({
      where: { id: it.productId },
      include: { inventory: true },
    });
    const avail = prod?.inventory?.quantityBase;
    if (avail !== null && avail !== undefined && it.quantity > avail) {
      warnings.push(
        `Stock *${it.productName}* : ${avail} ${prod?.baseUnit ?? ""} (demandé ${it.quantity}).`,
      );
    }
  }
  if (warnings.length > 0) {
    op.stockWarning = warnings.join(" ");
  }

  if (productIds.length > 0) {
    const dup = await findRecentDuplicateSale({
      storeId: store.storeId,
      totalAmount: total,
      productIds,
    });
    if (dup) op.duplicateWarning = true;
  }

  // 4. Mode confirmation rapide si activé et aucune anomalie / crédit
  if (
    (ctx.profile?.fastConfirmMode || options?.directComplete) &&
    !hasCredit &&
    !op.stockWarning &&
    !op.duplicateWarning
  ) {
    return executePendingSale(op, store, ctx.userId, comCtx);
  }

  op.awaitingField = "confirm";
  comCtx.pendingOp = op;
  return {
    step: "com_pending",
    commerceContext: comCtx,
    messages: [
      btns(buildSaleRecapText(op, store), [
        { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
        { id: COM_BUTTONS.edit, label: "✏️ Modifier" },
        { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
      ]),
    ],
  };
}

async function executePendingSale(
  op: Extract<PendingCommerceOp, { kind: "sale" }>,
  store: StoreMemberAccess,
  userId: string,
  comCtx: CommerceSessionContext,
): Promise<CommerceDispatchOutput> {
  const res = await createSale(userId, {
    storeId: store.storeId,
    items: op.items.map((it) => ({
      productId: it.productId,
      productName: it.productName,
      quantity: it.quantity,
      unit: it.unit,
      unitPrice: it.unitPrice,
      discountAmount: it.discountAmount,
    })),
    payments: op.payments,
    customerName: op.customerName,
    discountAmount: op.discountAmount,
    idempotencyKey: op.idempotencyKey,
    autoCreateMissingProduct: true,
    allowNegativeStock: Boolean(op.stockWarning),
  });

  comCtx.pendingOp = undefined;
  comCtx.lastConfirmedSaleId = res.sale.id;

  const lines = [
    `✅ *Vente enregistrée !* (${res.sale.receiptNumber})`,
    `💰 Total : *${formatMoney(res.sale.totalAmount, store.currency)}*`,
  ];
  if (res.sale.paidAmount > 0) {
    lines.push(`💵 Encaissé : ${formatMoney(res.sale.paidAmount, store.currency)}`);
  }
  if (res.sale.creditAmount > 0) {
    lines.push(
      `📝 Crédit (${res.sale.customer?.name ?? "Client"}) : *${formatMoney(res.sale.creditAmount, store.currency)}*`,
    );
  }
  if (res.lowStockAlerts.length > 0) {
    lines.push(
      `⚠️ Stock faible : ${res.lowStockAlerts.map((a) => `${a.productName} (${a.remaining})`).join(", ")}`,
    );
  }

  return {
    step: "com_home",
    commerceContext: comCtx,
    messages: [
      btns(lines.join("\n"), [
        { id: COM_BUTTONS.sale, label: "💰 Autre vente" },
        { id: COM_BUTTONS.receiptLast, label: "🧾 Reçu PDF" },
        { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
      ]),
    ],
  };
}

async function completeOnboarding(
  userId: string,
  comCtx: CommerceSessionContext,
  banner = "",
): Promise<CommerceDispatchOutput> {
  await db.comUserProfile.updateMany({
    where: { userId },
    data: {
      onboardingStep: "completed",
      onboardingCompletedAt: new Date(),
      // Active la validation en 1 étape par défaut pour les nouveaux utilisateurs WhatsApp
      fastConfirmMode: true,
    },
  });
  comCtx.onboarding = undefined;
  const resolved = await resolveUserCommerceContext(userId, comCtx.activeStoreId);
  return {
    step: "com_home",
    commerceContext: comCtx,
    messages: [
      txt(`${banner}🎉 *Votre espace commercial est prêt !*`),
      ...formatCommerceMenu(resolved),
    ],
  };
}

function parseCombinedBizParts(raw: string): string[] {
  return raw
    .split(/[,;\n]+|\s+-\s+/)
    .map((p) => sanitizeText(p, 100))
    .filter((p) => p.length >= 2);
}

async function handleOnboardingStep(
  input: CommerceDispatchInput,
  comCtx: CommerceSessionContext,
): Promise<CommerceDispatchOutput> {
  const { userId, step, text, action, messageKind } = input;
  const flat = deaccentLower(text);
  const onb = comCtx.onboarding ?? {};
  comCtx.onboarding = onb;

  const bare = keyNormCom(text);
  const isFinishCmd =
    action === COM_BUTTONS.onbFinish ||
    bare === "terminer" ||
    bare === "fini" ||
    bare === "passer tout";

  const askInitBalances = (bizName: string): CommerceDispatchOutput => ({
    step: "com_onb_init_cash",
    commerceContext: comCtx,
    messages: [
      btns(
        `✅ *${bizName}* prêt (essai 14j) !\n💵 *Soldes de départ* (Caisse, MoMo) ?\n*(ex : 500000 ou Caisse 200000, MoMo 50000)*`,
        [
          { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
          { id: COM_BUTTONS.onbFinish, label: "✅ Terminer" },
        ],
      ),
    ],
  });

  const askExtrasStep = (prefix = ""): CommerceDispatchOutput => ({
    step: "com_onb_extras",
    commerceContext: comCtx,
    messages: [
      btns(
        `${prefix}📦 *Produits, vendeur ou 2e boutique ?*\nEnvoyez vos produits *(Riz 18000, Savon 750)* ou :`,
        [
          { id: COM_BUTTONS.onbFinish, label: "✅ Terminer" },
          { id: COM_BUTTONS.addEmployee, label: "👥 + Vendeur" },
          { id: COM_BUTTONS.addStore, label: "🏬 + Boutique" },
        ],
      ),
    ],
  });

  const finalizeBusinessCreation = async (locRaw: string, activityFallback = "Commerce général") => {
    const loc = sanitizeText(locRaw || "Douala", 100) || "Douala";
    const cityPart = loc.includes(",") ? loc.split(",").pop()!.trim() : loc;
    const storeName = loc.includes(",") ? `Boutique ${loc.split(",")[0].trim()}` : `Boutique ${cityPart}`;
    onb.city = cityPart;
    onb.storeName = storeName;

    const created = await createBusinessWithStore(userId, {
      ownerName: onb.ownerName,
      businessName: onb.businessName || "Mon Commerce",
      activityType: onb.activityType || activityFallback,
      city: cityPart,
      storeName,
      storeLocation: loc,
    });
    onb.businessId = created.business.id;
    onb.storeId = created.store.id;
    comCtx.activeBusinessId = created.business.id;
    comCtx.activeStoreId = created.store.id;
    return askInitBalances(created.business.name);
  };

  if (step === "com_onb_owner_name") {
    if (text.trim().length < 2) {
      return {
        step: "com_onb_owner_name",
        commerceContext: comCtx,
        messages: [txt("👋 Votre *prénom et nom* ?")],
      };
    }
    const parts = parseCombinedBizParts(text);
    onb.ownerName = parts[0] ?? sanitizeText(text, 80);
    if (parts.length >= 2) {
      onb.businessName = parts[1];
      if (parts.length >= 4) {
        onb.activityType = parts[2];
        return finalizeBusinessCreation(parts.slice(3).join(", "));
      }
      if (parts.length === 3) {
        onb.activityType = "Commerce général";
        return finalizeBusinessCreation(parts[2]);
      }
      return {
        step: "com_onb_location",
        commerceContext: comCtx,
        messages: [
          btns("📍 *Activité et ville* ? *(Alimentation, Douala)*", [
            { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
          ]),
        ],
      };
    }
    return {
      step: "com_onb_biz_info",
      commerceContext: comCtx,
      messages: [
        txt("🏪 *Nom du commerce*, activité et ville ?\n*(ex : Épicerie Diallo, Alimentation, Yaoundé)*"),
      ],
    };
  }

  if (step === "com_onb_biz_info") {
    const parts = parseCombinedBizParts(text);
    if (parts.length === 0) {
      return {
        step: "com_onb_biz_info",
        commerceContext: comCtx,
        messages: [
          txt("🏪 *Nom du commerce*, activité et ville ?\n*(ex : Épicerie Diallo, Alimentation, Yaoundé)*"),
        ],
      };
    }
    onb.businessName = parts[0];
    if (parts.length >= 3) {
      onb.activityType = parts[1];
      return finalizeBusinessCreation(parts.slice(2).join(", "));
    }
    if (parts.length === 2) {
      onb.activityType = "Commerce général";
      return finalizeBusinessCreation(parts[1]);
    }
    return {
      step: "com_onb_location",
      commerceContext: comCtx,
      messages: [
        btns("📍 *Activité et ville* ? *(Alimentation, Douala)*", [
          { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
        ]),
      ],
    };
  }

  // Fallback étapes granulaires (si session reprise)
  if (step === "com_onb_biz_name") {
    if (text.trim().length < 2) {
      return {
        step: "com_onb_biz_name",
        commerceContext: comCtx,
        messages: [txt("Nom de votre commerce ?")],
      };
    }
    onb.businessName = sanitizeText(text, 100);
    return {
      step: "com_onb_activity",
      commerceContext: comCtx,
      messages: [txt("Votre activité principale ?")],
    };
  }

  if (step === "com_onb_activity") {
    onb.activityType = sanitizeText(text || "Commerce général", 80);
    return {
      step: "com_onb_location",
      commerceContext: comCtx,
      messages: [
        btns("📍 *Ville ou quartier* ?", [{ id: COM_BUTTONS.skip, label: "⏭️ Passer" }]),
      ],
    };
  }

  if (step === "com_onb_location") {
    if (isSkip(flat, action)) {
      return finalizeBusinessCreation("Douala", onb.activityType || "Commerce général");
    }
    const parts = parseCombinedBizParts(text);
    if (!onb.activityType && parts.length >= 2) {
      onb.activityType = parts[0];
      return finalizeBusinessCreation(parts.slice(1).join(", "));
    }
    return finalizeBusinessCreation(text || "Douala");
  }

  if (step === "com_onb_init_cash") {
    if (isFinishCmd) {
      return completeOnboarding(userId, comCtx);
    }
    let prefix = "";
    if (!isSkip(flat, action) && onb.storeId) {
      const cashRe = /(?:caisse|esp[eè]ces?|cash)\s*:?\s*(\d[\d\s.,]*(?:mille|k)?)/i;
      const momoRe = /(?:momo|mobile\s*money|orange|mtn)\s*:?\s*(\d[\d\s.,]*(?:mille|k)?)/i;
      const mCash = text.match(cashRe);
      const mMomo = text.match(momoRe);

      if (mCash || mMomo) {
        const partsDone: string[] = [];
        const cashVal = mCash ? parseFrenchNumber(mCash[1]) : null;
        const momoVal = mMomo ? parseFrenchNumber(mMomo[1]) : null;
        if (cashVal !== null && cashVal >= 0) {
          await initializeRegisterBalance(userId, { storeId: onb.storeId, type: "cash", amount: cashVal });
          partsDone.push(`Caisse *${formatMoney(cashVal, "XAF")}*`);
        }
        if (momoVal !== null && momoVal >= 0) {
          await initializeRegisterBalance(userId, { storeId: onb.storeId, type: "mobile_money", amount: momoVal });
          partsDone.push(`MoMo *${formatMoney(momoVal, "XAF")}*`);
        }
        if (partsDone.length === 0) {
          return {
            step: "com_onb_init_cash",
            commerceContext: comCtx,
            messages: [
              btns("Montant invalide *(ex : 500000 ou Caisse 200000, MoMo 50000)*", [
                { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
                { id: COM_BUTTONS.onbFinish, label: "✅ Terminer" },
              ]),
            ],
          };
        }
        prefix = `✅ ${partsDone.join(" · ")}\n\n`;
      } else {
        const amt = parseFrenchNumber(text);
        if (amt === null || amt < 0) {
          return {
            step: "com_onb_init_cash",
            commerceContext: comCtx,
            messages: [
              btns("Montant invalide *(ex : 500000)*", [
                { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
                { id: COM_BUTTONS.onbFinish, label: "✅ Terminer" },
              ]),
            ],
          };
        }
        await initializeRegisterBalance(userId, { storeId: onb.storeId, type: "cash", amount: amt });
        prefix = `✅ Caisse : *${formatMoney(amt, "XAF")}*\n\n`;
      }
    }
    return askExtrasStep(prefix);
  }

  if (step === "com_onb_extras") {
    if (isFinishCmd || isSkip(flat, action) || isNo(flat, action)) {
      return completeOnboarding(userId, comCtx);
    }
    if (action === COM_BUTTONS.addEmployee || flat.includes("vendeur")) {
      return {
        step: "com_onb_team",
        commerceContext: comCtx,
        messages: [
          btns("👥 Nom et numéro WhatsApp ? *(Jean 2376...)*", [
            { id: COM_BUTTONS.onbFinish, label: "✅ Terminer" },
          ]),
        ],
      };
    }
    if (action === COM_BUTTONS.addStore || flat === "boutique" || flat.includes("ajouter boutique")) {
      return {
        step: "com_onb_extra_store_name",
        commerceContext: comCtx,
        messages: [
          btns("🏬 Nom de l'autre boutique ?", [
            { id: COM_BUTTONS.onbFinish, label: "✅ Terminer" },
          ]),
        ],
      };
    }

    // Détection rapide employé inline : "Jean 237699001122"
    const digitsMatch = text.match(/(\+?\d[\d\s-]{7,18}\d)/);
    if (digitsMatch && onb.businessId && onb.storeId) {
      const phone = canonWaPhoneDigits(digitsMatch[1]);
      const name = sanitizeText(text.replace(digitsMatch[1], "").replace(/^(?:vendeur|employe)\s+/i, ""), 60) || "Vendeur";
      if (phone.length >= 8) {
        const inviteRes = await inviteEmployee(userId, {
          businessId: onb.businessId,
          storeId: onb.storeId,
          name,
          phone,
          role: "seller",
        }).catch(() => null);
        if (inviteRes) {
          const msg = inviteRes.whatsappInviteSent
            ? `📩 *${inviteRes.member.displayName}* invité(e) !`
            : `👥 *${inviteRes.member.displayName}* ajouté(e) : ${inviteRes.inviteWaLink}`;
          return askExtrasStep(`${msg}\n\n`);
        }
      }
    }

    // Détection rapide boutique inline : "Boutique Akwa"
    if (/^(?:boutique|magasin|point de vente)\s+/i.test(flat) && onb.businessId) {
      const storeName = sanitizeText(text, 80);
      if (storeName.length >= 3) {
        const extra = await createStore(userId, {
          businessId: onb.businessId,
          name: storeName,
          location: storeName,
        });
        return askExtrasStep(`✅ Boutique *${extra.name}* ajoutée !\n\n`);
      }
    }

    // Détection dette client inline : "Dette Paul 15000"
    const debtInline = text.match(/^(?:dette|cr[eé]ance)\s+([a-zA-ZÀ-ÿ\s-]{2,40}?)\s+(\d[\d\s.,]*(?:mille|k)?)$/i);
    if (debtInline && onb.storeId) {
      const amt = parseFrenchNumber(debtInline[2]);
      if (amt && amt > 0) {
        await createCustomerWithOptionalDebt(userId, {
          storeId: onb.storeId,
          name: debtInline[1].trim(),
          initialDebtAmount: amt,
        });
        return askExtrasStep(`✅ Dette *${debtInline[1].trim()}* (${formatMoney(amt, "XAF")}) ajoutée !\n\n`);
      }
    }

    // Sinon extraction de produits (texte, vocal, photo, Excel/PDF)
    const extracted = await extractCatalogItems({
      text: messageKind === "text" || messageKind === "audio" ? text : undefined,
      imageBase64: input.imageBase64,
      imageMime: input.imageMime,
      documentBase64: input.documentBase64,
    });

    if (extracted.length > 0 && onb.storeId) {
      if ((messageKind === "text" || messageKind === "audio") && extracted.length <= 15) {
        let imported = 0;
        for (const item of extracted) {
          try {
            await createProduct(userId, {
              storeId: onb.storeId,
              name: item.name,
              sellPrice: item.sellPrice,
              costPrice: item.costPrice,
              initialQuantity: item.initialStock,
              baseUnit: item.unit,
              categoryName: item.category,
            });
            imported += 1;
          } catch {
            // Ignorer doublon éventuel
          }
        }
        return askExtrasStep(`✅ *${imported} produit(s)* ajouté(s) !\n\n`);
      }
      onb.catalogItems = extracted;
      const previewLines = extracted
        .slice(0, 12)
        .map(
          (it, i) =>
            `${i + 1}. *${it.name}* — ${formatMoney(it.sellPrice, "XAF")}` +
            (it.initialStock !== null ? ` · Stock: ${it.initialStock} ${it.unit}` : ` · ${it.unit}`),
        );
      return {
        step: "com_onb_catalog_confirm",
        commerceContext: comCtx,
        messages: [
          btns(`📦 *${extracted.length} produit(s) :*\n${previewLines.join("\n")}\n\nImporter ?`, [
            { id: COM_BUTTONS.confirm, label: "✅ Importer" },
            { id: COM_BUTTONS.cancel, label: "❌ Recommencer" },
          ]),
        ],
      };
    }

    return askExtrasStep("⚠️ Non reconnu. Ex : *Riz 18000* ou *Terminer*.\n\n");
  }

  if (step === "com_onb_extra_store") {
    if (isYes(flat, action) || flat === "1") {
      return {
        step: "com_onb_extra_store_name",
        commerceContext: comCtx,
        messages: [txt("Nom de l'autre boutique ?")],
      };
    }
    return askExtrasStep();
  }

  if (step === "com_onb_extra_store_name") {
    if (isFinishCmd) return completeOnboarding(userId, comCtx);
    if (isSkip(flat, action) || isNo(flat, action)) return askExtrasStep();
    if (onb.businessId && text.trim().length >= 2) {
      const extraStore = await createStore(userId, {
        businessId: onb.businessId,
        name: sanitizeText(text, 80),
        location: sanitizeText(text, 100),
      });
      return askExtrasStep(`✅ Boutique *${extraStore.name}* ajoutée !\n\n`);
    }
    return {
      step: "com_onb_extra_store_name",
      commerceContext: comCtx,
      messages: [
        btns("🏬 Nom de l'autre boutique ?", [{ id: COM_BUTTONS.onbFinish, label: "✅ Terminer" }]),
      ],
    };
  }

  if (step === "com_onb_catalog_mode" || step === "com_onb_catalog_single" || step === "com_onb_catalog_input") {
    if (isFinishCmd) return completeOnboarding(userId, comCtx);
    if (isSkip(flat, action)) return askExtrasStep();
    const extracted = await extractCatalogItems({
      text: messageKind === "text" || messageKind === "audio" ? text : undefined,
      imageBase64: input.imageBase64,
      imageMime: input.imageMime,
      documentBase64: input.documentBase64,
    });
    if (extracted.length > 0 && onb.storeId) {
      let imported = 0;
      for (const item of extracted) {
        try {
          await createProduct(userId, {
            storeId: onb.storeId,
            name: item.name,
            sellPrice: item.sellPrice,
            costPrice: item.costPrice,
            initialQuantity: item.initialStock,
            baseUnit: item.unit,
            categoryName: item.category,
          });
          imported += 1;
        } catch {
          // Ignorer doublon éventuel
        }
      }
      return askExtrasStep(`✅ *${imported} produit(s)* importé(s) !\n\n`);
    }
    return askExtrasStep("⚠️ Produit non reconnu. Ex : *Riz 18000*.\n\n");
  }

  if (step === "com_onb_catalog_confirm") {
    if ((isYes(flat, action) || flat === "1") && onb.storeId && onb.catalogItems?.length) {
      let imported = 0;
      for (const item of onb.catalogItems) {
        try {
          await createProduct(userId, {
            storeId: onb.storeId,
            name: item.name,
            sellPrice: item.sellPrice,
            costPrice: item.costPrice,
            initialQuantity: item.initialStock,
            baseUnit: item.unit,
            categoryName: item.category,
          });
          imported += 1;
        } catch {
          // Ignorer doublon éventuel
        }
      }
      onb.catalogItems = undefined;
      return askExtrasStep(`✅ *${imported} produit(s)* importé(s) !\n\n`);
    }
    onb.catalogItems = undefined;
    return askExtrasStep();
  }

  if (step === "com_onb_init_momo" || step === "com_onb_init_debts") {
    if (isFinishCmd) return completeOnboarding(userId, comCtx);
    return askExtrasStep();
  }

  if (step === "com_onb_team") {
    if (isFinishCmd) return completeOnboarding(userId, comCtx);
    if (isSkip(flat, action) || isNo(flat, action)) return askExtrasStep();
    let inviteBanner = "";
    if (onb.businessId && onb.storeId) {
      const digitsMatch = text.match(/(\+?\d[\d\s-]{7,18}\d)/);
      if (digitsMatch) {
        const phone = canonWaPhoneDigits(digitsMatch[1]);
        const name = sanitizeText(text.replace(digitsMatch[1], ""), 60) || "Vendeur";
        if (phone.length >= 8) {
          const inviteRes = await inviteEmployee(userId, {
            businessId: onb.businessId,
            storeId: onb.storeId,
            name,
            phone,
            role: "seller",
          }).catch(() => null);
          if (inviteRes) {
            inviteBanner = inviteRes.whatsappInviteSent
              ? `📩 *${inviteRes.member.displayName}* invité(e) !\n\n`
              : `👥 *${inviteRes.member.displayName}* ajouté(e) : ${inviteRes.inviteWaLink}\n\n`;
          }
        }
      }
    }
    return askExtrasStep(inviteBanner);
  }

  return completeOnboarding(userId, comCtx);
}

function describePendingOp(op: PendingCommerceOp): string {
  switch (op.kind) {
    case "sale":
      if (op.awaitingField === "unit_price") {
        const idx = op.pendingItemIndex ?? 0;
        return `prix de vente unitaire pour ${op.items[idx]?.productName ?? "l'article"}`;
      }
      if (op.awaitingField === "payment_method") return "moyen de paiement de la vente";
      if (op.awaitingField === "customer_name") return "nom du client pour le crédit";
      if (op.awaitingField === "confirm") return "confirmation Oui/Non de la vente";
      return `complétion de vente (${op.awaitingField ?? "champ"})`;
    case "purchase":
      return `achat fournisseur (${op.awaitingField ?? "champ"})`;
    case "expense":
      return `dépense (${op.awaitingField ?? "montant/catégorie"})`;
    case "owner_withdrawal":
      return "montant du retrait personnel";
    case "debt_payment":
      return op.awaitingField === "customer_name"
        ? "nom du client qui règle sa dette"
        : op.awaitingField === "amount"
          ? `montant payé par ${op.customerName ?? "le client"}`
          : "confirmation du règlement de dette";
    case "transfer":
      return `transfert de stock (${op.awaitingField ?? "champ"})`;
    case "adjust_stock":
      return `ajustement d'inventaire (${op.awaitingField ?? "champ"})`;
    case "add_product":
      return `ajout d'un produit (${op.awaitingField ?? "champ"})`;
    case "close_cash":
      return "montant compté physiquement en caisse";
    case "add_employee":
      return `ajout d'employé (${op.awaitingField ?? "champ"})`;
    case "add_store":
      return `création d'une boutique (${op.awaitingField ?? "nom"})`;
    default:
      return `${op.kind}`;
  }
}

function getPendingAwaitingField(op: PendingCommerceOp): string | undefined {
  if ("awaitingField" in op && typeof op.awaitingField === "string") {
    return op.awaitingField;
  }
  return undefined;
}

function isDirectConstrainedPendingAnswer(
  op: PendingCommerceOp,
  text: string,
  flat: string,
  action?: string,
): boolean {
  if (action) return true;
  const field = getPendingAwaitingField(op);
  if (op.kind === "batch") {
    return isYes(flat, action) || isNo(flat, action) || ["1", "2"].includes(flat.trim());
  }
  if (field) {
    if (
      field === "unit_price" ||
      field === "unit_cost" ||
      field === "amount" ||
      field === "physical_balance" ||
      field === "quantity" ||
      field === "cost_price" ||
      field === "sell_price" ||
      field === "initial_stock"
    ) {
      return parseFrenchNumber(text) !== null;
    }
    if (field === "phone") {
      return canonWaPhoneDigits(text).length >= 8 && !/[a-z]{3,}/i.test(text);
    }
    if (field === "confirm") {
      return (
        isYes(flat, action) ||
        isNo(flat, action) ||
        flat === "modifier" ||
        ["1", "2", "3"].includes(flat.trim())
      );
    }
    if (field === "edit_field") {
      return (
        ["1", "2", "3", "4"].includes(flat.trim()) ||
        ["quantite", "prix", "remise", "client"].some((k) => flat.includes(k))
      );
    }
    if (field === "edit_value" && op.kind === "sale" && op.editField !== "customer_name") {
      return parseFrenchNumber(text) !== null;
    }
    if (field === "payment_method") {
      return (
        parsePaymentMethodInput(flat, action) !== null ||
        parseSplitPaymentText(text, 0) !== null
      );
    }
    if (field === "role") {
      return (
        ["1", "2"].includes(flat.trim()) ||
        flat.includes("vendeur") ||
        flat.includes("responsable") ||
        flat.includes("manager")
      );
    }
    if (field === "reason") {
      return (
        ["1", "2", "3"].includes(flat.trim()) ||
        isSkip(flat, action) ||
        flat.includes("comptage") ||
        flat.includes("inventaire") ||
        flat.includes("casse") ||
        flat.includes("perte")
      );
    }
    if (field === "to_store") {
      return /^\d{1,2}$/.test(flat.trim());
    }
  }
  return false;
}

async function trySwitchContextFromPending(
  input: CommerceDispatchInput,
  ctx: UserCommerceContext,
  store: StoreMemberAccess,
  comCtx: CommerceSessionContext,
  op: PendingCommerceOp,
): Promise<CommerceDispatchOutput | null> {
  const flat = deaccentLower(input.text);
  if (input.action || !input.text || input.text.trim().length < 3) return null;
  if (isDirectConstrainedPendingAnswer(op, input.text, flat, input.action)) return null;

  const [products, customers, suppliers] = await Promise.all([
    db.comProduct.findMany({
      where: { storeId: store.storeId, isArchived: false },
      select: { name: true, baseUnit: true, sellPrice: true },
      take: 60,
    }),
    db.comCustomer.findMany({
      where: { storeId: store.storeId },
      select: { name: true },
      take: 25,
    }),
    db.comSupplier.findMany({
      where: { storeId: store.storeId },
      select: { name: true },
      take: 20,
    }),
  ]);

  const parsed = await interpretCommerceMessage({
    userId: input.userId,
    businessId: store.businessId,
    storeId: store.storeId,
    storeName: store.storeName,
    role: store.role,
    text: input.text,
    products,
    customers: customers.map((c) => c.name),
    suppliers: suppliers.map((s) => s.name),
    pendingContext: {
      kind: op.kind,
      awaitingField: getPendingAwaitingField(op),
      questionSummary: describePendingOp(op),
    },
  });

  if (parsed.intent === "unknown" || parsed.intent === "answer_pending" || parsed.confidence < 0.65) {
    return null;
  }

  comCtx.pendingOp = undefined;
  return await executeParsedIntent(parsed, input, ctx, store, comCtx, { directMode: true });
}

async function handlePendingOp(
  input: CommerceDispatchInput,
  ctx: UserCommerceContext,
  store: StoreMemberAccess,
  comCtx: CommerceSessionContext,
): Promise<CommerceDispatchOutput> {
  const op = comCtx.pendingOp;
  if (!op) {
    return { step: "com_home", commerceContext: comCtx, messages: formatCommerceMenu(ctx) };
  }

  const { userId, text, action } = input;
  const flat = deaccentLower(text);
  const awaitingField = getPendingAwaitingField(op);

  if (
    action === COM_BUTTONS.cancel ||
    flat === "annuler" ||
    ((awaitingField === "confirm" || op.kind === "batch") &&
      (isNo(flat, action) ||
        (op.kind === "sale" && flat === "3") ||
        (op.kind !== "sale" && flat === "2")))
  ) {
    comCtx.pendingOp = undefined;
    return {
      step: "com_home",
      commerceContext: comCtx,
      messages: [txt("Opération annulée."), ...formatCommerceMenu(ctx)],
    };
  }

  // Compréhension du contexte (DeepSeek + règles) : si l'utilisateur change
  // d'action en pleine question, on bascule proprement vers sa nouvelle demande.
  const switched = await trySwitchContextFromPending(input, ctx, store, comCtx, op);
  if (switched) {
    return switched;
  }

  // ---- VENTE EN COURS ----
  if (op.kind === "sale") {
    if (op.awaitingField === "unit_price") {
      const price = parseFrenchNumber(text);
      if (price === null || price < 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Prix unitaire invalide ?")],
        };
      }
      const idx = op.pendingItemIndex ?? 0;
      if (op.items[idx]) op.items[idx].unitPrice = price;
      op.awaitingField = undefined;
      op.pendingItemIndex = undefined;
      return resolvePendingSaleStep(op, store, ctx, comCtx);
    }

    if (op.awaitingField === "payment_method") {
      const subtotal = op.items.reduce(
        (acc, it) => acc + it.quantity * (it.unitPrice ?? 0) - (it.discountAmount ?? 0),
        0,
      );
      const total = roundMoney(Math.max(0, subtotal - (op.discountAmount ?? 0)), store.currency);
      const split = parseSplitPaymentText(text, total);
      if (split) {
        op.payments = split;
        op.awaitingField = undefined;
        return resolvePendingSaleStep(op, store, ctx, comCtx);
      }
      const method = parsePaymentMethodInput(flat, action);
      if (!method) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            btns(`Total *${formatMoney(total, store.currency)}* — comment payé ?`, [
              { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
              { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
              { id: COM_BUTTONS.payCredit, label: "📝 À crédit" },
            ]),
          ],
        };
      }
      op.payments = [{ method, amount: total }];
      op.awaitingField = undefined;
      return resolvePendingSaleStep(op, store, ctx, comCtx);
    }

    if (op.awaitingField === "customer_name") {
      if (text.trim().length < 2) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Nom du client (crédit) ?")],
        };
      }
      op.customerName = sanitizeText(text, 80);
      op.awaitingField = undefined;
      return resolvePendingSaleStep(op, store, ctx, comCtx);
    }

    if (op.awaitingField === "edit_field") {
      if (action === COM_BUTTONS.editQty || flat.includes("quantite") || flat === "1") {
        op.editField = "quantity";
      } else if (action === COM_BUTTONS.editPrice || flat.includes("prix") || flat === "2") {
        op.editField = "unit_price";
      } else if (
        action === COM_BUTTONS.editClient ||
        flat.includes("client") ||
        flat === "3" ||
        flat === "4"
      ) {
        op.editField = "customer_name";
      } else if (flat.includes("remise")) {
        op.editField = "discount";
      } else {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            btns("Que modifier ?", [
              { id: COM_BUTTONS.editQty, label: "🔢 Quantité" },
              { id: COM_BUTTONS.editPrice, label: "💵 Prix" },
              { id: COM_BUTTONS.editClient, label: "👤 Client" },
            ]),
          ],
        };
      }
      op.awaitingField = "edit_value";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Nouvelle valeur ?")],
      };
    }

    if (op.awaitingField === "edit_value") {
      if (op.editField === "customer_name") {
        op.customerName = sanitizeText(text, 80);
      } else {
        const val = parseFrenchNumber(text);
        if (val === null || val < 0) {
          return {
            step: "com_pending",
            commerceContext: comCtx,
            messages: [txt("Indiquez un nombre valide.")],
          };
        }
        if (op.editField === "quantity" && op.items[0] && val > 0) op.items[0].quantity = val;
        if (op.editField === "unit_price" && op.items[0]) op.items[0].unitPrice = val;
        if (op.editField === "discount") op.discountAmount = val;
        const newTotal =
          op.items.reduce(
            (acc, it) => acc + it.quantity * (it.unitPrice ?? 0) - (it.discountAmount ?? 0),
            0,
          ) - (op.discountAmount ?? 0);
        if (op.payments.length === 1) {
          op.payments[0].amount = Math.max(0, roundMoney(newTotal, store.currency));
        }
      }
      op.awaitingField = undefined;
      op.editField = undefined;
      return resolvePendingSaleStep(op, store, ctx, comCtx);
    }

    if (op.awaitingField === "confirm") {
      if (action === COM_BUTTONS.edit || flat === "modifier" || flat === "2") {
        op.awaitingField = "edit_field";
        comCtx.pendingOp = op;
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            btns("Que modifier ?", [
              { id: COM_BUTTONS.editQty, label: "🔢 Quantité" },
              { id: COM_BUTTONS.editPrice, label: "💵 Prix" },
              { id: COM_BUTTONS.editClient, label: "👤 Client" },
            ]),
          ],
        };
      }
      if (isYes(flat, action) || flat === "1") {
        return executePendingSale(op, store, userId, comCtx);
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(buildSaleRecapText(op, store), [
            { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
            { id: COM_BUTTONS.edit, label: "✏️ Modifier" },
            { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
          ]),
        ],
      };
    }
  }

  // ---- ACHAT EN COURS ----
  if (op.kind === "purchase") {
    const buildPurchaseRecap = (method: PaymentMethodKind) => {
      const total = roundMoney(
        op.items.reduce((acc, it) => acc + it.quantity * (it.unitCost ?? 0), 0) +
          (op.transportFee ?? 0),
        store.currency,
      );
      return btns(
        `🚚 *Achat (${store.storeName})*\n` +
          op.items
            .map(
              (it) =>
                `• ${it.quantity} ${it.unit} × *${it.productName}* à ${formatMoney(it.unitCost ?? 0, store.currency)}`,
            )
            .join("\n") +
          (op.transportFee ? `\n• Transport : ${formatMoney(op.transportFee, store.currency)}` : "") +
          (op.supplierName ? `\n• Fournisseur : *${op.supplierName}*` : "") +
          `\n\n💰 *Total : ${formatMoney(total, store.currency)}* (${friendlyMethodLabel(method)})\nConfirmer ?`,
        [
          { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
          { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
        ],
      );
    };

    if (op.awaitingField === "unit_cost") {
      const cost = parseFrenchNumber(text);
      if (cost === null || cost < 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Coût unitaire invalide ?")],
        };
      }
      const idx = op.pendingItemIndex ?? 0;
      if (op.items[idx]) op.items[idx].unitCost = cost;
      const nextMissing = op.items.findIndex((it) => it.unitCost === undefined);
      if (nextMissing !== -1) {
        op.pendingItemIndex = nextMissing;
        comCtx.pendingOp = op;
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt(`Coût unitaire : *${op.items[nextMissing].productName}* ?`)],
        };
      }
      op.pendingItemIndex = undefined;
      if (op.paymentMethod || ctx.profile?.fastConfirmMode) {
        const method = op.paymentMethod ?? "cash";
        if (ctx.profile?.fastConfirmMode) {
          const created = await createPurchase(userId, {
            storeId: store.storeId,
            items: op.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              quantity: it.quantity,
              unit: it.unit,
              unitCost: it.unitCost ?? 0,
            })),
            supplierName: op.supplierName,
            transportFee: op.transportFee,
            paymentMethod: method,
            paidAmount: op.paidAmount,
            idempotencyKey: op.idempotencyKey,
          });
          comCtx.pendingOp = undefined;
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [
              btns(
                `✅ *Achat enregistré !* (${created.purchaseNumber})\n` +
                  `💰 Total : *${formatMoney(created.totalAmount, store.currency)}*` +
                  (created.debtAmount > 0 ? `\n📝 Dette : *${formatMoney(created.debtAmount, store.currency)}*` : ""),
                [
                  { id: COM_BUTTONS.purchases, label: "🚚 Autre achat" },
                  { id: COM_BUTTONS.stock, label: "📦 Voir stock" },
                  { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
                ],
              ),
            ],
          };
        }
        op.awaitingField = "confirm";
        comCtx.pendingOp = op;
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [buildPurchaseRecap(op.paymentMethod!)],
        };
      }
      op.awaitingField = "payment_method";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns("Comment payé cet achat ?", [
            { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
            { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
            { id: COM_BUTTONS.payCredit, label: "📝 À crédit" },
          ]),
        ],
      };
    }

    if (op.awaitingField === "payment_method") {
      const m = parsePaymentMethodInput(flat, action);
      if (!m) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            btns("Comment payé cet achat ?", [
              { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
              { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
              { id: COM_BUTTONS.payCredit, label: "📝 À crédit" },
            ]),
          ],
        };
      }
      op.paymentMethod = m;
      if (ctx.profile?.fastConfirmMode) {
        const created = await createPurchase(userId, {
          storeId: store.storeId,
          items: op.items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitCost: it.unitCost ?? 0,
          })),
          supplierName: op.supplierName,
          transportFee: op.transportFee,
          paymentMethod: m,
          paidAmount: op.paidAmount,
          idempotencyKey: op.idempotencyKey,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Achat enregistré !* (${created.purchaseNumber})\n` +
                `💰 Total : *${formatMoney(created.totalAmount, store.currency)}*` +
                (created.debtAmount > 0 ? `\n📝 Dette : *${formatMoney(created.debtAmount, store.currency)}*` : ""),
              [
                { id: COM_BUTTONS.purchases, label: "🚚 Autre achat" },
                { id: COM_BUTTONS.stock, label: "📦 Voir stock" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildPurchaseRecap(m)],
      };
    }

    if (op.awaitingField === "confirm") {
      if (isYes(flat, action) || flat === "1") {
        const created = await createPurchase(userId, {
          storeId: store.storeId,
          items: op.items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitCost: it.unitCost ?? 0,
          })),
          supplierName: op.supplierName,
          transportFee: op.transportFee,
          paymentMethod: op.paymentMethod ?? "cash",
          paidAmount: op.paidAmount,
          idempotencyKey: op.idempotencyKey,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Achat enregistré !* (${created.purchaseNumber})\n` +
                `💰 Total : *${formatMoney(created.totalAmount, store.currency)}*` +
                (created.debtAmount > 0
                  ? `\n📝 Dette : *${formatMoney(created.debtAmount, store.currency)}*`
                  : ""),
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildPurchaseRecap(op.paymentMethod ?? "cash")],
      };
    }
  }

  // ---- DÉPENSE EN COURS ----
  if (op.kind === "expense") {
    const buildExpenseRecap = () =>
      btns(
        `🧾 *Dépense (${store.storeName})*\n• ${op.categoryName ?? "Divers"} : *${formatMoney(op.amount ?? 0, store.currency)}*\n• ${friendlyMethodLabel(op.paymentMethod ?? "cash")}\n\nConfirmer ?`,
        [
          { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
          { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
        ],
      );

    if (op.awaitingField === "amount") {
      const amt = parseFrenchNumber(text);
      if (amt === null || amt <= 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Montant de la dépense ?")],
        };
      }
      op.amount = amt;
      op.awaitingField = op.categoryName ? "confirm" : "category";
      comCtx.pendingOp = op;
      if (op.awaitingField === "confirm") {
        return { step: "com_pending", commerceContext: comCtx, messages: [buildExpenseRecap()] };
      }
      return { step: "com_pending", commerceContext: comCtx, messages: [txt("Quel motif ? *(Transport, Loyer)*")] };
    }
    if (op.awaitingField === "category") {
      op.categoryName = sanitizeText(text, 60) || "Divers";
      op.description = op.description || op.categoryName;
      if (ctx.profile?.fastConfirmMode) {
        const res = await createExpense(userId, {
          storeId: store.storeId,
          amount: op.amount ?? 0,
          categoryName: op.categoryName,
          description: op.description,
          paymentMethod: op.paymentMethod ?? "cash",
          idempotencyKey: op.idempotencyKey,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Dépense enregistrée !*\n• ${res.category.name} : *${formatMoney(res.expense.amount, store.currency)}*` +
                (res.cashBalanceAfter !== null
                  ? `\n💵 Solde : ${formatMoney(res.cashBalanceAfter, store.currency)}`
                  : ""),
              [
                { id: COM_BUTTONS.expenses, label: "🧾 Autre dépense" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildExpenseRecap()],
      };
    }
    if (op.awaitingField === "confirm") {
      if (isYes(flat, action) || flat === "1") {
        const res = await createExpense(userId, {
          storeId: store.storeId,
          amount: op.amount ?? 0,
          categoryName: op.categoryName,
          description: op.description,
          paymentMethod: op.paymentMethod ?? "cash",
          idempotencyKey: op.idempotencyKey,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Dépense enregistrée !*\n• ${res.category.name} : *${formatMoney(res.expense.amount, store.currency)}*` +
                (res.cashBalanceAfter !== null
                  ? `\n💵 Solde : ${formatMoney(res.cashBalanceAfter, store.currency)}`
                  : ""),
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildExpenseRecap()],
      };
    }
  }

  // ---- RETRAIT PERSONNEL ----
  if (op.kind === "owner_withdrawal") {
    const buildWithdrawalRecap = () =>
      btns(
        `💼 *Retrait (${store.storeName})*\n• Montant : *${formatMoney(op.amount ?? 0, store.currency)}*\n\nConfirmer ?`,
        [
          { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
          { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
        ],
      );

    if (op.awaitingField === "amount") {
      const amt = parseFrenchNumber(text);
      if (amt === null || amt <= 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Montant du retrait personnel ?")],
        };
      }
      op.amount = amt;
      if (ctx.profile?.fastConfirmMode) {
        const res = await recordOwnerWithdrawal(userId, {
          storeId: store.storeId,
          amount: op.amount,
          paymentMethod: op.paymentMethod ?? "cash",
          reason: op.reason,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Retrait enregistré :* ${formatMoney(res.amount, res.currency)}\n💵 Solde : *${formatMoney(res.balanceAfter, res.currency)}*`,
              [
                { id: COM_BUTTONS.cash, label: "💵 Voir caisse" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildWithdrawalRecap()],
      };
    }
    if (op.awaitingField === "confirm") {
      if (isYes(flat, action) || flat === "1") {
        const res = await recordOwnerWithdrawal(userId, {
          storeId: store.storeId,
          amount: op.amount ?? 0,
          paymentMethod: op.paymentMethod ?? "cash",
          reason: op.reason,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Retrait enregistré :* ${formatMoney(res.amount, res.currency)}\n💵 Solde : *${formatMoney(res.balanceAfter, res.currency)}*`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildWithdrawalRecap()],
      };
    }
  }

  // ---- RÈGLEMENT DETTE CLIENT ----
  if (op.kind === "debt_payment") {
    const buildDebtRecap = () =>
      btns(
        `💵 *Paiement dette*\n• Client : *${op.customerName}*\n• Montant : *${formatMoney(op.amount ?? 0, store.currency)}*\n\nConfirmer ?`,
        [
          { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
          { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
        ],
      );

    if (op.awaitingField === "customer_name") {
      op.customerName = sanitizeText(text, 80);
      if (op.amount === undefined) {
        op.awaitingField = "amount";
        comCtx.pendingOp = op;
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt(`Montant payé par *${op.customerName}* ?`)],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [buildDebtRecap()] };
    }
    if (op.awaitingField === "amount") {
      const amt = parseFrenchNumber(text);
      if (amt === null || amt <= 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Montant invalide ?")],
        };
      }
      op.amount = amt;
      if (ctx.profile?.fastConfirmMode) {
        const res = await recordDebtPayment(userId, {
          storeId: store.storeId,
          customerId: op.customerId,
          customerName: op.customerName,
          amount: op.amount,
          paymentMethod: op.paymentMethod ?? "cash",
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Paiement reçu (${res.customer.name})*\n• Reçu : *${formatMoney(res.paidAmount, res.currency)}*\n• Reste : *${formatMoney(res.remainingDebt, res.currency)}*`,
              [
                { id: COM_BUTTONS.debts, label: "👥 Dettes clients" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [buildDebtRecap()] };
    }

    if (op.awaitingField === "confirm") {
      if (isYes(flat, action) || flat === "1") {
        const res = await recordDebtPayment(userId, {
          storeId: store.storeId,
          customerId: op.customerId,
          customerName: op.customerName,
          amount: op.amount ?? 0,
          paymentMethod: op.paymentMethod ?? "cash",
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Paiement reçu (${res.customer.name})*\n• Reçu : *${formatMoney(res.paidAmount, res.currency)}*\n• Reste : *${formatMoney(res.remainingDebt, res.currency)}*`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [buildDebtRecap()],
      };
    }
  }

  // ---- RÈGLEMENT FOURNISSEUR ----
  if (op.kind === "supplier_payment") {
    const buildSupRecap = () =>
      btns(
        `💵 *Paiement fournisseur*\n• Fournisseur : *${op.supplierName}*\n• Montant : *${formatMoney(op.amount ?? 0, store.currency)}*\n• Mode : ${friendlyMethodLabel(op.paymentMethod ?? "cash")}\n\nConfirmer ?`,
        [
          { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
          { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
        ],
      );

    if (op.awaitingField === "supplier_name") {
      const supName = sanitizeText(text, 80);
      if (supName.length < 2) {
        return { step: "com_pending", commerceContext: comCtx, messages: [txt("Quel fournisseur payer ?")] };
      }
      op.supplierName = supName;
      op.awaitingField = "amount";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt(`Montant payé à *${op.supplierName}* ?`)],
      };
    }
    if (op.awaitingField === "amount") {
      const amt = parseFrenchNumber(text);
      if (amt === null || amt <= 0) {
        return { step: "com_pending", commerceContext: comCtx, messages: [txt("Montant invalide ?")] };
      }
      op.amount = amt;
      op.awaitingField = "payment_method";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns("Mode de règlement ?", [
            { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
            { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
            { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
          ]),
        ],
      };
    }
    if (op.awaitingField === "payment_method") {
      const m = parsePaymentMethodInput(flat, action);
      if (!m || m === "credit") {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            btns("Mode de règlement ?", [
              { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
              { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
              { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
            ]),
          ],
        };
      }
      op.paymentMethod = m;
      if (ctx.profile?.fastConfirmMode) {
        const res = await paySupplierDebt(userId, {
          storeId: store.storeId,
          supplierId: op.supplierId,
          supplierName: op.supplierName,
          amount: op.amount ?? 0,
          paymentMethod: m,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Fournisseur payé (${res.supplier.name})*\n• Payé : *${formatMoney(res.paidAmount, store.currency)}*\n• Reste : *${formatMoney(res.remainingDebt, store.currency)}*`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [buildSupRecap()] };
    }
    if (op.awaitingField === "confirm") {
      if (isYes(flat, action) || flat === "1") {
        const res = await paySupplierDebt(userId, {
          storeId: store.storeId,
          supplierId: op.supplierId,
          supplierName: op.supplierName,
          amount: op.amount ?? 0,
          paymentMethod: op.paymentMethod ?? "cash",
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Fournisseur payé (${res.supplier.name})*\n• Payé : *${formatMoney(res.paidAmount, store.currency)}*\n• Reste : *${formatMoney(res.remainingDebt, store.currency)}*`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      return { step: "com_pending", commerceContext: comCtx, messages: [buildSupRecap()] };
    }
  }

  // ---- TRANSFERT DE STOCK ----
  if (op.kind === "transfer") {
    const buildTransferRecap = () => {
      const fromName = ctx.accessibleStores.find((s) => s.storeId === op.fromStoreId)?.storeName ?? "Source";
      const toName = ctx.accessibleStores.find((s) => s.storeId === op.toStoreId)?.storeName ?? "Destination";
      return btns(
        `🔄 *Transfert de stock*\n• ${op.quantity} ${op.unit ?? "pièce"} × *${op.productName}*\n• *${fromName}* → *${toName}*\n\nConfirmer ?`,
        [
          { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
          { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
        ],
      );
    };

    if (op.awaitingField === "to_store") {
      const targets = ctx.accessibleStores.filter((s) => s.storeId !== op.fromStoreId);
      const idx = /^\d{1,2}$/.test(flat.trim()) ? Number.parseInt(flat.trim(), 10) - 1 : -1;
      const match =
        idx >= 0 && idx < targets.length
          ? targets[idx]
          : targets.find((s) => deaccentLower(s.storeName).includes(flat) && flat.length >= 2);
      if (!match) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            listMsg(
              "Vers quelle boutique transférer ?",
              "Destination",
              targets.map((s) => ({
                id: `com_pick_store_${s.storeId}`,
                label: s.storeName,
                description: s.businessName,
              })),
            ),
          ],
        };
      }
      op.toStoreId = match.storeId;
      op.awaitingField = "product";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [txt("Quel produit transférer ?")] };
    }
    if (op.awaitingField === "product") {
      const fromId = op.fromStoreId ?? store.storeId;
      const prod = await findProductFuzzy(db, fromId, text);
      if (!prod) {
        return { step: "com_pending", commerceContext: comCtx, messages: [txt("Produit introuvable. Réessayez ?")] };
      }
      op.productName = prod.name;
      op.unit = prod.baseUnit;
      op.awaitingField = "quantity";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt(`Quelle quantité de *${prod.name}* ?`)],
      };
    }
    if (op.awaitingField === "quantity") {
      const qty = parseFrenchNumber(text);
      if (qty === null || qty <= 0) {
        return { step: "com_pending", commerceContext: comCtx, messages: [txt("Quantité invalide ?")] };
      }
      op.quantity = qty;
      if (ctx.profile?.fastConfirmMode && op.fromStoreId && op.toStoreId && op.productName) {
        const res = await transferStock(userId, {
          fromStoreId: op.fromStoreId,
          toStoreId: op.toStoreId,
          productName: op.productName,
          quantity: op.quantity,
          unit: op.unit,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Transfert effectué !*\n• ${res.quantityInput} ${res.unitName} *${res.productName}*\n• *${res.fromStoreName}* → *${res.toStoreName}*\n• Reste : ${res.sourceRemainingBase}`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      op.awaitingField = "confirm";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [buildTransferRecap()] };
    }
    if (op.awaitingField === "confirm") {
      if (isYes(flat, action) || flat === "1") {
        if (!op.fromStoreId || !op.toStoreId || !op.productName || !op.quantity) {
          comCtx.pendingOp = undefined;
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [txt("Transfert incomplet. Réessayez.")],
          };
        }
        const res = await transferStock(userId, {
          fromStoreId: op.fromStoreId,
          toStoreId: op.toStoreId,
          productName: op.productName,
          quantity: op.quantity,
          unit: op.unit,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Transfert effectué !*\n• ${res.quantityInput} ${res.unitName} *${res.productName}*\n• *${res.fromStoreName}* → *${res.toStoreName}*\n• Reste : ${res.sourceRemainingBase}`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      return { step: "com_pending", commerceContext: comCtx, messages: [buildTransferRecap()] };
    }
  }

  // ---- AJUSTEMENT / INVENTAIRE PHYSIQUE ----
  if (op.kind === "adjust_stock") {
    if (op.awaitingField === "product") {
      const prod = await findProductFuzzy(db, store.storeId, text);
      if (!prod) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Produit introuvable. Nom exact ?")],
        };
      }
      op.productId = prod.id;
      op.productName = prod.name;
      op.unit = prod.baseUnit;
      op.awaitingField = "quantity";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          txt(`*${prod.name}* (actuel : ${prod.inventory?.quantityBase ?? "N/A"}) — nouvelle quantité ?`),
        ],
      };
    }
    if (op.awaitingField === "quantity") {
      const qty = parseFrenchNumber(text);
      if (qty === null || qty < 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Quantité invalide (≥ 0) ?")],
        };
      }
      op.newQuantity = qty;
      op.awaitingField = "reason";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns("Motif de l'ajustement ?", [
            { id: COM_BUTTONS.reasonInv, label: "📋 Comptage" },
            { id: COM_BUTTONS.reasonBreak, label: "💔 Casse / Perte" },
            { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
          ]),
        ],
      };
    }
    if (op.awaitingField === "reason") {
      let reason = "Inventaire physique";
      if (action === COM_BUTTONS.reasonInv || flat === "1" || flat.includes("comptage")) {
        reason = "Inventaire physique";
      } else if (action === COM_BUTTONS.reasonBreak || flat === "2" || flat.includes("casse") || flat.includes("perte")) {
        reason = "Casse / Perte";
      } else if (isSkip(flat, action) || flat === "3") {
        reason = "Inventaire physique";
      } else if (text.trim() !== "") {
        reason = sanitizeText(text, 150) || "Inventaire physique";
      }
      op.reason = reason;
      const res = await adjustInventory(userId, {
        storeId: store.storeId,
        productId: op.productId!,
        newQuantityBase: op.newQuantity,
        reason: op.reason,
      });
      comCtx.pendingOp = undefined;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `✅ *Stock mis à jour !*\n• *${res.product.name}* : ${res.afterQty} ${res.product.baseUnit} (${res.delta >= 0 ? `+${res.delta}` : res.delta})\n• Motif : ${op.reason}`,
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }
  }

  // ---- AJOUT PRODUIT ----
  if (op.kind === "add_product") {
    if (op.awaitingField === "name") {
      const mQuickProd = text.trim().match(/^(.+?)\s+(\d+(?:[.,]\d+)?(?:\s*(?:k|mille))?)(?:\s+(\d+(?:[.,]\d+)?(?:\s*(?:k|mille))?))?(?:\s+(\d+(?:[.,]\d+)?))?$/i);
      if (mQuickProd && mQuickProd[1].trim().length >= 2) {
        const pName = sanitizeText(mQuickProd[1], 80);
        const sellP = parseFrenchNumber(mQuickProd[2]);
        const costP = mQuickProd[3] ? parseFrenchNumber(mQuickProd[3]) : null;
        const initQ = mQuickProd[4] ? parseFrenchNumber(mQuickProd[4]) : null;
        if (sellP !== null && sellP >= 0) {
          const created = await createProduct(userId, {
            storeId: store.storeId,
            name: pName,
            sellPrice: sellP,
            costPrice: costP,
            initialQuantity: initQ,
            baseUnit: op.baseUnit ?? "pièce",
          });
          comCtx.pendingOp = undefined;
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [
              btns(
                `✅ *Produit ajouté !*\n• *${created.name}* : ${formatMoney(created.sellPrice, store.currency)}` +
                  (created.inventory?.quantityBase !== null && created.inventory?.quantityBase !== undefined
                    ? ` · Stock : ${created.inventory.quantityBase} ${created.baseUnit}`
                    : ""),
                [
                  { id: COM_BUTTONS.addProduct, label: "➕ Autre produit" },
                  { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
                ],
              ),
            ],
          };
        }
      }
      op.name = sanitizeText(text, 80);
      op.awaitingField = "sell_price";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt(`Prix de vente : *${op.name}* ?`)],
      };
    }
    if (op.awaitingField === "sell_price") {
      const p = parseFrenchNumber(text);
      if (p === null || p < 0) {
        return { step: "com_pending", commerceContext: comCtx, messages: [txt("Prix de vente invalide ?")] };
      }
      op.sellPrice = p;
      op.awaitingField = "cost_price";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns("Prix d'achat unitaire ?", [
            { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
          ]),
        ],
      };
    }
    if (op.awaitingField === "cost_price") {
      if (!isSkip(flat, action)) {
        const c = parseFrenchNumber(text);
        if (c !== null && c >= 0) op.costPrice = c;
      }
      op.awaitingField = "initial_stock";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns("Quantité en stock ?", [
            { id: COM_BUTTONS.skip, label: "⏭️ Passer" },
          ]),
        ],
      };
    }
    if (op.awaitingField === "initial_stock") {
      if (!isSkip(flat, action)) {
        const q = parseFrenchNumber(text);
        if (q !== null && q >= 0) op.initialStock = q;
      }
      const created = await createProduct(userId, {
        storeId: store.storeId,
        name: op.name!,
        sellPrice: op.sellPrice!,
        costPrice: op.costPrice ?? null,
        initialQuantity: op.initialStock ?? null,
        baseUnit: op.baseUnit ?? "pièce",
      });
      comCtx.pendingOp = undefined;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `✅ *Produit ajouté !*\n• *${created.name}* : ${formatMoney(created.sellPrice, store.currency)}` +
              (created.inventory?.quantityBase !== null && created.inventory?.quantityBase !== undefined
                ? ` · Stock : ${created.inventory.quantityBase} ${created.baseUnit}`
                : ""),
            [
              { id: COM_BUTTONS.addProduct, label: "➕ Autre produit" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }
  }

  // ---- FERMETURE DE CAISSE ----
  if (op.kind === "close_cash") {
    if (op.awaitingField === "physical_balance") {
      const bal = parseFrenchNumber(text);
      if (bal === null || bal < 0) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Espèces comptées en caisse ?")],
        };
      }
      const res = await closeCashSession(userId, {
        storeId: store.storeId,
        registerType: "cash",
        physicalBalance: bal,
        note: "Fermeture via WhatsApp",
      });
      comCtx.pendingOp = undefined;
      const ecartLine =
        Math.abs(res.discrepancy) < 0.01
          ? "✅ Aucun écart."
          : res.discrepancy < 0
            ? `⚠️ Manquant : -${formatMoney(Math.abs(res.discrepancy), store.currency)}`
            : `ℹ️ Excédent : +${formatMoney(res.discrepancy, store.currency)}`;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🔒 *Caisse fermée*\n• Théorique : ${formatMoney(res.theoreticalBalance, store.currency)}\n• Compté : ${formatMoney(res.physicalBalance, store.currency)}\n${ecartLine}`,
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }
  }

  // ---- AJOUT EMPLOYÉ ----
  if (op.kind === "add_employee") {
    if (op.awaitingField === "name") {
      const digitsMatch = text.match(/(\+?\d[\d\s-]{7,18}\d)/);
      if (digitsMatch) {
        const inlinePhone = canonWaPhoneDigits(digitsMatch[1]);
        const inlineName = sanitizeText(text.replace(digitsMatch[1], ""), 80);
        if (inlinePhone.length >= 8 && inlineName.length >= 2) {
          op.name = inlineName;
          op.phone = inlinePhone;
          op.awaitingField = "role";
          comCtx.pendingOp = op;
          return {
            step: "com_pending",
            commerceContext: comCtx,
            messages: [
              btns(`Quel rôle pour *${op.name}* ?`, [
                { id: "com_role_seller", label: "🛒 Vendeur" },
                { id: "com_role_manager", label: "🔑 Responsable" },
              ]),
            ],
          };
        }
      }
      op.name = sanitizeText(text, 80);
      op.awaitingField = "phone";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt(`Numéro WhatsApp de *${op.name}* ?`)],
      };
    }
    if (op.awaitingField === "phone") {
      const digits = canonWaPhoneDigits(text);
      if (digits.length < 8) {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Numéro invalide *(ex : 237699001122)*")],
        };
      }
      op.phone = digits;
      op.awaitingField = "role";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(`Quel rôle pour *${op.name}* ?`, [
            { id: "com_role_seller", label: "🛒 Vendeur" },
            { id: "com_role_manager", label: "🔑 Responsable" },
          ]),
        ],
      };
    }
    if (op.awaitingField === "role") {
      const role: "seller" | "manager" =
        action === "com_role_manager" || flat === "2" || flat.includes("responsable") || flat.includes("manager")
          ? "manager"
          : "seller";
      const res = await inviteEmployee(store.ownerId, {
        businessId: store.businessId,
        storeId: store.storeId,
        name: op.name!,
        phone: op.phone!,
        role,
      });
      comCtx.pendingOp = undefined;
      const inviteNotice = res.whatsappInviteSent
        ? `📩 Invitation WhatsApp envoyée (*${res.member.phone}*).`
        : `ℹ️ Partagez ce lien :\n${res.inviteWaLink}`;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `✅ *${res.member.displayName}* ajouté (${role === "manager" ? "Responsable" : "Vendeur"}).\n${inviteNotice}`,
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }
  }

  // ---- AJOUT BOUTIQUE ----
  if (op.kind === "add_store") {
    if (op.awaitingField === "name") {
      op.storeName = sanitizeText(text, 80);
      op.awaitingField = "location";
      comCtx.pendingOp = op;
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Ville ou quartier ?")],
      };
    }
    if (op.awaitingField === "location") {
      const created = await createStore(userId, {
        businessId: op.businessId ?? store.businessId,
        name: op.storeName!,
        location: sanitizeText(text, 100),
      });
      await switchActiveStore(userId, created.id);
      comCtx.activeStoreId = created.id;
      comCtx.pendingOp = undefined;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`✅ Boutique *${created.name}* créée !`, [
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }
  }

  // ---- AJOUT COMMERCE ----
  if (op.kind === "add_business") {
    if (op.awaitingField === "name") {
      const name = sanitizeText(text, 100);
      if (name.length < 2) {
        return { step: "com_pending", commerceContext: comCtx, messages: [txt("Nom du nouveau commerce ?")] };
      }
      op.businessName = name;
      op.awaitingField = "activity";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [txt("Activité principale ?")] };
    }
    if (op.awaitingField === "activity") {
      op.activityType = sanitizeText(text || "Commerce général", 80);
      op.awaitingField = "city";
      comCtx.pendingOp = op;
      return { step: "com_pending", commerceContext: comCtx, messages: [txt("Ville ou quartier ?")] };
    }
    if (op.awaitingField === "city") {
      const city = sanitizeText(text || "Douala", 80);
      const created = await createBusinessWithStore(userId, {
        businessName: op.businessName!,
        activityType: op.activityType,
        city,
      });
      await switchActiveStore(userId, created.store.id);
      comCtx.activeBusinessId = created.business.id;
      comCtx.activeStoreId = created.store.id;
      comCtx.pendingOp = undefined;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`✅ Commerce *${created.business.name}* créé !`, [
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }
  }

  // ---- LOT MULTI-OPÉRATIONS ----
  if (op.kind === "batch") {
    if (isYes(flat, action) || flat === "1") {
      const results: string[] = [];
      for (const item of op.operations) {
        if (item.kind === "sale") {
          const p = item.payload as {
            items: Array<{ productName: string; quantity: number; unit: string; unitPrice?: number }>;
            payments: Array<{ method: PaymentMethodKind; amount?: number }>;
            customerName?: string;
          };
          const resolvedItems: Array<{
            productId?: string;
            productName: string;
            quantity: number;
            unit: string;
            unitPrice: number;
          }> = [];
          for (const it of p.items) {
            const found = await findProductFuzzy(db, store.storeId, it.productName);
            resolvedItems.push({
              productId: found?.id,
              productName: found?.name ?? it.productName,
              quantity: it.quantity,
              unit: it.unit,
              unitPrice: it.unitPrice ?? found?.sellPrice ?? 0,
            });
          }
          const total = resolvedItems.reduce((a, b) => a + b.quantity * b.unitPrice, 0);
          const s = await createSale(userId, {
            storeId: store.storeId,
            items: resolvedItems,
            payments:
              p.payments.length > 0
                ? p.payments.map((pay) => ({ method: pay.method, amount: pay.amount ?? total }))
                : [{ method: "cash", amount: total }],
            customerName: p.customerName,
            autoCreateMissingProduct: true,
          });
          results.push(`✅ Vente ${formatMoney(s.sale.totalAmount, store.currency)}`);
        } else if (item.kind === "expense") {
          const p = item.payload as { amount?: number; categoryName?: string; description?: string };
          const e = await createExpense(userId, {
            storeId: store.storeId,
            amount: p.amount ?? 0,
            categoryName: p.categoryName,
            description: p.description,
          });
          results.push(`✅ Dépense ${e.expense.categoryName} ${formatMoney(e.expense.amount, store.currency)}`);
        } else if (item.kind === "owner_withdrawal") {
          const p = item.payload as { amount?: number; reason?: string };
          const w = await recordOwnerWithdrawal(userId, {
            storeId: store.storeId,
            amount: p.amount ?? 0,
            reason: p.reason,
          });
          results.push(`✅ Retrait ${formatMoney(w.amount, store.currency)}`);
        } else if (item.kind === "debt_payment") {
          const p = item.payload as { customerName?: string; amount?: number };
          const d = await recordDebtPayment(userId, {
            storeId: store.storeId,
            customerName: p.customerName,
            amount: p.amount ?? 0,
          });
          results.push(`✅ Règlement ${d.customer.name} ${formatMoney(d.paidAmount, store.currency)}`);
        }
      }
      comCtx.pendingOp = undefined;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`🎉 *Opérations enregistrées :*\n${results.join("\n")}`, [
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }
    return {
      step: "com_pending",
      commerceContext: comCtx,
      messages: [
        btns(
          `📋 *${op.operations.length} opérations :*\n${op.operations.map((o) => o.summary).join("\n")}\n\nValider ?`,
          [
            { id: COM_BUTTONS.confirm, label: "✅ Tout valider" },
            { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
          ],
        ),
      ],
    };
  }

  // ---- ANNULATION DERNIÈRE VENTE ----
  if (op.kind === "cancel_sale") {
    if (isYes(flat, action) || flat === "1") {
      const cancelled = await cancelOrRefundSale(userId, {
        saleId: op.saleId!,
        mode: "cancelled",
        reason: op.reason || "Annulée par le gérant via WhatsApp",
      });
      comCtx.pendingOp = undefined;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`✅ Vente *${cancelled.receiptNumber}* annulée.`, [
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }
    return {
      step: "com_pending",
      commerceContext: comCtx,
      messages: [
        btns(`⚠️ Annuler la vente *${op.receiptNumber ?? ""}* ?`, [
          { id: COM_BUTTONS.confirm, label: "✅ Annuler vente" },
          { id: COM_BUTTONS.cancel, label: "❌ Garder" },
        ]),
      ],
    };
  }

  comCtx.pendingOp = undefined;
  return {
    step: "com_home",
    commerceContext: comCtx,
    messages: [txt("Opération réinitialisée."), ...formatCommerceMenu(ctx)],
  };
}

async function executeParsedIntent(
  parsed: ParsedCommerceIntent,
  input: CommerceDispatchInput,
  ctx: UserCommerceContext,
  store: StoreMemberAccess,
  comCtx: CommerceSessionContext,
  options?: { directMode?: boolean },
): Promise<CommerceDispatchOutput> {
  const directMode = Boolean(options?.directMode);
  const { userId } = input;

  switch (parsed.intent) {
    case "show_commerce_menu":
      return { step: "com_home", commerceContext: comCtx, messages: formatCommerceMenu(ctx) };

    case "switch_store": {
      if (parsed.targetStoreName) {
        const needle = deaccentLower(parsed.targetStoreName);
        const match = ctx.accessibleStores.find(
          (s) => deaccentLower(s.storeName).includes(needle) || deaccentLower(s.businessName).includes(needle),
        );
        if (match) {
          await switchActiveStore(userId, match.storeId);
          comCtx.activeStoreId = match.storeId;
          comCtx.activeBusinessId = match.businessId;
          const refreshed = await resolveUserCommerceContext(userId, match.storeId);
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [
              txt(`📍 Actif : *${match.storeName}* (${match.businessName}).`),
              ...formatCommerceMenu(refreshed),
            ],
          };
        }
      }
      if (ctx.accessibleStores.length <= 1) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(`1 boutique : *${store.storeName}*.`, [
              ...(store.role === "owner"
                ? [
                    { id: COM_BUTTONS.addStore, label: "➕ Ajouter boutique" },
                    { id: COM_BUTTONS.addBusiness, label: "🏢 Nouveau commerce" },
                  ]
                : []),
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ]),
          ],
        };
      }
      return {
        step: "com_switch_store",
        commerceContext: comCtx,
        messages: [
          listMsg(
            "Choisir une boutique :",
            "Mes boutiques",
            ctx.accessibleStores.map((s) => ({
              id: `com_pick_store_${s.storeId}`,
              label: s.storeName,
              description: `${s.businessName} · ${s.role === "owner" ? "Propriétaire" : s.role === "manager" ? "Responsable" : "Vendeur"}`,
            })),
          ),
        ],
      };
    }

    case "create_sale": {
      const items = parsed.items.map((it) => ({
        productName: it.productName,
        quantity: it.quantity,
        unit: it.unit || "pièce",
        unitPrice: it.unitPrice,
        discountAmount: it.discountAmount,
      }));
      // Résoudre montants de paiements si partiels ou uniques
      for (const it of items) {
        if (it.unitPrice === undefined) {
          const found = await findProductFuzzy(db, store.storeId, it.productName);
          if (found) it.unitPrice = found.sellPrice;
        }
      }
      const totalApprox = items.reduce((a, b) => a + b.quantity * (b.unitPrice ?? 0), 0);
      const payments = parsed.payments
        .filter((p) => p.amount !== undefined || parsed.payments.length === 1)
        .map((p) => ({
          method: p.method,
          amount: p.amount ?? roundMoney(totalApprox, store.currency),
        }));

      const pendingSale: Extract<PendingCommerceOp, { kind: "sale" }> = {
        kind: "sale",
        storeId: store.storeId,
        items,
        payments,
        customerName: parsed.customerName,
        discountAmount: parsed.discountAmount,
        idempotencyKey: randomUUID(),
      };
      return resolvePendingSaleStep(pendingSale, store, ctx, comCtx, { directComplete: directMode && payments.length > 0 });
    }

    case "create_purchase": {
      if (!store.permissions.canManagePurchases) {
        throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou propriétaire.");
      }
      const first = parsed.items[0];
      if (!first || first.unitCost === undefined) {
        comCtx.pendingOp = {
          kind: "purchase",
          storeId: store.storeId,
          items: parsed.items,
          supplierName: parsed.supplierName,
          transportFee: parsed.transportFee,
          paymentMethod: parsed.paymentMethod,
          awaitingField: "unit_cost",
          pendingItemIndex: 0,
          idempotencyKey: randomUUID(),
        };
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt(`Coût unitaire : *${first?.productName ?? "ce produit"}* ?`)],
        };
      }
      comCtx.pendingOp = {
        kind: "purchase",
        storeId: store.storeId,
        items: parsed.items,
        supplierName: parsed.supplierName,
        transportFee: parsed.transportFee,
        paymentMethod: parsed.paymentMethod ?? "cash",
        awaitingField: parsed.paymentMethod ? "confirm" : "payment_method",
        idempotencyKey: randomUUID(),
      };
      if (ctx.profile?.fastConfirmMode || (directMode && parsed.items.every((it) => it.unitCost !== undefined))) {
        const method = parsed.paymentMethod ?? "cash";
        const created = await createPurchase(userId, {
          storeId: store.storeId,
          items: parsed.items.map((it) => ({
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitCost: it.unitCost ?? 0,
          })),
          supplierName: parsed.supplierName,
          transportFee: parsed.transportFee,
          paymentMethod: method,
          paidAmount: parsed.paidAmount,
          idempotencyKey: comCtx.pendingOp.idempotencyKey,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Achat enregistré !* (${created.purchaseNumber})\n` +
                `• ${first.quantity} ${first.unit} × *${first.productName}*\n` +
                `💰 Total : *${formatMoney(created.totalAmount, store.currency)}* (${friendlyMethodLabel(method)})` +
                (created.debtAmount > 0 ? `\n📝 Dette : *${formatMoney(created.debtAmount, store.currency)}*` : ""),
              [
                { id: COM_BUTTONS.purchases, label: "🚚 Autre achat" },
                { id: COM_BUTTONS.stock, label: "📦 Voir stock" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      if (parsed.paymentMethod) {
        const total = roundMoney(
          parsed.items.reduce((a, b) => a + b.quantity * (b.unitCost ?? 0), 0) + (parsed.transportFee ?? 0),
          store.currency,
        );
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            btns(
              `🚚 *Achat (${store.storeName})*\n• ${first.quantity} ${first.unit} × *${first.productName}* à ${formatMoney(first.unitCost, store.currency)}\n💰 Total : *${formatMoney(total, store.currency)}*\n\nConfirmer ?`,
              [
                { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
                { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
              ],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns("Comment payé cet achat ?", [
            { id: COM_BUTTONS.payCash, label: "💵 Espèces" },
            { id: COM_BUTTONS.payMomo, label: "📱 Mobile Money" },
            { id: COM_BUTTONS.payCredit, label: "📝 À crédit" },
          ]),
        ],
      };
    }

    case "create_expense": {
      if (!store.permissions.canManageExpenses) {
        throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou propriétaire.");
      }
      const pending: Extract<PendingCommerceOp, { kind: "expense" }> = {
        kind: "expense",
        storeId: store.storeId,
        amount: parsed.amount,
        categoryName: parsed.categoryName,
        description: parsed.description,
        paymentMethod: parsed.paymentMethod ?? "cash",
        awaitingField:
          parsed.amount === undefined
            ? "amount"
            : !parsed.categoryName
              ? "category"
              : "confirm",
        idempotencyKey: randomUUID(),
      };
      comCtx.pendingOp = pending;
      if (pending.awaitingField === "amount") {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Montant de la dépense ?")],
        };
      }
      if (pending.awaitingField === "category") {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Quel motif ? *(Transport, Loyer)*")],
        };
      }
      if (ctx.profile?.fastConfirmMode || directMode) {
        const res = await createExpense(userId, {
          storeId: store.storeId,
          amount: pending.amount ?? 0,
          categoryName: pending.categoryName,
          description: pending.description,
          paymentMethod: pending.paymentMethod ?? "cash",
          idempotencyKey: pending.idempotencyKey,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Dépense enregistrée !*\n• ${res.category.name} : *${formatMoney(res.expense.amount, store.currency)}*` +
                (res.cashBalanceAfter !== null
                  ? `\n💵 Solde : ${formatMoney(res.cashBalanceAfter, store.currency)}`
                  : ""),
              [
                { id: COM_BUTTONS.expenses, label: "🧾 Autre dépense" },
                { id: COM_BUTTONS.cash, label: "💵 Voir caisse" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(
            `🧾 *Dépense (${store.storeName})*\n• ${pending.categoryName ?? "Divers"} : *${formatMoney(pending.amount ?? 0, store.currency)}*\n• ${friendlyMethodLabel(pending.paymentMethod ?? "cash")}\n\nConfirmer ?`,
            [
              { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
              { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
            ],
          ),
        ],
      };
    }

    case "owner_withdrawal": {
      if (!store.permissions.canWithdrawCash) {
        throw new CommerceError(403, "FORBIDDEN", "Réservé au propriétaire.");
      }
      const pending: Extract<PendingCommerceOp, { kind: "owner_withdrawal" }> = {
        kind: "owner_withdrawal",
        storeId: store.storeId,
        amount: parsed.amount,
        reason: parsed.reason,
        paymentMethod: parsed.paymentMethod ?? "cash",
        awaitingField: parsed.amount === undefined ? "amount" : "confirm",
        idempotencyKey: randomUUID(),
      };
      comCtx.pendingOp = pending;
      if (pending.awaitingField === "amount") {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Montant du retrait personnel ?")],
        };
      }
      if (ctx.profile?.fastConfirmMode || directMode) {
        const res = await recordOwnerWithdrawal(userId, {
          storeId: store.storeId,
          amount: pending.amount ?? 0,
          paymentMethod: pending.paymentMethod ?? "cash",
          reason: pending.reason,
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Retrait enregistré :* ${formatMoney(res.amount, res.currency)}\n💵 Solde : *${formatMoney(res.balanceAfter, res.currency)}*`,
              [
                { id: COM_BUTTONS.cash, label: "💵 Voir caisse" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(
            `💼 *Retrait (${store.storeName})*\n• Montant : *${formatMoney(pending.amount ?? 0, store.currency)}*\n\nConfirmer ?`,
            [
              { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
              { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
            ],
          ),
        ],
      };
    }

    case "debt_payment": {
      const pending: Extract<PendingCommerceOp, { kind: "debt_payment" }> = {
        kind: "debt_payment",
        storeId: store.storeId,
        customerName: parsed.customerName,
        amount: parsed.amount,
        paymentMethod: parsed.paymentMethod ?? "cash",
        awaitingField: !parsed.customerName
          ? "customer_name"
          : parsed.amount === undefined
            ? "amount"
            : "confirm",
      };
      comCtx.pendingOp = pending;
      if (pending.awaitingField === "customer_name") {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Quel client a payé ?")],
        };
      }
      if (pending.awaitingField === "amount") {
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt(`Montant payé par *${pending.customerName}* ?`)],
        };
      }
      if (ctx.profile?.fastConfirmMode || directMode) {
        const res = await recordDebtPayment(userId, {
          storeId: store.storeId,
          customerName: pending.customerName,
          amount: pending.amount ?? 0,
          paymentMethod: pending.paymentMethod ?? "cash",
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Paiement reçu (${res.customer.name})*\n• Reçu : *${formatMoney(res.paidAmount, res.currency)}*\n• Reste : *${formatMoney(res.remainingDebt, res.currency)}*`,
              [
                { id: COM_BUTTONS.debts, label: "👥 Dettes clients" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(
            `💵 *Paiement dette*\n• Client : *${pending.customerName}*\n• Montant : *${formatMoney(pending.amount ?? 0, store.currency)}*\n\nConfirmer ?`,
            [
              { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
              { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
            ],
          ),
        ],
      };
    }

    case "record_customer_debt": {
      const res = await createCustomerWithOptionalDebt(userId, {
        storeId: store.storeId,
        name: parsed.customerName,
        initialDebtAmount: parsed.amount,
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `✅ Créance enregistrée pour *${res.customer.name}* : *${formatMoney(parsed.amount, store.currency)}*.`,
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "transfer_stock": {
      if (!store.permissions.canTransferStock) {
        throw new CommerceError(403, "FORBIDDEN", "Vous n'êtes pas autorisé à transférer du stock.");
      }
      const fromMatch = parsed.fromStoreName
        ? ctx.accessibleStores.find((s) =>
            deaccentLower(s.storeName).includes(deaccentLower(parsed.fromStoreName!)),
          )
        : store;
      const others = ctx.accessibleStores.filter((s) => s.storeId !== (fromMatch?.storeId ?? store.storeId));
      const toMatch = parsed.toStoreName
        ? ctx.accessibleStores.find((s) =>
            deaccentLower(s.storeName).includes(deaccentLower(parsed.toStoreName!)),
          )
        : others.length === 1
          ? others[0]
          : undefined;

      if (!fromMatch || !toMatch || !parsed.productName || !parsed.quantity) {
        comCtx.pendingOp = {
          kind: "transfer",
          fromStoreId: fromMatch?.storeId ?? store.storeId,
          toStoreId: toMatch?.storeId,
          productName: parsed.productName,
          quantity: parsed.quantity,
          unit: parsed.unit ?? "pièce",
          awaitingField: !toMatch ? "to_store" : !parsed.productName ? "product" : "quantity",
        };
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [
            txt(
              !toMatch
                ? "Vers quelle boutique transférer ?"
                : !parsed.productName
                  ? "Quel produit transférer ?"
                  : `Quelle quantité de *${parsed.productName}* ?`,
            ),
          ],
        };
      }

      if (ctx.profile?.fastConfirmMode || directMode) {
        const res = await transferStock(userId, {
          fromStoreId: fromMatch.storeId,
          toStoreId: toMatch.storeId,
          productName: parsed.productName,
          quantity: parsed.quantity,
          unit: parsed.unit ?? "pièce",
        });
        comCtx.pendingOp = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Transfert effectué !*\n• ${res.quantityInput} ${res.unitName} *${res.productName}*\n• *${res.fromStoreName}* → *${res.toStoreName}*\n• Reste : ${res.sourceRemainingBase}`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }

      comCtx.pendingOp = {
        kind: "transfer",
        fromStoreId: fromMatch.storeId,
        toStoreId: toMatch.storeId,
        productName: parsed.productName,
        quantity: parsed.quantity,
        unit: parsed.unit ?? "pièce",
        awaitingField: "confirm",
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(
            `🔄 *Confirmer le transfert de stock ?*\n• ${parsed.quantity} ${parsed.unit ?? "pièce"} × *${parsed.productName}*\n• De *${fromMatch.storeName}* → vers *${toMatch.storeName}*`,
            [
              { id: COM_BUTTONS.confirm, label: "✅ Confirmer" },
              { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
            ],
          ),
        ],
      };
    }

    case "add_stock": {
      if (!store.permissions.canManagePurchases && !store.permissions.canAdjustStock) {
        throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou propriétaire.");
      }
      const lines: string[] = [];
      for (const it of parsed.items) {
        const existing = await findProductFuzzy(db, store.storeId, it.productName);
        if (existing) {
          const factor = await resolveUnitFactor(db, existing.id, existing.baseUnit, it.unit);
          const deltaBase = Math.round(it.quantity * factor.factorToBase * 10000) / 10000;
          const adj = await adjustInventory(userId, {
            storeId: store.storeId,
            productId: existing.id,
            deltaBase,
            reason: "Entrée de stock",
          });
          comCtx.lastStockMove = {
            productId: existing.id,
            productName: existing.name,
            deltaBase: adj.delta,
            unit: existing.baseUnit,
          };
          lines.push(
            `• *${existing.name}* : +${deltaBase} ${existing.baseUnit} → Stock *${adj.afterQty}*`,
          );
        } else {
          const cleanName = it.productName.charAt(0).toUpperCase() + it.productName.slice(1);
          const created = await createProduct(userId, {
            storeId: store.storeId,
            name: cleanName,
            sellPrice: it.unitCost ? Math.round(it.unitCost * 1.25) : 0,
            costPrice: it.unitCost ?? null,
            initialQuantity: it.quantity,
            baseUnit: it.unit || "pièce",
          });
          comCtx.lastStockMove = {
            productId: created.id,
            productName: created.name,
            deltaBase: it.quantity,
            unit: created.baseUnit,
          };
          lines.push(
            `• *${created.name}* (nouveau) : *${it.quantity} ${created.baseUnit}*`,
          );
        }
      }
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`✅ *Stock ajouté !*\n${lines.join("\n")}`, [
            { id: COM_BUTTONS.stockIn, label: "📥 Autre entrée" },
            { id: COM_BUTTONS.undoLastMove, label: "↩️ Annuler" },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    case "adjust_stock": {
      if (!store.permissions.canAdjustStock) {
        throw new CommerceError(403, "FORBIDDEN", "Ajustement réservé au responsable ou propriétaire.");
      }
      const existing = await findProductFuzzy(db, store.storeId, parsed.productName);
      if (!existing) {
        comCtx.pendingOp = {
          kind: "adjust_stock",
          storeId: store.storeId,
          newQuantity: parsed.quantity,
          reason: parsed.reason ?? "Inventaire physique",
          awaitingField: "product",
        };
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt(`Produit introuvable : *${parsed.productName}*. Nom exact ?`)],
        };
      }
      const factor = await resolveUnitFactor(db, existing.id, existing.baseUnit, parsed.unit);
      const qtyBase = Math.round(parsed.quantity * factor.factorToBase * 10000) / 10000;
      const reason =
        parsed.reason || (parsed.mode === "remove" ? "Casse / Perte" : "Inventaire physique");
      const res = await adjustInventory(userId, {
        storeId: store.storeId,
        productId: existing.id,
        ...(parsed.mode === "set"
          ? { newQuantityBase: qtyBase }
          : { deltaBase: parsed.mode === "remove" ? -qtyBase : qtyBase }),
        reason,
      });
      comCtx.lastStockMove = {
        productId: existing.id,
        productName: existing.name,
        deltaBase: res.delta,
        unit: existing.baseUnit,
      };
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `✅ *Stock mis à jour !*\n• *${res.product.name}* : *${res.afterQty} ${res.product.baseUnit}* (${res.delta >= 0 ? `+${res.delta}` : res.delta})\n• Motif : ${reason}`,
            [
              { id: COM_BUTTONS.undoLastMove, label: "↩️ Annuler" },
              { id: COM_BUTTONS.stock, label: "📦 Voir stock" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }

    case "open_cash": {
      const opened = await openCashSession(userId, {
        storeId: store.storeId,
        registerType: "cash",
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🔓 *Caisse ouverte* (${formatMoney(opened.session.openingBalance, store.currency)})`,
            [
              { id: COM_BUTTONS.closeCash, label: "🔒 Fermer caisse" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }

    case "close_cash": {
      if (parsed.physicalBalance === undefined) {
        comCtx.pendingOp = { kind: "close_cash", storeId: store.storeId, awaitingField: "physical_balance" };
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt("Espèces comptées en caisse ?")],
        };
      }
      const res = await closeCashSession(userId, {
        storeId: store.storeId,
        registerType: "cash",
        physicalBalance: parsed.physicalBalance,
        note: "Fermeture via WhatsApp",
      });
      const ecartLine =
        Math.abs(res.discrepancy) < 0.01
          ? "✅ Aucun écart."
          : res.discrepancy < 0
            ? `⚠️ Manquant : -${formatMoney(Math.abs(res.discrepancy), store.currency)}`
            : `ℹ️ Excédent : +${formatMoney(res.discrepancy, store.currency)}`;
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🔒 *Caisse fermée*\n• Théorique : ${formatMoney(res.theoreticalBalance, store.currency)}\n• Compté : ${formatMoney(res.physicalBalance, store.currency)}\n${ecartLine}`,
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "query_stock": {
      if (parsed.productName) {
        const found = await findProductFuzzy(db, store.storeId, parsed.productName);
        if (!found) {
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [
              txt(`Je n'ai pas trouvé « ${parsed.productName} » dans votre boutique *${store.storeName}*.`),
            ],
          };
        }
        const qty = found.inventory?.quantityBase;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              qty !== null && qty !== undefined
                ? `📦 Il vous reste *${qty} ${found.baseUnit}* de *${found.name}* dans votre boutique *${store.storeName}* (prix vente : ${formatMoney(found.sellPrice, store.currency)}).`
                : `📦 *${found.name}* (${store.storeName}) : stock initial non encore renseigné (prix vente : ${formatMoney(found.sellPrice, store.currency)}).`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }

      const products = await listStoreProducts(userId, store.storeId);
      if (products.length === 0) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(`Aucun produit dans *${store.storeName}* pour le moment.`, [
              ...(store.permissions.canManagePurchases || store.permissions.canAdjustStock
                ? [{ id: COM_BUTTONS.stockIn, label: "📥 Entrée stock" }]
                : []),
              ...(store.permissions.canEditPrices
                ? [{ id: COM_BUTTONS.addProduct, label: "➕ Ajouter produit" }]
                : []),
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ]),
          ],
        };
      }

      const lines = products.slice(0, 15).map((p) => {
        const q = p.inventory?.quantityBase;
        const stockStr = q !== null && q !== undefined ? `${q} ${p.baseUnit}` : "non renseigné";
        const warn = q !== null && q !== undefined && q <= p.minStockThreshold ? " ⚠️" : "";
        return `• *${p.name}* : ${stockStr}${warn} (${formatMoney(p.sellPrice, store.currency)})`;
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`📦 *Stock — ${store.storeName}* (${products.length} produits)\n\n${lines.join("\n")}`, [
            ...(store.permissions.canManagePurchases || store.permissions.canAdjustStock
              ? [{ id: COM_BUTTONS.stockIn, label: "📥 Entrée stock" }]
              : []),
            ...(store.permissions.canAdjustStock
              ? [{ id: COM_BUTTONS.adjustStock, label: "📋 Inventaire" }]
              : []),
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    case "query_low_stock": {
      const { outOfStock, lowStock } = await getLowAndOutOfStockProducts(store.ownerId, store.storeId);
      if (outOfStock.length === 0 && lowStock.length === 0) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [txt(`✅ Aucun produit en rupture ou stock faible dans *${store.storeName}*.`)],
        };
      }
      const lines = [
        ...outOfStock.map((p) => `🔴 *${p.name}* : RUPTURE (${p.quantityBase} ${p.baseUnit})`),
        ...lowStock.map((p) => `🟠 *${p.name}* : ${p.quantityBase} ${p.baseUnit} (seuil ${p.minStockThreshold})`),
      ];
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`⚠️ *Alertes Stock — ${store.storeName}*\n\n${lines.slice(0, 15).join("\n")}`, [
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    case "query_cash": {
      if (!store.permissions.canViewProfits && store.role === "seller") {
        throw new CommerceError(
          403,
          "CASH_FORBIDDEN",
          "Le solde global des caisses est réservé au responsable ou au propriétaire.",
        );
      }
      const [summary, openSession] = await Promise.all([
        getCashSummary(userId, store.storeId),
        db.comCashSession.findFirst({
          where: { storeId: store.storeId, status: "open" },
          select: { id: true },
        }),
      ]);
      const regLines = summary.registers.map(
        (r) =>
          `• *${r.name}* : ${r.currentBalance !== null ? formatMoney(r.currentBalance, r.currency) : "Non renseigné"}`,
      );
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `💵 *Caisses — ${summary.storeName}*\n\n${regLines.join("\n")}\n\n💰 *Total :* ${formatMoney(summary.totalBalance, summary.currency)}`,
            openSession
              ? [
                  { id: COM_BUTTONS.closeCash, label: "🔒 Fermer caisse" },
                  { id: COM_BUTTONS.withdrawal, label: "💼 Retrait perso" },
                  { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
                ]
              : [
                  { id: COM_BUTTONS.openCash, label: "🔓 Ouvrir caisse" },
                  { id: COM_BUTTONS.closeCash, label: "🔒 Fermer caisse" },
                  { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
                ],
          ),
        ],
      };
    }

    case "query_report": {
      if (!store.permissions.canViewProfits) {
        throw new CommerceError(
          403,
          "PROFITS_FORBIDDEN",
          "Désolé, la consultation des bénéfices et bilans financiers est réservée au propriétaire.",
        );
      }
      if (parsed.consolidated) {
        const rep = await getConsolidatedReport(store.ownerId, { period: parsed.period });
        const storeLines = rep.storeBreakdowns.map(
          (s, i) =>
            `${i + 1}. *${s.storeName}* : CA ${formatMoney(s.kpis.revenue, s.currency)} · Bénéfice ${formatMoney(s.kpis.estimatedNetProfit, s.currency)}`,
        );
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `📊 *Bilan Consolidé (${rep.periodLabel})*\n` +
                `• Chiffre d'affaires : *${formatMoney(rep.kpis.revenue, rep.currency)}*\n` +
                `• Marge brute : ${formatMoney(rep.kpis.grossMargin, rep.currency)}\n` +
                `• Dépenses : ${formatMoney(rep.kpis.expenses, rep.currency)}\n` +
                `• *Bénéfice net estimé : ${formatMoney(rep.kpis.estimatedNetProfit, rep.currency)}*\n` +
                `• Trésorerie caisses : ${formatMoney(rep.kpis.treasuryBalance, rep.currency)}\n` +
                `• Valeur du stock : ${formatMoney(rep.kpis.stockValue, rep.currency)}\n\n` +
                `*Par boutique :*\n${storeLines.join("\n")}`,
              [
                { id: COM_BUTTONS.exportPdf, label: "📄 Bilan PDF" },
                { id: COM_BUTTONS.exportExcel, label: "📊 Fichier Excel" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }

      const rep = await getStoreDashboardReport(userId, store.storeId, parsed.period);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `📊 *Bilan ${rep.storeName} (${rep.periodLabel})*\n` +
              `• Ventes (${rep.salesCount}) : *${formatMoney(rep.kpis.revenue, rep.currency)}*\n` +
              `• Argent encaissé : ${formatMoney(rep.kpis.cashCollected, rep.currency)}\n` +
              `• Coût des ventes : ${formatMoney(rep.kpis.cogs, rep.currency)}\n` +
              `• Marge brute : ${formatMoney(rep.kpis.grossMargin, rep.currency)}\n` +
              `• Dépenses (${rep.expensesCount}) : ${formatMoney(rep.kpis.expenses, rep.currency)}\n` +
              `• *Bénéfice net estimé : ${formatMoney(rep.kpis.estimatedNetProfit, rep.currency)}*\n` +
              `• En caisse : ${formatMoney(rep.kpis.treasuryBalance, rep.currency)}\n` +
              `• Valeur du stock : ${formatMoney(rep.kpis.stockValue, rep.currency)}\n` +
              `• Créances clients : ${formatMoney(rep.kpis.customerReceivables, rep.currency)}`,
            [
              { id: COM_BUTTONS.exportPdf, label: "📄 Bilan PDF" },
              { id: COM_BUTTONS.reportConsolidated, label: "🌐 Toutes boutiques" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }

    case "query_expenses": {
      if (!store.permissions.canViewProfits) {
        throw new CommerceError(403, "FORBIDDEN", "Consultation des dépenses réservée au propriétaire.");
      }
      const rep = await getExpensesBreakdownReport({
        ownerId: store.ownerId,
        storeId: store.storeId,
        period: parsed.period,
      });
      const lines = rep.categories.map(
        (c) => `• *${c.categoryName}* : ${formatMoney(c.total, store.currency)} (${c.count})`,
      );
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🧾 *Dépenses ${store.storeName} (${rep.periodLabel})*\nTotal : *${formatMoney(rep.grandTotal, store.currency)}*\n\n${lines.join("\n") || "Aucune dépense sur cette période."}`,
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "query_debtors": {
      if (parsed.customerName) {
        const sum = await getCustomerDebtSummary(userId, {
          storeId: store.storeId,
          customerName: parsed.customerName,
        });
        if (!sum) {
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [txt(`Client « ${parsed.customerName} » introuvable dans ${store.storeName}.`)],
          };
        }
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              sum.totalRemaining > 0
                ? `👤 *${sum.customer.name}* vous doit actuellement *${formatMoney(sum.totalRemaining, sum.currency)}* sur ${sum.openDebtsCount} achat(s).\n\n💬 Message de relance prêt à copier :\n_${buildDebtReminderText({
                    customerName: sum.customer.name,
                    remainingAmount: sum.totalRemaining,
                    currency: sum.currency,
                    businessName: store.businessName,
                    storeName: store.storeName,
                  })}_`
                : `✅ *${sum.customer.name}* ne vous doit rien actuellement.`,
              [
                { id: COM_BUTTONS.debtPay, label: "💵 Enregistrer paiement" },
                { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
              ],
            ),
          ],
        };
      }

      const debtors = await listDebtors(userId, { storeId: store.storeId });
      if (debtors.length === 0) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [txt(`✅ Aucun client débiteur dans *${store.storeName}*.`)],
        };
      }
      const total = roundMoney(debtors.reduce((a, b) => a + b.totalRemaining, 0), store.currency);
      const lines = debtors
        .slice(0, 12)
        .map((d) => `• *${d.customerName}* : ${formatMoney(d.totalRemaining, d.currency)}${d.overdue ? " ⏰" : ""}`);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `👥 *Clients débiteurs — ${store.storeName}*\nTotal dû : *${formatMoney(total, store.currency)}*\n\n${lines.join("\n")}`,
            [
              { id: COM_BUTTONS.debtPay, label: "💵 Encaisser dette" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }

    case "query_top_products": {
      const top = await getTopSellingProducts({ ownerId: store.ownerId, storeId: store.storeId, limit: 5 });
      if (top.length === 0) {
        return { step: "com_home", commerceContext: comCtx, messages: [txt("Pas encore assez de ventes.")] };
      }
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🏆 *Top produits vendus (${store.storeName})*\n\n` +
              top
                .map(
                  (p, i) =>
                    `${i + 1}. *${p.productName}* — ${p.quantityBase} unités (${formatMoney(p.revenue, store.currency)})`,
                )
                .join("\n"),
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "query_profitable_products": {
      if (!store.permissions.canViewProfits) {
        throw new CommerceError(403, "FORBIDDEN", "Rentabilité réservée au propriétaire.");
      }
      const prof = await getMostProfitableProducts({ ownerId: store.ownerId, storeId: store.storeId, limit: 5 });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `💎 *5 produits les plus rentables (${store.storeName})*\n\n` +
              (prof.length
                ? prof
                    .map(
                      (p, i) =>
                        `${i + 1}. *${p.productName}* — Marge : *${formatMoney(p.profit, store.currency)}* (${p.marginPercent} %)`,
                    )
                    .join("\n")
                : "Aucune vente analysée pour le moment."),
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "query_employee_perf": {
      const perf = await getEmployeePerformance(userId, {
        storeId: store.storeId,
        employeeQuery: parsed.employeeQuery,
      });
      if (perf.length === 0) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [txt("Aucun vendeur correspondant trouvé sur ce point de vente.")],
        };
      }
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🧑‍💼 *Performances vendeurs (${store.storeName})*\n\n` +
              perf
                .map(
                  (e) =>
                    `• *${e.displayName}* (${e.role}) : ${e.salesCount} vente(s) · *${formatMoney(e.totalSales, e.currency)}*` +
                    (e.accruedCommission > 0
                      ? ` · Commission : ${formatMoney(e.accruedCommission, e.currency)}`
                      : ""),
                )
                .join("\n"),
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "query_insights": {
      if (!store.permissions.canViewProfits) {
        throw new CommerceError(403, "FORBIDDEN", "Analyse IA réservée au propriétaire.");
      }
      await assertCommerceEntitlement(store.ownerId, "proactive_ai");
      const insights = await generateProactiveInsights(store.ownerId, store.currency);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            insights.length > 0
              ? `🤖 *Conseils de votre assistant*\n\n${insights.map((ins) => `• ${ins.message}`).join("\n\n")}`
              : "✅ Tout semble équilibré sur vos boutiques en ce moment !",
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "query_forecast": {
      if (!store.permissions.canViewProfits) {
        throw new CommerceError(403, "FORBIDDEN", "Prévisions réservées au propriétaire.");
      }
      const fc = await generateSalesForecast(store.ownerId, store.storeId, store.currency);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🔮 *Prévisions d'activité (Estimations)*\n` +
              `_${fc.note}_\n\n` +
              `• Rythme moyen : ${formatMoney(fc.avgDailyRevenue, store.currency)} / jour\n` +
              `• Estimation 7 prochains jours : *${formatMoney(fc.projectedNext7Days, store.currency)}*\n` +
              `• Jour le plus fort : *${fc.bestDayOfWeek}*\n` +
              `• Tendance dépenses : ${fc.expenseTrend}` +
              (fc.stockoutRisks.length > 0
                ? `\n• Risques de rupture : ${fc.stockoutRisks.map((r) => `${r.name} (~${r.daysLeft}j)`).join(", ")}`
                : ""),
            [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
          ),
        ],
      };
    }

    case "export_pdf": {
      const exp = await generateFinancialReportPdf(userId, {
        storeId: store.storeId,
        period: parsed.period,
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          {
            kind: "document",
            documentBase64: exp.base64,
            documentFilename: exp.filename,
            documentCaption: `📄 Votre bilan financier PDF (${store.storeName})`,
            documentUrl: exp.downloadPath,
          },
          btns("Souhaitez-vous autre chose ?", [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }]),
        ],
      };
    }

    case "export_excel": {
      const exp = await generateExcelExport(userId, {
        storeId: store.storeId,
        kind: parsed.exportKind,
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          {
            kind: "document",
            documentBase64: exp.base64,
            documentFilename: exp.filename,
            documentCaption: `📊 Votre export Excel (.xlsx) — ${parsed.exportKind}`,
            documentUrl: exp.downloadPath,
          },
          btns("Souhaitez-vous autre chose ?", [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }]),
        ],
      };
    }

    case "cancel_last_sale": {
      if (!store.permissions.canCancelOrRefund) {
        throw new CommerceError(
          403,
          "FORBIDDEN",
          "Un vendeur ne peut pas annuler une vente validée. Demandez au responsable.",
        );
      }
      const last = await db.comSale.findFirst({
        where: { storeId: store.storeId, status: "completed" },
        orderBy: { soldAt: "desc" },
      });
      if (!last) {
        return { step: "com_home", commerceContext: comCtx, messages: [txt("Aucune vente à annuler.")] };
      }
      comCtx.pendingOp = {
        kind: "cancel_sale",
        storeId: store.storeId,
        saleId: last.id,
        receiptNumber: last.receiptNumber,
        awaitingField: "confirm",
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(
            `⚠️ Voulez-vous annuler la dernière vente *${last.receiptNumber}* de *${formatMoney(last.totalAmount, last.currency)}* ?\n(Le stock et la caisse seront rétablis avec écriture inverse traçable.)`,
            [
              { id: COM_BUTTONS.confirm, label: "✅ Annuler vente" },
              { id: COM_BUTTONS.cancel, label: "❌ Garder" },
            ],
          ),
        ],
      };
    }

    case "batch_operations": {
      const summaryLines: string[] = [];
      const ops: Array<{
        kind: "sale" | "purchase" | "expense" | "debt_payment" | "owner_withdrawal";
        summary: string;
        payload: Record<string, unknown>;
      }> = [];
      for (const sub of parsed.operations) {
        if (sub.intent === "create_sale") {
          const item = sub.items[0];
          const prod = item ? await findProductFuzzy(db, store.storeId, item.productName) : null;
          const up = item?.unitPrice ?? prod?.sellPrice ?? 0;
          const total = (item?.quantity ?? 1) * up;
          summaryLines.push(`• Vente : ${item?.quantity} ${item?.unit} ${prod?.name ?? item?.productName} (${formatMoney(total, store.currency)})`);
          ops.push({ kind: "sale", summary: summaryLines[summaryLines.length - 1], payload: sub as unknown as Record<string, unknown> });
        } else if (sub.intent === "create_expense" && sub.amount) {
          summaryLines.push(`• Dépense ${sub.categoryName ?? "Divers"} : ${formatMoney(sub.amount, store.currency)}`);
          ops.push({ kind: "expense", summary: summaryLines[summaryLines.length - 1], payload: sub as unknown as Record<string, unknown> });
        } else if (sub.intent === "owner_withdrawal" && sub.amount) {
          summaryLines.push(`• Retrait caisse : ${formatMoney(sub.amount, store.currency)}`);
          ops.push({ kind: "owner_withdrawal", summary: summaryLines[summaryLines.length - 1], payload: sub as unknown as Record<string, unknown> });
        } else if (sub.intent === "debt_payment" && sub.amount) {
          summaryLines.push(`• Règlement dette ${sub.customerName ?? ""} : ${formatMoney(sub.amount, store.currency)}`);
          ops.push({ kind: "debt_payment", summary: summaryLines[summaryLines.length - 1], payload: sub as unknown as Record<string, unknown> });
        }
      }
      if (ops.length === 0) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [txt("Je n'ai pas pu isoler les opérations. Envoyez-les une par une.")],
        };
      }
      comCtx.pendingOp = { kind: "batch", operations: ops };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          btns(
            `📋 *J'ai détecté ${ops.length} opérations :*\n\n${summaryLines.join("\n")}\n\nTout enregistrer ?`,
            [
              { id: COM_BUTTONS.confirm, label: "✅ Tout valider" },
              { id: COM_BUTTONS.cancel, label: "❌ Annuler" },
            ],
          ),
        ],
      };
    }

    case "cash_in": {
      if (parsed.amount && parsed.amount > 0) {
        const res = await initializeRegisterBalance(userId, {
          storeId: store.storeId,
          type: parsed.paymentMethod ?? "cash",
          amount: parsed.amount,
          note: parsed.description,
        }).catch(() => null);
        if (res) {
          return {
            step: "com_home",
            commerceContext: comCtx,
            messages: [
              btns(
                `✅ Entrée de *${formatMoney(parsed.amount, store.currency)}* enregistrée.`,
                [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
              ),
            ],
          };
        }
      }
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [txt("Précisez l'origine et le montant exact de cette entrée d'argent.")],
      };
    }

    case "supplier_payment": {
      if (!store.permissions.canManagePurchases) {
        throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou propriétaire.");
      }
      if (parsed.amount && parsed.amount > 0) {
        const res = await paySupplierDebt(userId, {
          storeId: store.storeId,
          supplierName: parsed.supplierName,
          amount: parsed.amount,
          paymentMethod: parsed.paymentMethod,
        });
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `✅ *Fournisseur payé (${res.supplier.name})* : *${formatMoney(res.paidAmount, store.currency)}*\n• Reste : *${formatMoney(res.remainingDebt, store.currency)}*`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      comCtx.pendingOp = {
        kind: "supplier_payment",
        storeId: store.storeId,
        supplierName: parsed.supplierName,
        paymentMethod: parsed.paymentMethod,
        awaitingField: parsed.supplierName ? "amount" : "supplier_name",
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          txt(parsed.supplierName ? `Montant payé à *${parsed.supplierName}* ?` : "Quel fournisseur payer ?"),
        ],
      };
    }

    case "unknown":
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          txt(
            parsed.clarificationPrompt ||
              "Je n'ai pas bien saisi votre demande. Utilisez le menu ci-dessous ou dites par exemple : *« J'ai vendu 2 savons à 750 »*.",
          ),
          ...formatCommerceMenu(ctx),
        ],
      };

    default:
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          txt(
            "Je n'ai pas bien saisi votre demande. Utilisez le menu ci-dessous ou dites par exemple : *« J'ai vendu 2 savons à 750 »*.",
          ),
          ...formatCommerceMenu(ctx),
        ],
      };
  }
}

function parseGuidedEntryInput(
  guided: "sale" | "purchase" | "expense" | "stock_in",
  text: string,
): ParsedCommerceIntent | null {
  const clean = text.trim();
  if (!clean) return null;

  if (guided === "expense") {
    const mAmtFirst = clean.match(/^(\d[\d\s.,]*(?:mille|k)?)\s+(.+)$/i);
    if (mAmtFirst) {
      const amt = parseFrenchNumber(mAmtFirst[1]);
      if (amt !== null && amt > 0) {
        const desc = sanitizeText(mAmtFirst[2], 80);
        return {
          intent: "create_expense",
          amount: amt,
          categoryName: desc || undefined,
          description: desc || undefined,
          confidence: 0.9,
          source: "deterministic",
        };
      }
    }
    const mAmtLast = clean.match(/^(.+?)\s+(\d[\d\s.,]*(?:mille|k)?)$/i);
    if (mAmtLast) {
      const amt = parseFrenchNumber(mAmtLast[2]);
      if (amt !== null && amt > 0) {
        const desc = sanitizeText(mAmtLast[1], 80);
        return {
          intent: "create_expense",
          amount: amt,
          categoryName: desc || undefined,
          description: desc || undefined,
          confidence: 0.9,
          source: "deterministic",
        };
      }
    }
    const onlyAmt = parseFrenchNumber(clean);
    if (onlyAmt !== null && onlyAmt > 0) {
      return {
        intent: "create_expense",
        amount: onlyAmt,
        confidence: 0.9,
        source: "deterministic",
      };
    }
    return {
      intent: "create_expense",
      categoryName: sanitizeText(clean, 60),
      description: sanitizeText(clean, 80),
      confidence: 0.8,
      source: "deterministic",
    };
  }

  const extractUnitAndProduct = (rawName: string): { unit: string; productName: string } => {
    const mU = rawName.match(
      /^(sacs?|cartons?|bouteilles?|paquets?|pieces?|pièces?|unites?|unités?|kg|kilos?|kilogrammes?|litres?|boites?|boîtes?|bidons?|casiers?|douzaines?|palettes?|plats?|verres?)\s+(?:de\s+|d')?(.+)$/i,
    );
    if (mU) {
      return {
        unit: sanitizeText(mU[1].replace(/s$/i, ""), 20) || "pièce",
        productName: sanitizeText(mU[2], 80),
      };
    }
    return { unit: "pièce", productName: sanitizeText(rawName, 80) };
  };

  // Sale, purchase or stock_in: « 2 Savon Luxe 750 » | « 20 sacs de riz » | « Savon Luxe »
  const mFull = clean.match(/^(\d+(?:[.,]\d+)?)\s+(.+?)\s+(\d[\d\s.,]*(?:mille|k)?)$/i);
  if (mFull) {
    const qty = parseFrenchNumber(mFull[1]) ?? 1;
    const { unit, productName } = extractUnitAndProduct(mFull[2]);
    const price = parseFrenchNumber(mFull[3]) ?? undefined;
    if (productName) {
      if (guided === "stock_in") {
        return {
          intent: "add_stock",
          items: [{ productName, quantity: qty, unit, unitCost: price }],
          confidence: 0.92,
          source: "deterministic",
        };
      }
      if (guided === "sale") {
        return {
          intent: "create_sale",
          items: [{ productName, quantity: qty, unit, unitPrice: price }],
          payments: [],
          confidence: 0.9,
          source: "deterministic",
        };
      }
      return {
        intent: "create_purchase",
        items: [{ productName, quantity: qty, unit, unitCost: price }],
        confidence: 0.9,
        source: "deterministic",
      };
    }
  }
  const mQty = clean.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/i);
  if (mQty) {
    const qty = parseFrenchNumber(mQty[1]) ?? 1;
    const { unit, productName } = extractUnitAndProduct(mQty[2]);
    if (productName) {
      if (guided === "stock_in") {
        return {
          intent: "add_stock",
          items: [{ productName, quantity: qty, unit }],
          confidence: 0.92,
          source: "deterministic",
        };
      }
      if (guided === "sale") {
        return {
          intent: "create_sale",
          items: [{ productName, quantity: qty, unit }],
          payments: [],
          confidence: 0.9,
          source: "deterministic",
        };
      }
      return {
        intent: "create_purchase",
        items: [{ productName, quantity: qty, unit }],
        confidence: 0.9,
        source: "deterministic",
      };
    }
  }
  const prodName = sanitizeText(clean, 80);
  if (prodName.length >= 2) {
    if (guided === "sale") {
      return {
        intent: "create_sale",
        items: [{ productName: prodName, quantity: 1, unit: "pièce" }],
        payments: [],
        confidence: 0.8,
        source: "deterministic",
      };
    }
    return {
      intent: "create_purchase",
      items: [{ productName: prodName, quantity: 1, unit: "pièce" }],
      confidence: 0.8,
      source: "deterministic",
    };
  }
  return null;
}

function resolveCommerceActionByText(
  text: string,
  step: string,
  isSeller: boolean,
  pendingOp?: PendingCommerceOp,
): string | undefined {
  const bare = keyNormCom(text);
  if (!bare) return undefined;

  if (!pendingOp) {
    if (step === "com_home") {
      const numMap = isSeller
        ? {
            "1": COM_BUTTONS.sale,
            "2": COM_BUTTONS.stock,
            "3": COM_BUTTONS.debts,
            "4": COM_BUTTONS.switchStore,
          }
        : {
            "1": COM_BUTTONS.sale,
            "2": COM_BUTTONS.stock,
            "3": COM_BUTTONS.purchases,
            "4": COM_BUTTONS.cash,
            "5": COM_BUTTONS.expenses,
            "6": COM_BUTTONS.debts,
            "7": COM_BUTTONS.reports,
            "8": COM_BUTTONS.team,
            "9": COM_BUTTONS.stores,
            "10": COM_BUTTONS.sub,
          };
      if (bare in numMap) return numMap[bare as keyof typeof numMap];
    }
    if (step === "com_reports_menu") {
      const repMap: Record<string, string> = {
        "1": COM_BUTTONS.reportToday,
        "2": COM_BUTTONS.reportWeek,
        "3": COM_BUTTONS.reportMonth,
        "4": COM_BUTTONS.reportConsolidated,
        "5": COM_BUTTONS.reportInsights,
        "6": COM_BUTTONS.reportAccounting,
        "7": COM_BUTTONS.exportPdf,
        "8": COM_BUTTONS.exportExcel,
      };
      if (bare in repMap) return repMap[bare];
    }
    if (step === "com_sub_provider") {
      const provMap: Record<string, string> = {
        "1": COM_BUTTONS.subMyCoolPay,
        "2": COM_BUTTONS.subPayPal,
        "3": COM_BUTTONS.home,
      };
      if (bare in provMap) return provMap[bare];
    }
  }

  const pendingLabelMap: Record<string, string> = {
    confirmer: COM_BUTTONS.confirm,
    "tout valider": COM_BUTTONS.confirm,
    importer: COM_BUTTONS.confirm,
    "annuler vente": COM_BUTTONS.confirm,
    oui: COM_BUTTONS.yes,
    modifier: COM_BUTTONS.edit,
    annuler: COM_BUTTONS.cancel,
    garder: COM_BUTTONS.cancel,
    recommencer: COM_BUTTONS.cancel,
    non: COM_BUTTONS.no,
    "non continuer": COM_BUTTONS.no,
    passer: COM_BUTTONS.skip,
    especes: COM_BUTTONS.payCash,
    "a credit": COM_BUTTONS.payCredit,
    vendeur: "com_role_seller",
    responsable: "com_role_manager",
    quantite: COM_BUTTONS.editQty,
    prix: COM_BUTTONS.editPrice,
    "prix unitaire": COM_BUTTONS.editPrice,
    client: COM_BUTTONS.editClient,
    "nom du client": COM_BUTTONS.editClient,
    comptage: COM_BUTTONS.reasonInv,
    "casse perte": COM_BUTTONS.reasonBreak,
  };

  if (pendingOp) {
    if (
      pendingOp.kind === "adjust_stock" &&
      pendingOp.awaitingField === "reason" &&
      bare === "inventaire"
    ) {
      return COM_BUTTONS.reasonInv;
    }
    if (bare === "mobile money") return COM_BUTTONS.payMomo;
    if (bare in pendingLabelMap) return pendingLabelMap[bare];

    const navLabelMap: Record<string, string> = {
      "menu commerce": COM_BUTTONS.home,
      retour: COM_BUTTONS.home,
      "nouvelle vente": COM_BUTTONS.sale,
      "autre vente": COM_BUTTONS.sale,
      "voir stock": COM_BUTTONS.stock,
      "payer fourn": COM_BUTTONS.supplierPay,
      "payer fournisseur": COM_BUTTONS.supplierPay,
      "retrait perso": COM_BUTTONS.withdrawal,
    };
    return navLabelMap[bare];
  }

  if (bare === "mobile money") {
    return step === "com_sub_provider" ? COM_BUTTONS.subMyCoolPay : COM_BUTTONS.payMomo;
  }

  const labelMap: Record<string, string> = {
    "menu commerce": COM_BUTTONS.home,
    retour: COM_BUTTONS.home,
    "nouvelle vente": COM_BUTTONS.sale,
    "autre vente": COM_BUTTONS.sale,
    "enregistrer une vente": COM_BUTTONS.sale,
    "enregistrer une ven": COM_BUTTONS.sale,
    "stock produits": COM_BUTTONS.stock,
    "voir stock": COM_BUTTONS.stock,
    "gerer le stock": COM_BUTTONS.stock,
    "voir les produits": COM_BUTTONS.stock,
    "voir les produit": COM_BUTTONS.stock,
    "ajouter produit": COM_BUTTONS.addProduct,
    "autre produit": COM_BUTTONS.addProduct,
    inventaire: COM_BUTTONS.adjustStock,
    transfert: COM_BUTTONS.transferStock,
    "alertes stock": COM_BUTTONS.lowStock,
    achats: COM_BUTTONS.purchases,
    "achats fournisseurs": COM_BUTTONS.purchases,
    "achats fournisseur": COM_BUTTONS.purchases,
    "payer fourn": COM_BUTTONS.supplierPay,
    "payer fournisseur": COM_BUTTONS.supplierPay,
    caisse: COM_BUTTONS.cash,
    "caisse tresorerie": COM_BUTTONS.cash,
    "caisse tresoreri": COM_BUTTONS.cash,
    "fermer caisse": COM_BUTTONS.closeCash,
    "ouvrir caisse": COM_BUTTONS.openCash,
    depenses: COM_BUTTONS.expenses,
    "depenses retraits": COM_BUTTONS.expenses,
    "depenses retrait": COM_BUTTONS.expenses,
    "retrait perso": COM_BUTTONS.withdrawal,
    "clients dettes": COM_BUTTONS.debts,
    "clients dette": COM_BUTTONS.debts,
    "encaisser dette": COM_BUTTONS.debtPay,
    "encaisser une dette": COM_BUTTONS.debtPay,
    "encaisser une dett": COM_BUTTONS.debtPay,
    "enregistrer paiement": COM_BUTTONS.debtPay,
    "liste dettes": COM_BUTTONS.debtList,
    "annuler derniere vente": COM_BUTTONS.undoLastSale,
    "mes bilans": COM_BUTTONS.reports,
    "mes performances": COM_BUTTONS.reports,
    "mes performance": COM_BUTTONS.reports,
    "equipe vendeurs": COM_BUTTONS.team,
    "vendeurs equipe": COM_BUTTONS.team,
    "vendeurs equip": COM_BUTTONS.team,
    "ajouter vendeur": COM_BUTTONS.addEmployee,
    performances: COM_BUTTONS.empPerf,
    "mes boutiques": COM_BUTTONS.stores,
    "changer boutique": COM_BUTTONS.switchStore,
    "ajouter boutique": COM_BUTTONS.addStore,
    "nouveau commerce": COM_BUTTONS.addBusiness,
    parametres: COM_BUTTONS.settings,
    "validation rapide": COM_BUTTONS.toggleFastMode,
    "mon abonnement": COM_BUTTONS.sub,
    "aujourd hui": COM_BUTTONS.reportToday,
    aujourdhui: COM_BUTTONS.reportToday,
    "bilan d aujourdhui": COM_BUTTONS.reportToday,
    "bilan daujourdhui": COM_BUTTONS.reportToday,
    "bilan daujourdhu": COM_BUTTONS.reportToday,
    "cette semaine": COM_BUTTONS.reportWeek,
    "bilan de la semaine": COM_BUTTONS.reportWeek,
    "bilan de la semain": COM_BUTTONS.reportWeek,
    "ce mois ci": COM_BUTTONS.reportMonth,
    "bilan du mois": COM_BUTTONS.reportMonth,
    "toutes boutiques": COM_BUTTONS.reportConsolidated,
    "toutes mes boutiques": COM_BUTTONS.reportConsolidated,
    "toutes mes boutiqu": COM_BUTTONS.reportConsolidated,
    "conseils ia": COM_BUTTONS.reportInsights,
    "conseils ia previsions": COM_BUTTONS.reportInsights,
    "conseils ia previs": COM_BUTTONS.reportInsights,
    comptabilite: COM_BUTTONS.reportAccounting,
    "comptabilite de gestion": COM_BUTTONS.reportAccounting,
    "comptabilite de ge": COM_BUTTONS.reportAccounting,
    "bilan pdf": COM_BUTTONS.exportPdf,
    "telecharger bilan pdf": COM_BUTTONS.exportPdf,
    "telecharger bilan": COM_BUTTONS.exportPdf,
    "export excel": COM_BUTTONS.exportExcel,
    "fichier excel": COM_BUTTONS.exportExcel,
    "telecharger excel": COM_BUTTONS.exportExcel,
    "telecharger exce": COM_BUTTONS.exportExcel,
    "recu pdf": COM_BUTTONS.receiptLast,
    paypal: COM_BUTTONS.subPayPal,
    "un par un": COM_BUTTONS.catChat,
    "liste photo": COM_BUTTONS.catImport,
    "entree stock": COM_BUTTONS.stockIn,
    "entree de stock": COM_BUTTONS.stockIn,
    "autre entree": COM_BUTTONS.stockIn,
    "ajouter stock": COM_BUTTONS.stockIn,
    "autre achat": COM_BUTTONS.purchases,
    "autre depense": COM_BUTTONS.expenses,
    "voir caisse": COM_BUTTONS.cash,
    "nouveau produit": COM_BUTTONS.addProduct,
    "annuler": COM_BUTTONS.undoLastMove,
  };

  if (bare in labelMap) return labelMap[bare];
  return pendingLabelMap[bare];
}

export async function handleCommerceMessage(
  input: CommerceDispatchInput,
): Promise<CommerceDispatchOutput> {
  const comCtx: CommerceSessionContext = { ...(input.commerceContext ?? {}) };
  const flat = deaccentLower(input.text);
  let action = input.action;

  try {
    // 1. Étapes d'onboarding en cours
    if (input.step.startsWith("com_onb_")) {
      return await handleOnboardingStep(input, comCtx);
    }

    const ctx = await resolveUserCommerceContext(input.userId, comCtx.activeStoreId);

    // 2. Utilisateur sans commerce -> démarrer l'onboarding guidé
    if (!ctx.activeStore) {
      return {
        step: "com_onb_owner_name",
        commerceContext: { onboarding: {} },
        messages: [txt("👋 Votre *prénom et nom* ?")],
      };
    }

    const store = ctx.activeStore;
    comCtx.activeBusinessId = store.businessId;
    comCtx.activeStoreId = store.storeId;
    if (!action) {
      action = resolveCommerceActionByText(
        input.text,
        input.step,
        store.role === "seller",
        comCtx.pendingOp,
      );
    }

    // 3. Commande « menu commerce » remet à zéro une opération en attente
    if (action === COM_BUTTONS.home || action === COM_BUTTONS.menuCommerce || flat === "menu commerce" || flat === "retour") {
      comCtx.pendingOp = undefined;
      comCtx.guidedEntry = undefined;
      return { step: "com_home", commerceContext: comCtx, messages: formatCommerceMenu(ctx) };
    }

    // 3b. Sélection numérotée / texte dans les sous-menus boutiques & forfaits
    if (input.step === "com_switch_store" && !action && input.text.trim() !== "") {
      const idx = /^\d{1,2}$/.test(flat.trim()) ? Number.parseInt(flat.trim(), 10) - 1 : -1;
      const matched =
        idx >= 0 && idx < ctx.accessibleStores.length
          ? ctx.accessibleStores[idx]
          : ctx.accessibleStores.find((s) => deaccentLower(s.storeName).includes(flat) && flat.length >= 2);
      if (matched) {
        action = `com_pick_store_${matched.storeId}`;
      }
    }
    if (input.step === "com_sub_pick" && !action && input.text.trim() !== "") {
      const plans = await listActivePlans();
      const paidPlans = plans.filter((p) => !p.isTrial);
      const idx = /^\d{1,2}$/.test(flat.trim()) ? Number.parseInt(flat.trim(), 10) - 1 : -1;
      const matched =
        idx >= 0 && idx < paidPlans.length
          ? paidPlans[idx]
          : paidPlans.find(
              (p) =>
                deaccentLower(p.code) === flat.trim() ||
                (flat.length >= 3 && deaccentLower(p.name).includes(flat)),
            );
      if (matched) {
        action = `com_sub_plan_${matched.code}`;
      }
    }

    // 4. Choix de boutique
    if (action?.startsWith("com_pick_store_")) {
      comCtx.guidedEntry = undefined;
      const targetId = action.replace("com_pick_store_", "");
      const target = ctx.accessibleStores.find((s) => s.storeId === targetId);
      if (!target) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [txt("Accès refusé à cette boutique."), ...formatCommerceMenu(ctx)],
        };
      }
      await switchActiveStore(input.userId, target.storeId);
      comCtx.activeStoreId = target.storeId;
      comCtx.activeBusinessId = target.businessId;
      const refreshed = await resolveUserCommerceContext(input.userId, target.storeId);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          txt(`📍 Actif : *${target.storeName}* (${target.businessName}).`),
          ...formatCommerceMenu(refreshed),
        ],
      };
    }

    // 5. Choix d'abonnement / paiement (My-CoolPay ou PayPal)
    if (action?.startsWith("com_sub_plan_")) {
      comCtx.guidedEntry = undefined;
      const planCode = action.replace("com_sub_plan_", "");
      return {
        step: "com_sub_provider",
        commerceContext: { ...comCtx, lastMenuSection: planCode },
        messages: [
          btns(`Forfait *${planCode}* — quel paiement ?`, [
            { id: COM_BUTTONS.subMyCoolPay, label: "📱 Mobile Money" },
            { id: COM_BUTTONS.subPayPal, label: "🌍 PayPal" },
            { id: COM_BUTTONS.home, label: "🏪 Retour" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.subMyCoolPay || action === COM_BUTTONS.subPayPal) {
      comCtx.guidedEntry = undefined;
      const planCode = comCtx.lastMenuSection || "starter";
      const provider = action === COM_BUTTONS.subPayPal ? "paypal" : "mycoolpay";
      const payment = await createSubscriptionCheckout({
        userId: store.ownerId,
        planCode,
        provider,
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          {
            kind: "payment",
            paymentUrl: payment.checkoutUrl,
            paymentLabel: `Payer ${formatMoney(payment.amount, payment.currency)}`,
            paymentAmount: payment.amount,
            paymentCurrency: payment.currency,
            text: `💳 *Forfait ${planCode}* — *${formatMoney(payment.amount, payment.currency)}*`,
          },
        ],
      };
    }

    // 6. Opération en attente de complétion / confirmation
    const PENDING_ACTION_IDS = new Set<string>([
      COM_BUTTONS.confirm,
      COM_BUTTONS.edit,
      COM_BUTTONS.cancel,
      COM_BUTTONS.skip,
      COM_BUTTONS.yes,
      COM_BUTTONS.no,
      COM_BUTTONS.payCash,
      COM_BUTTONS.payMomo,
      COM_BUTTONS.payCredit,
      COM_BUTTONS.payBank,
      COM_BUTTONS.catChat,
      COM_BUTTONS.catImport,
      COM_BUTTONS.catVoice,
      COM_BUTTONS.editQty,
      COM_BUTTONS.editPrice,
      COM_BUTTONS.editClient,
      COM_BUTTONS.reasonInv,
      COM_BUTTONS.reasonBreak,
      "com_role_seller",
      "com_role_manager",
    ]);
    if (input.step === "com_pending" && comCtx.pendingOp) {
      if (!action || PENDING_ACTION_IDS.has(action)) {
        return await handlePendingOp({ ...input, action }, ctx, store, comCtx);
      }
      // L'utilisateur a cliqué un autre bouton de menu -> on bascule proprement
      comCtx.pendingOp = undefined;
    }

    if (action) {
      comCtx.guidedEntry = undefined;
    }

    // 7. Actions des boutons et listes du menu commercial
    if (action === COM_BUTTONS.sale) {
      comCtx.guidedEntry = "sale";
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns("💰 *Nouvelle vente* : produit, quantité ?", [
            { id: COM_BUTTONS.stock, label: "📦 Voir stock" },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.stock) {
      return executeParsedIntent(
        { intent: "query_stock", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.lowStock) {
      return executeParsedIntent(
        { intent: "query_low_stock", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.addProduct) {
      comCtx.pendingOp = { kind: "add_product", storeId: store.storeId, awaitingField: "name" };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Nom du nouveau produit ?")],
      };
    }

    if (action === COM_BUTTONS.stockIn) {
      if (!store.permissions.canManagePurchases && !store.permissions.canAdjustStock) {
        throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou propriétaire.");
      }
      comCtx.guidedEntry = "stock_in";
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns("📥 *Entrée stock* : produit, quantité ?", [
            { id: COM_BUTTONS.addProduct, label: "➕ Nouveau produit" },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.undoLastMove) {
      if (comCtx.lastStockMove) {
        const mv = comCtx.lastStockMove;
        const adj = await adjustInventory(input.userId, {
          storeId: store.storeId,
          productId: mv.productId,
          deltaBase: -mv.deltaBase,
          reason: "Annulation dernier mouvement",
        });
        comCtx.lastStockMove = undefined;
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns(
              `↩️ *Mouvement annulé !*\n• *${mv.productName}* : stock rétabli à *${adj.afterQty} ${mv.unit}*`,
              [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }],
            ),
          ],
        };
      }
      if (comCtx.lastConfirmedSaleId) {
        return executeParsedIntent(
          { intent: "cancel_last_sale", confidence: 1, source: "deterministic" },
          input,
          ctx,
          store,
          comCtx,
        );
      }
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [btns("Rien à annuler.", [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }])],
      };
    }

    if (action === COM_BUTTONS.adjustStock) {
      comCtx.pendingOp = { kind: "adjust_stock", storeId: store.storeId, awaitingField: "product" };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Quel produit ajuster ?")],
      };
    }

    if (action === COM_BUTTONS.transferStock) {
      if (!store.permissions.canTransferStock) {
        throw new CommerceError(403, "FORBIDDEN", "Transfert réservé au responsable ou propriétaire.");
      }
      const others = ctx.accessibleStores.filter((s) => s.storeId !== store.storeId);
      if (others.length === 0) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [
            btns("Ajoutez une 2e boutique pour transférer.", [
              ...(store.role === "owner" ? [{ id: COM_BUTTONS.addStore, label: "➕ Ajouter boutique" }] : []),
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ]),
          ],
        };
      }
      if (others.length === 1) {
        comCtx.pendingOp = {
          kind: "transfer",
          fromStoreId: store.storeId,
          toStoreId: others[0].storeId,
          awaitingField: "product",
        };
        return {
          step: "com_pending",
          commerceContext: comCtx,
          messages: [txt(`Quel produit transférer vers *${others[0].storeName}* ?`)],
        };
      }
      comCtx.pendingOp = {
        kind: "transfer",
        fromStoreId: store.storeId,
        awaitingField: "to_store",
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [
          listMsg(
            "Vers quelle boutique transférer ?",
            "Destination",
            others.map((s) => ({
              id: `com_pick_store_${s.storeId}`,
              label: s.storeName,
              description: s.businessName,
            })),
          ),
        ],
      };
    }

    if (action === COM_BUTTONS.purchases) {
      comCtx.guidedEntry = "purchase";
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns("🚚 *Nouvel achat* : produit, quantité ?", [
            { id: COM_BUTTONS.supplierPay, label: "💵 Payer fourn." },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.supplierPay) {
      if (!store.permissions.canManagePurchases) {
        throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou propriétaire.");
      }
      comCtx.pendingOp = {
        kind: "supplier_payment",
        storeId: store.storeId,
        awaitingField: "supplier_name",
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Quel fournisseur payer ?")],
      };
    }

    if (action === COM_BUTTONS.cash) {
      return executeParsedIntent(
        { intent: "query_cash", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.openCash) {
      const opened = await openCashSession(input.userId, {
        storeId: store.storeId,
        registerType: "cash",
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `🔓 *Caisse ouverte* (${formatMoney(opened.session.openingBalance, store.currency)})`,
            [
              { id: COM_BUTTONS.closeCash, label: "🔒 Fermer caisse" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }

    if (action === COM_BUTTONS.closeCash) {
      comCtx.pendingOp = { kind: "close_cash", storeId: store.storeId, awaitingField: "physical_balance" };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Espèces comptées en caisse ?")],
      };
    }

    if (action === COM_BUTTONS.expenses) {
      comCtx.guidedEntry = "expense";
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns("🧾 *Nouvelle dépense* : montant, motif ?", [
            { id: COM_BUTTONS.withdrawal, label: "💼 Retrait perso" },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.withdrawal) {
      comCtx.pendingOp = {
        kind: "owner_withdrawal",
        storeId: store.storeId,
        awaitingField: "amount",
        idempotencyKey: randomUUID(),
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Montant du retrait personnel ?")],
      };
    }

    if (action === COM_BUTTONS.debts || action === COM_BUTTONS.debtList) {
      return executeParsedIntent(
        { intent: "query_debtors", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.debtPay) {
      comCtx.pendingOp = {
        kind: "debt_payment",
        storeId: store.storeId,
        awaitingField: "customer_name",
      };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Quel client a payé ?")],
      };
    }

    if (action === COM_BUTTONS.undoLastSale) {
      return executeParsedIntent(
        { intent: "cancel_last_sale", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.reports) {
      if (!store.permissions.canViewProfits) {
        throw new CommerceError(403, "FORBIDDEN", "Les rapports financiers sont réservés au propriétaire.");
      }
      return {
        step: "com_reports_menu",
        commerceContext: comCtx,
        messages: [
          listMsg("Quel bilan consulter ?", "Mes Bilans", [
            { id: COM_BUTTONS.reportToday, label: "📅 Aujourd'hui", description: "Ventes, caisse et bénéfice du jour" },
            { id: COM_BUTTONS.reportWeek, label: "📆 Cette semaine", description: "Performances hebdomadaires" },
            { id: COM_BUTTONS.reportMonth, label: "🗓️ Ce mois-ci", description: "Résultat mensuel complet" },
            { id: COM_BUTTONS.reportConsolidated, label: "🌐 Toutes boutiques", description: "Vue consolidée multi-boutiques" },
            { id: COM_BUTTONS.reportInsights, label: "🤖 Conseils IA", description: "Anomalies, rentabilité, tendances" },
            { id: COM_BUTTONS.reportAccounting, label: "📒 Comptabilité", description: "Balance, compte de résultat, bilan" },
            { id: COM_BUTTONS.exportPdf, label: "📄 Bilan PDF", description: "Rapport synthétique prêt à partager" },
            { id: COM_BUTTONS.exportExcel, label: "📊 Export Excel", description: "Ventes, stock, dettes, compta (.xlsx)" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.reportToday || action === COM_BUTTONS.reportWeek || action === COM_BUTTONS.reportMonth) {
      const period: ReportPeriodKey =
        action === COM_BUTTONS.reportToday ? "today" : action === COM_BUTTONS.reportWeek ? "week" : "month";
      return executeParsedIntent(
        { intent: "query_report", period, confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.reportConsolidated) {
      return executeParsedIntent(
        { intent: "query_report", period: "month", consolidated: true, confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.reportInsights) {
      return executeParsedIntent(
        { intent: "query_insights", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.reportAccounting) {
      if (!store.permissions.canViewAccounting) {
        throw new CommerceError(403, "FORBIDDEN", "La comptabilité est réservée au propriétaire.");
      }
      const [trial, pl, bs] = await Promise.all([
        getTrialBalance({ ownerId: store.ownerId, businessId: store.businessId }),
        getIncomeStatement({ ownerId: store.ownerId, businessId: store.businessId }),
        getBalanceSheet({ ownerId: store.ownerId, businessId: store.businessId }),
      ]);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(
            `📒 *Comptabilité (${store.businessName})*\n\n` +
              `*Résultat :*\n` +
              `• CA : ${formatMoney(pl.revenue, store.currency)}\n` +
              `• CMV : ${formatMoney(pl.cogs, store.currency)}\n` +
              `• Marge : ${formatMoney(pl.grossMargin, store.currency)}\n` +
              `• Charges : ${formatMoney(pl.totalExpenses, store.currency)}\n` +
              `• *Net : ${formatMoney(pl.netProfit, store.currency)}*\n\n` +
              `*Bilan :*\n` +
              `• Actif : ${formatMoney(bs.assets.totalAssets, store.currency)}\n` +
              `• Passif : ${formatMoney(bs.liabilitiesAndEquity.totalLiabilitiesAndEquity, store.currency)}\n` +
              `• Balance : ${trial.isBalanced && bs.isBalanced ? "✅ Équilibrée" : "⚠️ Vérifier"}\n\n` +
              `_${pl.disclaimer}_`,
            [
              { id: COM_BUTTONS.exportExcel, label: "📊 Export Excel" },
              { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
            ],
          ),
        ],
      };
    }

    if (action === COM_BUTTONS.exportPdf) {
      return executeParsedIntent(
        { intent: "export_pdf", period: "month", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.exportExcel) {
      return executeParsedIntent(
        { intent: "export_excel", exportKind: "all", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.team) {
      const members = await listEmployees(input.userId, { storeId: store.storeId });
      const lines = members.map(
        (m) => `• *${m.displayName}* (${m.role === "owner" ? "Propriétaire" : m.role === "manager" ? "Responsable" : "Vendeur"}) — ${m.isActive ? "Actif" : "Inactif"}`,
      );
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`🧑‍💼 *Équipe — ${store.storeName}*\n\n${lines.join("\n")}`, [
            ...(store.role === "owner" ? [{ id: COM_BUTTONS.addEmployee, label: "➕ Ajouter vendeur" }] : []),
            { id: COM_BUTTONS.empPerf, label: "📈 Performances" },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.addEmployee) {
      if (store.role !== "owner") {
        throw new CommerceError(403, "FORBIDDEN", "Seul le propriétaire peut ajouter des employés.");
      }
      comCtx.pendingOp = { kind: "add_employee", storeId: store.storeId, awaitingField: "name" };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Quel *nom* pour ce vendeur ?")],
      };
    }

    if (action === COM_BUTTONS.empPerf) {
      return executeParsedIntent(
        { intent: "query_employee_perf", period: "today", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.stores || action === COM_BUTTONS.switchStore) {
      return executeParsedIntent(
        { intent: "switch_store", confidence: 1, source: "deterministic" },
        input,
        ctx,
        store,
        comCtx,
      );
    }

    if (action === COM_BUTTONS.addStore) {
      if (store.role !== "owner") {
        throw new CommerceError(403, "FORBIDDEN", "Seul le propriétaire peut créer une boutique.");
      }
      comCtx.pendingOp = { kind: "add_store", businessId: store.businessId, awaitingField: "name" };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Nom de la nouvelle boutique ?")],
      };
    }

    if (action === COM_BUTTONS.addBusiness) {
      if (store.role !== "owner") {
        throw new CommerceError(403, "FORBIDDEN", "Seul le propriétaire peut créer un commerce.");
      }
      comCtx.pendingOp = { kind: "add_business", awaitingField: "name" };
      return {
        step: "com_pending",
        commerceContext: comCtx,
        messages: [txt("Nom du nouveau commerce ?")],
      };
    }

    if (action === COM_BUTTONS.settings) {
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`⚙️ *Paramètres (${store.storeName})*`, [
            { id: COM_BUTTONS.toggleFastMode, label: "⚡ Validation rapide" },
            ...(store.role === "owner" ? [{ id: COM_BUTTONS.addStore, label: "➕ Ajouter boutique" }] : []),
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    if (action === COM_BUTTONS.sub || action === COM_BUTTONS.menuSubscription) {
      const [sub, plans] = await Promise.all([
        getEffectiveCommerceSubscription(store.ownerId),
        listActivePlans(),
      ]);
      const paidPlans = plans.filter((p) => !p.isTrial);
      const statusText = sub
        ? `💳 *${sub.plan.name}* (*${sub.status}*) · fin ${sub.currentPeriodEnd.toLocaleDateString("fr-FR")}`
        : "💳 Aucun abonnement actif.";

      return {
        step: "com_sub_pick",
        commerceContext: comCtx,
        messages: [
          listMsg(
            `${statusText}\nChoisissez votre forfait :`,
            "Forfaits Commerce",
            paidPlans.map((p) => ({
              id: `com_sub_plan_${p.code}`,
              label: `${p.name} (${p.priceMonthlyXaf} F)`,
              description: p.description,
            })),
          ),
        ],
      };
    }

    if (action === COM_BUTTONS.toggleFastMode) {
      const next = !(ctx.profile?.fastConfirmMode ?? false);
      await db.comUserProfile.updateMany({
        where: { userId: input.userId },
        data: { fastConfirmMode: next },
      });
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          txt(next ? "⚡ Validation rapide activée." : "🛡️ Confirmation systématique activée."),
        ],
      };
    }

    if (action === COM_BUTTONS.receiptLast) {
      if (!comCtx.lastConfirmedSaleId) {
        return {
          step: "com_home",
          commerceContext: comCtx,
          messages: [txt("Aucune vente récente.")],
        };
      }
      const pdf = await generateSaleReceiptPdf(input.userId, comCtx.lastConfirmedSaleId);
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          {
            kind: "document",
            documentBase64: pdf.base64,
            documentFilename: pdf.filename,
            documentCaption: "🧾 Reçu de vente PDF",
            documentUrl: pdf.downloadPath,
          },
          btns("Ensuite ?", [
            { id: COM_BUTTONS.sale, label: "💰 Autre vente" },
            { id: COM_BUTTONS.home, label: "🏪 Menu Commerce" },
          ]),
        ],
      };
    }

    // 8. Compréhension du langage naturel (Déterministe + DeepSeek + saisie guidée)
    if (input.text.trim() !== "") {
      const guided = comCtx.guidedEntry;
      comCtx.guidedEntry = undefined;

      const [products, customers, suppliers] = await Promise.all([
        db.comProduct.findMany({
          where: { storeId: store.storeId, isArchived: false },
          select: { name: true, baseUnit: true, sellPrice: true },
          take: 60,
        }),
        db.comCustomer.findMany({
          where: { storeId: store.storeId },
          select: { name: true },
          take: 25,
        }),
        db.comSupplier.findMany({
          where: { storeId: store.storeId },
          select: { name: true },
          take: 20,
        }),
      ]);

      let parsed = await interpretCommerceMessage({
        userId: input.userId,
        businessId: store.businessId,
        storeId: store.storeId,
        storeName: store.storeName,
        role: store.role,
        text: input.text,
        products,
        customers: customers.map((c) => c.name),
        suppliers: suppliers.map((s) => s.name),
      });

      if (
        guided &&
        (parsed.intent === "unknown" || (guided !== "expense" && parsed.intent === "query_stock"))
      ) {
        const guidedParsed = parseGuidedEntryInput(guided, input.text);
        if (guidedParsed) parsed = guidedParsed;
      }

      if (parsed.intent === "manage_subscription") {
        return handleCommerceMessage({ ...input, action: COM_BUTTONS.sub });
      }

      return await executeParsedIntent(parsed, input, ctx, store, comCtx, { directMode: !guided });
    }

    return { step: "com_home", commerceContext: comCtx, messages: formatCommerceMenu(ctx) };
  } catch (error) {
    if (error instanceof CommerceError) {
      return {
        step: "com_home",
        commerceContext: comCtx,
        messages: [
          btns(`⚠️ ${error.userMessage}`, [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }]),
        ],
      };
    }
    const errCode =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : "";
    if (errCode === "P2021" || errCode === "P2022") {
      console.error(
        "[commerce/conversation] Schema PostgreSQL non synchronisé (exécutez `prisma db push`) :",
        error,
      );
    } else {
      console.error("[commerce/conversation] erreur :", error);
    }
    const hasStore = Boolean(comCtx.activeStoreId);
    return {
      step: hasStore ? "com_home" : "welcome",
      commerceContext: comCtx,
      messages: [
        btns("Erreur technique. Réessayez.", [
          ...(hasStore
            ? [{ id: COM_BUTTONS.home, label: "🏪 Menu Commerce" }]
            : [{ id: COM_BUTTONS.menuCommerce, label: "🔄 Réessayer" }]),
          { id: "back_menu", label: "🏠 Menu principal" },
        ]),
      ],
    };
  }
}

export async function isUserEnrolledInCommerce(userId: string): Promise<boolean> {
  try {
    const [owned, member] = await Promise.all([
      db.comStore.findFirst({ where: { ownerId: userId, isActive: true }, select: { id: true } }),
      db.comStoreMember.findFirst({ where: { userId, isActive: true }, select: { id: true } }),
    ]);
    return Boolean(owned || member);
  } catch (error) {
    console.error("[commerce/conversation] isUserEnrolledInCommerce erreur :", error);
    return false;
  }
}
