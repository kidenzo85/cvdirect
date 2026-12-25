// ============================================================
// Service n°2 — Types, constantes métier, permissions & utilitaires
// ============================================================

import type { Prisma, PrismaClient } from "@prisma/client";

export type DbTx = Prisma.TransactionClient | PrismaClient;

export type ComRole = "owner" | "manager" | "seller";

export interface ComPermissions {
  canSell: boolean;
  canViewStock: boolean;
  canReceiveReturns: boolean;
  canRecordCashIn: boolean;
  canEditPrices: boolean;
  canEditCostPrices: boolean;
  canAdjustStock: boolean;
  canManagePurchases: boolean;
  canManageExpenses: boolean;
  canCancelOrRefund: boolean;
  canViewProfits: boolean;
  canViewAccounting: boolean;
  canManageEmployees: boolean;
  canManageStores: boolean;
  canWithdrawCash: boolean;
  canCloseCash: boolean;
  canTransferStock: boolean;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<ComRole, ComPermissions> = {
  owner: {
    canSell: true,
    canViewStock: true,
    canReceiveReturns: true,
    canRecordCashIn: true,
    canEditPrices: true,
    canEditCostPrices: true,
    canAdjustStock: true,
    canManagePurchases: true,
    canManageExpenses: true,
    canCancelOrRefund: true,
    canViewProfits: true,
    canViewAccounting: true,
    canManageEmployees: true,
    canManageStores: true,
    canWithdrawCash: true,
    canCloseCash: true,
    canTransferStock: true,
  },
  manager: {
    canSell: true,
    canViewStock: true,
    canReceiveReturns: true,
    canRecordCashIn: true,
    canEditPrices: true,
    canEditCostPrices: false,
    canAdjustStock: true,
    canManagePurchases: true,
    canManageExpenses: true,
    canCancelOrRefund: true,
    canViewProfits: false,
    canViewAccounting: false,
    canManageEmployees: false,
    canManageStores: false,
    canWithdrawCash: false,
    canCloseCash: true,
    canTransferStock: true,
  },
  seller: {
    // Mode vendeur intelligent (§18) : peut vendre, encaisser, voir les stocks,
    // recevoir un retour, mais JAMAIS voir les bénéfices, prix d'achat, autres
    // points de vente, ni annuler/supprimer une opération validée.
    canSell: true,
    canViewStock: true,
    canReceiveReturns: true,
    canRecordCashIn: true,
    canEditPrices: false,
    canEditCostPrices: false,
    canAdjustStock: false,
    canManagePurchases: false,
    canManageExpenses: false,
    canCancelOrRefund: false,
    canViewProfits: false,
    canViewAccounting: false,
    canManageEmployees: false,
    canManageStores: false,
    canWithdrawCash: false,
    canCloseCash: false,
    canTransferStock: false,
  },
};

export interface StoreMemberAccess {
  memberId: string | null;
  businessId: string;
  businessName: string;
  storeId: string;
  storeName: string;
  ownerId: string;
  userId: string;
  role: ComRole;
  permissions: ComPermissions;
  currency: string;
  timezone: string;
  valuationMethod: "weighted_average" | "fifo";
}

export type PaymentMethodKind = "cash" | "mobile_money" | "bank" | "credit";

export type PendingCommerceOp =
  | {
      kind: "sale";
      storeId: string;
      items: Array<{
        productId?: string;
        productName: string;
        quantity: number;
        unit: string;
        unitPrice?: number;
        discountAmount?: number;
      }>;
      payments: Array<{ method: PaymentMethodKind; amount: number }>;
      customerName?: string;
      discountAmount?: number;
      dueDate?: string;
      note?: string;
      stockWarning?: string;
      duplicateWarning?: boolean;
      awaitingField?: "unit_price" | "payment_method" | "customer_name" | "confirm" | "edit_field" | "edit_value" | "new_product_price";
      pendingItemIndex?: number;
      editField?: "quantity" | "unit_price" | "payment_method" | "customer_name" | "discount";
      idempotencyKey: string;
    }
  | {
      kind: "purchase";
      storeId: string;
      items: Array<{
        productId?: string;
        productName: string;
        quantity: number;
        unit: string;
        unitCost?: number;
      }>;
      supplierName?: string;
      transportFee?: number;
      otherFees?: number;
      paidAmount?: number;
      paymentMethod?: "cash" | "mobile_money" | "bank" | "credit";
      dueDate?: string;
      note?: string;
      awaitingField?: "unit_cost" | "payment_method" | "confirm" | "supplier_name";
      pendingItemIndex?: number;
      idempotencyKey: string;
    }
  | {
      kind: "expense";
      storeId: string;
      amount?: number;
      categoryName?: string;
      description?: string;
      paymentMethod?: "cash" | "mobile_money" | "bank";
      awaitingField?: "amount" | "category" | "payment_method" | "confirm";
      idempotencyKey: string;
    }
  | {
      kind: "owner_withdrawal";
      storeId: string;
      amount?: number;
      paymentMethod?: "cash" | "mobile_money" | "bank";
      reason?: string;
      awaitingField?: "amount" | "payment_method" | "confirm";
      idempotencyKey: string;
    }
  | {
      kind: "debt_payment";
      storeId: string;
      customerId?: string;
      customerName?: string;
      amount?: number;
      paymentMethod?: "cash" | "mobile_money" | "bank";
      awaitingField?: "customer_name" | "amount" | "payment_method" | "confirm";
    }
  | {
      kind: "supplier_payment";
      storeId: string;
      supplierId?: string;
      supplierName?: string;
      amount?: number;
      paymentMethod?: "cash" | "mobile_money" | "bank";
      awaitingField?: "supplier_name" | "amount" | "payment_method" | "confirm";
    }
  | {
      kind: "transfer";
      fromStoreId?: string;
      toStoreId?: string;
      productName?: string;
      quantity?: number;
      unit?: string;
      awaitingField?: "from_store" | "to_store" | "product" | "quantity" | "confirm";
    }
  | {
      kind: "adjust_stock";
      storeId: string;
      productId?: string;
      productName?: string;
      newQuantity?: number;
      deltaQuantity?: number;
      unit?: string;
      reason?: string;
      awaitingField?: "product" | "quantity" | "reason" | "confirm";
    }
  | {
      kind: "add_product";
      storeId: string;
      name?: string;
      sellPrice?: number;
      costPrice?: number;
      initialStock?: number;
      baseUnit?: string;
      minThreshold?: number;
      altUnitName?: string;
      altUnitFactor?: number;
      awaitingField?: "name" | "sell_price" | "cost_price" | "initial_stock" | "base_unit" | "confirm";
    }
  | {
      kind: "close_cash";
      storeId: string;
      registerId?: string;
      registerName?: string;
      physicalBalance?: number;
      note?: string;
      awaitingField?: "register" | "physical_balance" | "confirm";
    }
  | {
      kind: "cancel_sale";
      storeId: string;
      saleId?: string;
      receiptNumber?: string;
      reason?: string;
      awaitingField?: "sale_pick" | "reason" | "confirm";
    }
  | {
      kind: "batch";
      operations: Array<{
        kind: "sale" | "purchase" | "expense" | "debt_payment" | "owner_withdrawal";
        summary: string;
        payload: Record<string, unknown>;
      }>;
    }
  | {
      kind: "add_employee";
      storeId: string;
      name?: string;
      phone?: string;
      role?: "seller" | "manager";
      commissionRate?: number;
      awaitingField?: "name" | "phone" | "role" | "confirm";
    }
  | {
      kind: "add_store";
      businessId?: string;
      storeName?: string;
      location?: string;
      awaitingField?: "business" | "name" | "location" | "confirm";
    }
  | {
      kind: "add_business";
      businessName?: string;
      activityType?: string;
      city?: string;
      storeName?: string;
      awaitingField?: "name" | "activity" | "city" | "store_name" | "confirm";
    }
  | {
      kind: "catalog_import";
      storeId: string;
      items: Array<{
        name: string;
        costPrice?: number | null;
        sellPrice: number;
        initialStock?: number | null;
        unit: string;
        category?: string;
      }>;
    };

export interface CommerceSessionContext {
  activeBusinessId?: string;
  activeStoreId?: string;
  lastMenuSection?: string;
  pendingOp?: PendingCommerceOp;
  onboarding?: {
    ownerName?: string;
    businessName?: string;
    activityType?: string;
    city?: string;
    storeName?: string;
    businessId?: string;
    storeId?: string;
    catalogItems?: Array<{
      name: string;
      costPrice?: number | null;
      sellPrice: number;
      initialStock?: number | null;
      unit: string;
      category?: string;
    }>;
  };
  lastConfirmedSaleId?: string;
  /** Dernier mouvement de stock saisi en un message (permet « ↩️ Annuler » en un clic). */
  lastStockMove?: {
    productId: string;
    productName: string;
    deltaBase: number;
    unit: string;
  };
  guidedEntry?: "sale" | "purchase" | "expense" | "stock_in";
}

export const ZERO_DECIMAL_CURRENCIES = new Set(["XAF", "XOF", "GNF", "RWF", "JPY", "KRW"]);

export function roundMoney(amount: number, currency = "XAF"): number {
  if (!Number.isFinite(amount)) return 0;
  if (ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())) {
    return Math.round(amount);
  }
  return Math.round(amount * 100) / 100;
}

export function formatMoney(amount: number | null | undefined, currency = "XAF"): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "Non renseigné";
  }
  const rounded = roundMoney(amount, currency);
  const label = currency.toUpperCase() === "XAF" ? "FCFA" : currency.toUpperCase();
  const formatted = new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2,
  })
    .format(rounded)
    .replace(/\u202f|\u00a0/g, " ");
  return `${formatted} ${label}`;
}

export function deaccentLower(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function normalizeName(input: string): string {
  return deaccentLower(input)
    .replace(/['’`´]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeUnitName(raw: string): string {
  const flat = normalizeName(raw);
  const aliases: Record<string, string> = {
    piece: "piece",
    pieces: "piece",
    pce: "piece",
    unite: "piece",
    unites: "piece",
    u: "piece",
    sac: "sac",
    sacs: "sac",
    carton: "carton",
    cartons: "carton",
    ctn: "carton",
    bouteille: "bouteille",
    bouteilles: "bouteille",
    btl: "bouteille",
    paquet: "paquet",
    paquets: "paquet",
    pkt: "paquet",
    kg: "kg",
    kilo: "kg",
    kilos: "kg",
    kilogramme: "kg",
    kilogrammes: "kg",
    litre: "litre",
    litres: "litre",
    l: "litre",
    boite: "boite",
    boites: "boite",
    bidon: "bidon",
    bidons: "bidon",
    casier: "casier",
    casiers: "casier",
    douzaine: "douzaine",
    douzaines: "douzaine",
    palette: "palette",
    palettes: "palette",
    metre: "metre",
    metres: "metre",
    m: "metre",
    plat: "plat",
    plats: "plat",
    verre: "verre",
    verres: "verre",
  };
  return aliases[flat] ?? (flat || "piece");
}

export function sanitizeText(input: string | undefined | null, max = 300): string {
  if (!input) return "";
  return input
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const FRENCH_NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
  vingt: 20,
  trente: 30,
  quarante: 40,
  cinquante: 50,
  soixante: 60,
  cent: 100,
  cents: 100,
  mille: 1000,
  milles: 1000,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six_en: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twenty: 20,
  fifty: 50,
  hundred: 100,
  thousand: 1000,
};

/**
 * Parse les montants/quantités courants en français camerounais :
 * « 18 000 », « 18.000 », « 18k », « 18 mille », « 1,5 million », « cinq », « quinze mille ».
 */
export function parseFrenchNumber(raw: string): number | null {
  const cleaned = deaccentLower(raw)
    .replace(/fcfa|cfa|xaf|francs?|f\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;

  // Format « 18 mille », « 12.5 mille », « 18k », « 2 millions »
  const suffixMatch = cleaned.match(/^([\d\s.,]+)\s*(mille|milles|k|million|millions|m)\b/);
  if (suffixMatch) {
    const baseStr = suffixMatch[1].replace(/\s+/g, "").replace(",", ".");
    // Si point utilisé comme séparateur de milliers (ex: 1.500), garde float sinon.
    const num = Number(baseStr.replace(/\.(?=\d{3}(?:\D|$))/g, ""));
    if (Number.isFinite(num)) {
      const mult = suffixMatch[2].startsWith("million") || suffixMatch[2] === "m" ? 1_000_000 : 1_000;
      return Math.round(num * mult * 100) / 100;
    }
  }

  // Nombre purement numérique avec espaces ou points de milliers (ex: 18 000 ou 18.000)
  const numericCandidate = cleaned.replace(/\s+/g, "");
  if (/^-?\d+(?:[.,]\d+)?$/.test(numericCandidate)) {
    const normalized = numericCandidate.replace(",", ".");
    const num = Number(normalized);
    if (Number.isFinite(num)) return num;
  }
  if (/^-?\d{1,3}(?:[.\s]\d{3})+(?:,\d+)?$/.test(cleaned)) {
    const normalized = cleaned.replace(/[.\s]/g, "").replace(",", ".");
    const num = Number(normalized);
    if (Number.isFinite(num)) return num;
  }

  // Mots français simples (« cinq », « vingt cinq mille », « deux cents »)
  const tokens = cleaned.replace(/-/g, " ").split(/\s+/).filter(Boolean);
  let total = 0;
  let current = 0;
  let matchedAny = false;
  for (const tok of tokens) {
    if (tok === "et") continue;
    if (/^\d+(?:[.,]\d+)?$/.test(tok)) {
      current += Number(tok.replace(",", "."));
      matchedAny = true;
      continue;
    }
    const val = FRENCH_NUMBER_WORDS[tok];
    if (val === undefined) {
      if (!matchedAny) return null;
      break;
    }
    matchedAny = true;
    if (val === 1000) {
      total += (current || 1) * 1000;
      current = 0;
    } else if (val === 100) {
      current = (current || 1) * 100;
    } else {
      current += val;
    }
  }
  if (!matchedAny) return null;
  return total + current;
}

export const DEFAULT_EXPENSE_CATEGORIES: ReadonlyArray<{
  name: string;
  accountCode: string;
}> = [
  { name: "Loyer", accountCode: "622" },
  { name: "Électricité", accountCode: "6051" },
  { name: "Eau", accountCode: "6052" },
  { name: "Transport", accountCode: "611" },
  { name: "Salaires", accountCode: "661" },
  { name: "Connexion Internet", accountCode: "628" },
  { name: "Entretien", accountCode: "624" },
  { name: "Taxes et frais administratifs", accountCode: "641" },
  { name: "Frais bancaires et Mobile Money", accountCode: "631" },
  { name: "Divers", accountCode: "658" },
];

export const DEFAULT_OHADA_ACCOUNTS: ReadonlyArray<{
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "revenue" | "expense";
}> = [
  { code: "101", name: "Capital & Apports initiaux", type: "equity" },
  { code: "108", name: "Compte de l'exploitant (Retraits / Apports)", type: "equity" },
  { code: "310", name: "Stocks de marchandises", type: "asset" },
  { code: "401", name: "Fournisseurs (Dettes)", type: "liability" },
  { code: "411", name: "Clients (Créances)", type: "asset" },
  { code: "521", name: "Banque", type: "asset" },
  { code: "531", name: "Mobile Money professionnel", type: "asset" },
  { code: "571", name: "Caisse Espèces", type: "asset" },
  { code: "601", name: "Achats de marchandises", type: "expense" },
  { code: "603", name: "Coût des marchandises vendues (CMV)", type: "expense" },
  { code: "6051", name: "Électricité", type: "expense" },
  { code: "6052", name: "Eau", type: "expense" },
  { code: "611", name: "Transports sur achats & courses", type: "expense" },
  { code: "622", name: "Loyers et charges locatives", type: "expense" },
  { code: "624", name: "Entretien et réparations", type: "expense" },
  { code: "628", name: "Frais de télécommunication / Internet", type: "expense" },
  { code: "631", name: "Frais bancaires et Mobile Money", type: "expense" },
  { code: "641", name: "Impôts, taxes et frais administratifs", type: "expense" },
  { code: "658", name: "Charges diverses d'exploitation", type: "expense" },
  { code: "659", name: "Pertes / Écarts de stock et de caisse", type: "expense" },
  { code: "661", name: "Rémunérations & Commissions du personnel", type: "expense" },
  { code: "701", name: "Ventes de marchandises", type: "revenue" },
  { code: "709", name: "Rabais, remises et annulations sur ventes", type: "revenue" },
  { code: "759", name: "Surplus / Gains d'inventaire et de caisse", type: "revenue" },
];

export const ACCOUNTING_LEGAL_DISCLAIMER =
  "Note : Ces chiffres reflètent une comptabilité de gestion interne destinée au pilotage quotidien. " +
  "Ils ne remplacent pas une comptabilité réglementaire certifiée conforme aux obligations fiscales et au référentiel OHADA.";
