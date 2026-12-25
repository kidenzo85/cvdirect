import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { GET as adminAuditGet } from "@/app/api/admin/audit/route";
import { POST as adminAuthPost } from "@/app/api/admin/auth/route";
import { GET as adminAiGet, PATCH as adminAiPatch } from "@/app/api/admin/ai/route";
import { GET as adminJobsGet, POST as adminJobsPost } from "@/app/api/admin/jobs/route";
import { GET as adminOverviewGet } from "@/app/api/admin/overview/route";
import { GET as adminPaymentsGet } from "@/app/api/admin/payments/route";
import { GET as adminPlansGet } from "@/app/api/admin/plans/route";
import { GET as adminPromosGet } from "@/app/api/admin/promotions/route";
import { GET as adminUsersGet, PATCH as adminUsersPatch } from "@/app/api/admin/users/route";
import { GET as exportDownloadGet } from "@/app/api/commerce/exports/[token]/route";
import { GET as cronJobsGet, HEAD as cronJobsHead } from "@/app/api/commerce/jobs/run/route";
import { POST as paymentsWebhookPost } from "@/app/api/payments/webhook/route";
import {
  getBalanceSheet,
  getGeneralLedger,
  getIncomeStatement,
  getTrialBalance,
} from "@/lib/server/commerce/accounting";
import { createBusinessWithStore, createStore, ensureDefaultPlans } from "@/lib/server/commerce/bootstrap";
import { closeCashSession, initializeRegisterBalance, openCashSession } from "@/lib/server/commerce/cash";
import {
  createCustomerWithOptionalDebt,
  listDebtors,
  recordDebtPayment,
} from "@/lib/server/commerce/customers";
import { inviteEmployee } from "@/lib/server/commerce/employees";
import { createExpense, recordOwnerWithdrawal } from "@/lib/server/commerce/expenses";
import {
  generateExcelExport,
  generateFinancialReportPdf,
  generateSaleReceiptPdf,
} from "@/lib/server/commerce/exports";
import { generateProactiveInsights, generateSalesForecast } from "@/lib/server/commerce/insights";
import {
  adjustInventory,
  createProduct,
  listStoreProducts,
  transferStock,
} from "@/lib/server/commerce/inventory";
import { runPendingScheduledJobs } from "@/lib/server/commerce/jobs";
import { sendCommerceNotification } from "@/lib/server/commerce/notifications";
import { CommerceError } from "@/lib/server/commerce/permissions";
import { createPurchase, paySupplierDebt } from "@/lib/server/commerce/purchases";
import {
  getConsolidatedReport,
  getMostProfitableProducts,
  getStoreDashboardReport,
  getTopSellingProducts,
} from "@/lib/server/commerce/reports";
import { cancelOrRefundSale, createSale } from "@/lib/server/commerce/sales";
import {
  confirmCommercePayment,
  createSubscriptionCheckout,
  getEffectiveCommerceSubscription,
} from "@/lib/server/commerce/subscriptions";
import { ACCOUNTING_LEGAL_DISCLAIMER } from "@/lib/server/commerce/types";
import { db } from "@/lib/server/db";
import { processIncomingMessage } from "@/lib/server/whatsapp/engine";

const RUN_TAG = Date.now().toString().slice(-6);
const PHONE_ONB = `2376901${RUN_TAG}`;
const PHONE_OWNER_A = `2376902${RUN_TAG}`;
const PHONE_OWNER_B = `2376903${RUN_TAG}`;
const PHONE_SELLER = `2376904${RUN_TAG}`;
const PHONE_MANAGER = `2376905${RUN_TAG}`;
const PHONE_CV = `2376906${RUN_TAG}`;
const PHONE_TAP = `2376907${RUN_TAG}`;
const PROMO_CODE = `TEST20_${RUN_TAG}`;

let ownerAId = "";
let ownerBId = "";
let sellerId = "";
let managerId = "";
let businessAId = "";
let storeAkwaId = "";
let storeBepandaId = "";
let rizProductId = "";
let savonProductId = "";
let mixedSaleId = "";
let creditSale2Id = "";
let adminCookieHeader = "";

describe("Service 2 — Exhaustive Commerce, UX, RBAC, Subscriptions & Accounting Suite", () => {
  before(async () => {
    await ensureDefaultPlans();

    const [uA, uB] = await Promise.all([
      db.wUser.create({
        data: {
          whatsappNumber: PHONE_OWNER_A,
          name: "Owner Alpha",
          referralCode: `OA-${RUN_TAG}`,
        },
      }),
      db.wUser.create({
        data: {
          whatsappNumber: PHONE_OWNER_B,
          name: "Owner Beta",
          referralCode: `OB-${RUN_TAG}`,
        },
      }),
    ]);
    ownerAId = uA.id;
    ownerBId = uB.id;

    // Inbound message within 24h for Owner A
    await db.wMessage.create({
      data: {
        userId: ownerAId,
        direction: "in",
        kind: "text",
        messageKey: `seed-in-${RUN_TAG}`,
        body: { text: "bonjour" },
      },
    });

    const bizA = await createBusinessWithStore(ownerAId, {
      ownerName: "Owner Alpha",
      businessName: "Ets Alpha Distribution",
      activityType: "Alimentation générale",
      city: "Douala",
      storeName: "Boutique Akwa",
      currency: "XAF",
      valuationMethod: "weighted_average",
    });
    businessAId = bizA.business.id;
    storeAkwaId = bizA.store.id;

    await initializeRegisterBalance(ownerAId, {
      storeId: storeAkwaId,
      type: "cash",
      amount: 200000,
      note: "Caisse initiale test",
    });

    // Upgrade Owner A to multi-store Pro so multi-store transfers & employees have room
    const growthPlan = await db.comPlan.findUniqueOrThrow({ where: { code: "growth" } });
    await db.comSubscription.updateMany({
      where: { userId: ownerAId },
      data: {
        planId: growthPlan.id,
        status: "active",
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    const store2 = await createStore(ownerAId, {
      businessId: businessAId,
      name: "Boutique Bépanda",
      location: "Bépanda",
    });
    storeBepandaId = store2.id;

    await createBusinessWithStore(ownerBId, {
      ownerName: "Owner Beta",
      businessName: "Boutique Beta",
      storeName: "Shop Beta",
      currency: "XAF",
    });

    const sellerMember = await inviteEmployee(ownerAId, {
      businessId: businessAId,
      storeId: storeAkwaId,
      name: "Paul Vendeur",
      phone: PHONE_SELLER,
      role: "seller",
      commissionRate: 5,
    });
    sellerId = sellerMember.member.userId;

    const managerMember = await inviteEmployee(ownerAId, {
      businessId: businessAId,
      storeId: storeAkwaId,
      name: "Marie Gérante",
      phone: PHONE_MANAGER,
      role: "manager",
    });
    managerId = managerMember.member.userId;
  });

  after(async () => {
    const phones = [PHONE_ONB, PHONE_OWNER_A, PHONE_OWNER_B, PHONE_SELLER, PHONE_MANAGER, PHONE_CV];
    await db.comPromotion.deleteMany({ where: { code: PROMO_CODE } }).catch(() => {});
    await db.comScheduledJob.deleteMany({ where: { dedupeKey: { contains: "manual:" } } }).catch(() => {});
    await db.wUser.deleteMany({ where: { whatsappNumber: { in: phones } } }).catch(() => {});
  });

  it("Scenario 1: Guided WhatsApp onboarding creates Business, Store, OHADA Accounts & Trial Subscription", async () => {
    const r0 = await processIncomingMessage(PHONE_ONB, { kind: "text", text: "bonjour" }, `s1-0-${RUN_TAG}`);
    assert.ok(r0.length > 0);

    const r1 = await processIncomingMessage(PHONE_ONB, { kind: "list_reply", listId: "menu_commerce", text: "Gérer mon commerce" }, `s1-1-${RUN_TAG}`);
    assert.match(r1[0]?.text ?? "", /prénom et nom/i);

    await processIncomingMessage(PHONE_ONB, { kind: "text", text: "Aminata Diallo" }, `s1-2-${RUN_TAG}`);
    await processIncomingMessage(PHONE_ONB, { kind: "text", text: "Épicerie Diallo, Alimentation, Bastos, Yaoundé" }, `s1-3-${RUN_TAG}`);
    await processIncomingMessage(PHONE_ONB, { kind: "text", text: "Caisse 500000, MoMo 100000" }, `s1-4-${RUN_TAG}`);
    await processIncomingMessage(PHONE_ONB, { kind: "text", text: "Savon Luxe 750 10" }, `s1-5-${RUN_TAG}`);
    const rDone = await processIncomingMessage(PHONE_ONB, { kind: "button", buttonId: "com_onb_finish", text: "✅ Terminer" }, `s1-6-${RUN_TAG}`);

    assert.ok(rDone.some((m) => (m.text ?? "").includes("espace commercial est prêt")));

    const onbUser = await db.wUser.findUniqueOrThrow({ where: { whatsappNumber: PHONE_ONB } });
    const [bizCount, accCount, sub] = await Promise.all([
      db.comBusiness.count({ where: { ownerId: onbUser.id } }),
      db.comAccount.count({ where: { ownerId: onbUser.id } }),
      getEffectiveCommerceSubscription(onbUser.id),
    ]);
    assert.equal(bizCount, 1);
    assert.ok(accCount >= 10);
    assert.equal(sub?.status, "trial");

    const tb = await getTrialBalance({ ownerId: onbUser.id });
    assert.equal(tb.isBalanced, true);
  });

  it("Scenario 3 & 4: Multi-unit conversion, purchase with landed transport fee, supplier debt & FIFO/CMP", async () => {
    const riz = await createProduct(ownerAId, {
      storeId: storeAkwaId,
      name: "Riz Parfumé",
      baseUnit: "unité",
      costPrice: 500,
      sellPrice: 800,
      initialQuantity: 0,
      minStockThreshold: 5,
      additionalUnits: [{ unitName: "carton", factorToBase: 24, sellPriceOverride: 18000 }],
    });
    rizProductId = riz.id;

    // Buy 2 cartons (48 units) at 12000/carton (= 24000) + 2400 transport fee = 26400 total
    // Landed unit cost = 26400 / 48 = 550 XAF per unit
    // Paid 20000 cash, 6400 credit owed to supplier
    const pur = await createPurchase(ownerAId, {
      storeId: storeAkwaId,
      supplierName: "Grossiste Riz Cameroun",
      items: [{ productId: rizProductId, productName: "Riz Parfumé", quantity: 2, unit: "carton", unitCost: 12000 }],
      transportFee: 2400,
      paidAmount: 20000,
      paymentMethod: "cash",
    });

    assert.equal(pur.totalAmount, 26400);
    assert.equal(pur.debtAmount, 6400);

    const rizInv = await db.comInventory.findUniqueOrThrow({ where: { productId: rizProductId } });
    assert.equal(rizInv.quantityBase, 48);
    assert.equal(rizInv.avgUnitCost, 550);

    // Sell 10 single units -> 38 remaining
    const unitSale = await createSale(ownerAId, {
      storeId: storeAkwaId,
      items: [{ productId: rizProductId, productName: "Riz Parfumé", quantity: 10, unit: "unité", unitPrice: 800 }],
      payments: [{ method: "cash", amount: 8000 }],
    });
    assert.equal(unitSale.sale.totalAmount, 8000);
    assert.equal(unitSale.sale.items[0]?.lineCogs, 5500);

    const rizInvAfter = await db.comInventory.findUniqueOrThrow({ where: { productId: rizProductId } });
    assert.equal(rizInvAfter.quantityBase, 38);
  });

  it("Scenario 5: Supplier debt repayment settles open supplier payable", async () => {
    const res = await paySupplierDebt(ownerAId, {
      storeId: storeAkwaId,
      supplierName: "Grossiste Riz Cameroun",
      amount: 6400,
      paymentMethod: "cash",
    });
    assert.equal(res.paidAmount, 6400);
    assert.equal(res.remainingDebt, 0);
  });

  it("Scenario 2: Multi-item sale with discount, mixed payment (cash+momo+credit) & PDF receipt export route", async () => {
    const savon = await createProduct(ownerAId, {
      storeId: storeAkwaId,
      name: "Savon Luxe",
      baseUnit: "pièce",
      costPrice: 400,
      sellPrice: 750,
      initialQuantity: 50,
      minStockThreshold: 5,
    });
    savonProductId = savon.id;

    // 4 * 750 (3000) + 2 * 800 (1600) = 4600; discount 600 => total 4000
    // Paid: 1500 cash + 1000 mobile_money + 1500 credit => Customer Moussa owes 1500
    const res = await createSale(ownerAId, {
      storeId: storeAkwaId,
      items: [
        { productId: savonProductId, productName: "Savon Luxe", quantity: 4, unit: "pièce", unitPrice: 750 },
        { productId: rizProductId, productName: "Riz Parfumé", quantity: 2, unit: "unité", unitPrice: 800 },
      ],
      discountAmount: 600,
      payments: [
        { method: "cash", amount: 1500 },
        { method: "mobile_money", amount: 1000 },
        { method: "credit", amount: 1500 },
      ],
      customerName: "Moussa Client",
    });
    mixedSaleId = res.sale.id;

    assert.equal(res.sale.totalAmount, 4000);
    assert.equal(res.sale.paidAmount, 2500);
    assert.equal(res.sale.creditAmount, 1500);

    const pdf = await generateSaleReceiptPdf(ownerAId, mixedSaleId);
    const pdfBuf = Buffer.from(pdf.base64, "base64");
    assert.equal(pdfBuf.subarray(0, 5).toString("utf8"), "%PDF-");

    const dlRes = await exportDownloadGet(
      new Request(`http://localhost/api/commerce/exports/${pdf.token}`),
      { params: Promise.resolve({ token: pdf.token }) },
    );
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get("content-type"), "application/pdf");
  });

  it("Scenario 6: Customer partial FIFO debt repayments settle oldest debt first", async () => {
    const sale2 = await createSale(ownerAId, {
      storeId: storeAkwaId,
      items: [{ productId: savonProductId, productName: "Savon Luxe", quantity: 4, unit: "pièce", unitPrice: 750 }],
      payments: [{ method: "credit", amount: 3000 }],
      customerName: "Moussa Client",
    });
    creditSale2Id = sale2.sale.id;

    const payRes = await recordDebtPayment(ownerAId, {
      storeId: storeAkwaId,
      customerName: "Moussa Client",
      amount: 2500,
      paymentMethod: "cash",
    });

    assert.equal(payRes.paidAmount, 2500);
    assert.equal(payRes.remainingDebt, 2000);

    const debts = await listDebtors(ownerAId, { storeId: storeAkwaId });
    const moussa = debts.find((d) => d.customerName === "Moussa Client");
    assert.equal(moussa?.totalRemaining, 2000);

    const oldestDebtRow = await db.comCustomerDebt.findFirstOrThrow({ where: { saleId: mixedSaleId } });
    const newerDebtRow = await db.comCustomerDebt.findFirstOrThrow({ where: { saleId: creditSale2Id } });
    assert.equal(oldestDebtRow.status, "settled");
    assert.equal(oldestDebtRow.remainingAmount, 0);
    assert.equal(newerDebtRow.status, "partial");
    assert.equal(newerDebtRow.remainingAmount, 2000);
  });

  it("Scenario 7 & Accounting #8/#9: Expenses reduce P&L profit whereas Owner withdrawals debit 108 equity only", async () => {
    const plBefore = await getIncomeStatement({ ownerId: ownerAId, businessId: businessAId });

    await createExpense(ownerAId, {
      storeId: storeAkwaId,
      amount: 3000,
      categoryName: "Transport",
      description: "Livraison ville",
      paymentMethod: "cash",
    });

    const plAfterExpense = await getIncomeStatement({ ownerId: ownerAId, businessId: businessAId });
    assert.equal(plAfterExpense.totalExpenses, plBefore.totalExpenses + 3000);
    assert.equal(plAfterExpense.netProfit, plBefore.netProfit - 3000);

    await recordOwnerWithdrawal(ownerAId, {
      storeId: storeAkwaId,
      amount: 10000,
      paymentMethod: "cash",
      reason: "Retrait familial",
    });

    const plAfterWithdrawal = await getIncomeStatement({ ownerId: ownerAId, businessId: businessAId });
    assert.equal(plAfterWithdrawal.totalExpenses, plAfterExpense.totalExpenses);
    assert.equal(plAfterWithdrawal.netProfit, plAfterExpense.netProfit);

    const ledger108 = await getGeneralLedger({
      ownerId: ownerAId,
      businessId: businessAId,
      accountCode: "108",
    });
    assert.ok(
      ledger108.accounts.some(
        (acc) => acc.accountCode === "108" && acc.entries.some((l) => l.debit === 10000),
      ),
    );
  });

  it("Scenario 8: Cash session open & close with discrepancy notifies owner", async () => {
    const opened = await openCashSession(ownerAId, {
      storeId: storeAkwaId,
      registerType: "cash",
    });
    const physicalWithShortage = Math.max(0, (opened.register.currentBalance ?? 0) - 500);
    const closed = await closeCashSession(ownerAId, {
      storeId: storeAkwaId,
      registerType: "cash",
      physicalBalance: physicalWithShortage,
      note: "Clôture test écart",
    });
    assert.equal(closed.discrepancy, -500);

    const notif = await db.comNotification.findFirst({
      where: { userId: ownerAId, type: "cash_discrepancy" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(notif);
  });

  it("Scenario 9 & 10: Inventory physical adjustment and Inter-store transfer preserve stock valuation", async () => {
    await adjustInventory(ownerAId, {
      storeId: storeAkwaId,
      productId: savonProductId,
      newQuantityBase: 40,
      reason: "Casse inventaire",
    });
    const savonInv = await db.comInventory.findUniqueOrThrow({ where: { productId: savonProductId } });
    assert.equal(savonInv.quantityBase, 40);

    await transferStock(ownerAId, {
      fromStoreId: storeAkwaId,
      toStoreId: storeBepandaId,
      productId: savonProductId,
      quantity: 10,
      unit: "pièce",
      note: "Réappro Bépanda",
    });

    const srcInv = await db.comInventory.findUniqueOrThrow({ where: { productId: savonProductId } });
    const destProd = await db.comProduct.findFirstOrThrow({
      where: { storeId: storeBepandaId, normalizedName: "savon luxe" },
      include: { inventory: true },
    });
    assert.equal(srcInv.quantityBase, 30);
    assert.equal(destProd.inventory?.quantityBase, 10);
  });

  it("Scenario 11: Traceable sale cancellation & reversal keeps original sale and restores balance", async () => {
    const qtyBeforeCancel = (
      await db.comInventory.findUniqueOrThrow({ where: { productId: savonProductId } })
    ).quantityBase;
    assert.ok(qtyBeforeCancel !== null);

    const cancelled = await cancelOrRefundSale(ownerAId, {
      saleId: creditSale2Id,
      mode: "cancelled",
      reason: "Erreur de commande test",
    });
    assert.equal(cancelled.status, "cancelled");

    const qtyAfterCancel = (
      await db.comInventory.findUniqueOrThrow({ where: { productId: savonProductId } })
    ).quantityBase;
    assert.equal(qtyAfterCancel, qtyBeforeCancel + 4);

    const originalStillExists = await db.comSale.findUnique({ where: { id: creditSale2Id } });
    assert.ok(originalStillExists);
    const reversals = await db.comJournalEntry.count({
      where: { ownerId: ownerAId, reversesEntryId: { not: null } },
    });
    assert.ok(reversals >= 1);
  });

  it("Scenario 12 & 13: RBAC (Mode Vendeur Intelligent) and Multi-tenant isolation", async () => {
    const sellerProducts = await listStoreProducts(sellerId, storeAkwaId);
    assert.ok(sellerProducts.length >= 2);
    assert.equal(sellerProducts[0]?.costPrice, null);

    const sellerSale = await createSale(sellerId, {
      storeId: storeAkwaId,
      items: [{ productId: savonProductId, productName: "Savon Luxe", quantity: 1, unit: "pièce", unitPrice: 750 }],
      payments: [{ method: "cash", amount: 750 }],
    });
    assert.equal(sellerSale.sale.status, "completed");

    await assert.rejects(
      () => getStoreDashboardReport(sellerId, storeAkwaId, "month"),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 403,
    );

    await assert.rejects(
      () => cancelOrRefundSale(sellerId, { saleId: sellerSale.sale.id, mode: "cancelled", reason: "test" }),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 403,
    );

    await assert.rejects(
      () => listStoreProducts(sellerId, storeBepandaId),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 403,
    );

    const sellerProfitChat = await processIncomingMessage(
      PHONE_SELLER,
      { kind: "text", text: "quel est mon bénéfice aujourd'hui ?" },
      `s12-seller-${RUN_TAG}`,
    );
    const joinedSellerText = sellerProfitChat.map((m) => m.text ?? "").join(" ");
    assert.match(joinedSellerText, /réservé|accès|propriétaire|responsable/i);

    const managerProducts = await listStoreProducts(managerId, storeAkwaId);
    assert.ok(managerProducts.length >= 2);

    await assert.rejects(
      () => listStoreProducts(ownerBId, storeAkwaId),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        createCustomerWithOptionalDebt(ownerBId, {
          storeId: storeAkwaId,
          name: "Intruder",
        }),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 403,
    );
  });

  it("Scenario 14: Consolidated reporting, AI insights, forecast, PDF report & multi-sheet XLSX export", async () => {
    const [consolidated, top, profitable, insights, forecast, pdfRep, xlsxRep] = await Promise.all([
      getConsolidatedReport(ownerAId, { businessId: businessAId, period: "month" }),
      getTopSellingProducts({ ownerId: ownerAId, storeId: storeAkwaId }),
      getMostProfitableProducts({ ownerId: ownerAId, storeId: storeAkwaId }),
      generateProactiveInsights(ownerAId, "XAF"),
      generateSalesForecast(ownerAId, storeAkwaId, "XAF"),
      generateFinancialReportPdf(ownerAId, { storeId: storeAkwaId, businessId: businessAId, period: "month" }),
      generateExcelExport(ownerAId, { storeId: storeAkwaId, businessId: businessAId, kind: "all" }),
    ]);

    assert.equal(consolidated.storesCount, 2);
    assert.ok(top.length >= 1);
    assert.ok(profitable.length >= 1);
    assert.ok(Array.isArray(insights));
    assert.ok(typeof forecast.projectedNext30Days === "number");
    assert.equal(Buffer.from(pdfRep.base64, "base64").subarray(0, 5).toString("utf8"), "%PDF-");

    const xlsxBuf = Buffer.from(xlsxRep.base64, "base64");
    assert.equal(xlsxBuf[0], 0x50);
    assert.equal(xlsxBuf[1], 0x4b);

    const dlXlsx = await exportDownloadGet(
      new Request(`http://localhost/api/commerce/exports/${xlsxRep.token}`),
      { params: Promise.resolve({ token: xlsxRep.token }) },
    );
    assert.equal(dlXlsx.status, 200);
    assert.ok(dlXlsx.headers.get("content-type")?.includes("spreadsheetml"));
  });

  it("Accounting Tests 1–10: Every journal entry, Trial Balance, P&L, Balance Sheet & OHADA disclaimer are strictly balanced", async () => {
    const entries = await db.comJournalEntry.findMany({
      where: { ownerId: ownerAId },
      include: { lines: true },
    });
    assert.ok(entries.length >= 8);

    for (const entry of entries) {
      const dr = entry.lines.reduce((s, l) => s + l.debit, 0);
      const cr = entry.lines.reduce((s, l) => s + l.credit, 0);
      assert.ok(Math.abs(dr - cr) < 0.01, `Unbalanced journal entry ${entry.id}: dr=${dr}, cr=${cr}`);
    }

    const [tb, pl, bs] = await Promise.all([
      getTrialBalance({ ownerId: ownerAId, businessId: businessAId }),
      getIncomeStatement({ ownerId: ownerAId, businessId: businessAId }),
      getBalanceSheet({ ownerId: ownerAId, businessId: businessAId }),
    ]);
    assert.equal(tb.isBalanced, true);
    assert.equal(bs.isBalanced, true);
    assert.ok(Math.abs(tb.totalDebit - tb.totalCredit) < 0.01);
    assert.ok(Math.abs(bs.assets.totalAssets - bs.liabilitiesAndEquity.totalLiabilitiesAndEquity) < 0.01);
    assert.equal(pl.disclaimer, ACCOUNTING_LEGAL_DISCLAIMER);
    assert.equal(bs.disclaimer, ACCOUNTING_LEGAL_DISCLAIMER);

    const codes = new Set(tb.rows.map((r) => r.accountCode));
    for (const code of ["571", "531", "411", "401", "701", "603", "310", "108"]) {
      assert.ok(codes.has(code), `Missing OHADA account ${code} in trial balance`);
    }
  });

  it("Scenario 15: Subscriptions (My-CoolPay, PayPal webhook, Promo, Bundle, Idempotency, Grace, Suspended)", async () => {
    await db.comPromotion.create({
      data: {
        code: PROMO_CODE,
        name: "Launch 20%",
        discountPercent: 20,
        maxUses: 5,
        isActive: true,
      },
    });

    const mcpPay = await createSubscriptionCheckout({
      userId: ownerBId,
      planCode: "growth",
      provider: "mycoolpay",
      promoCode: PROMO_CODE,
    });
    assert.equal(mcpPay.amount, 12000);
    assert.equal(mcpPay.status, "pending");

    const conf1 = await confirmCommercePayment({
      providerTransactionId: mcpPay.providerTransactionId,
      provider: "mycoolpay",
      externalEventId: `evt-mcp-${RUN_TAG}`,
    });
    assert.equal(conf1.alreadyProcessed, false);

    const confDup = await confirmCommercePayment({
      providerTransactionId: mcpPay.providerTransactionId,
      provider: "mycoolpay",
      externalEventId: `evt-mcp-${RUN_TAG}`,
    });
    assert.equal(confDup.alreadyProcessed, true);

    const ppPay = await createSubscriptionCheckout({
      userId: ownerBId,
      planCode: "enterprise_bundle",
      provider: "paypal",
    });
    assert.equal(ppPay.currency, "USD");
    assert.ok(ppPay.providerTransactionId.startsWith("PP-SIM-"));

    const ppHookRes = await paymentsWebhookPost(
      new Request("http://localhost/api/payments/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "paypal",
          event_type: "PAYMENT.CAPTURE.COMPLETED",
          event_id: `evt-pp-${RUN_TAG}`,
          transaction_id: ppPay.providerTransactionId,
        }),
      }),
    );
    assert.equal(ppHookRes.status, 200);

    const activeSubB = await getEffectiveCommerceSubscription(ownerBId);
    assert.equal(activeSubB?.status, "active");
    assert.equal(activeSubB?.plan.code, "enterprise_bundle");
    assert.equal(activeSubB?.plan.cvMonthlyQuota, 10);

    await db.comSubscription.update({
      where: { id: activeSubB!.id },
      data: {
        currentPeriodEnd: new Date(Date.now() - 24 * 60 * 60 * 1000),
        graceEndsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      },
    });
    const graceSub = await getEffectiveCommerceSubscription(ownerBId);
    assert.equal(graceSub?.status, "grace_period");

    await db.comSubscription.update({
      where: { id: activeSubB!.id },
      data: {
        graceEndsAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });
    const suspSub = await getEffectiveCommerceSubscription(ownerBId);
    assert.equal(suspSub?.status, "suspended");

    const ownerBStore = await db.comStore.findFirstOrThrow({ where: { ownerId: ownerBId } });
    await assert.rejects(
      () =>
        createProduct(ownerBId, {
          storeId: ownerBStore.id,
          name: "Blocked Product",
          sellPrice: 1000,
        }),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 402,
    );
    const productsStillReadable = await listStoreProducts(ownerBId, ownerBStore.id);
    assert.ok(Array.isArray(productsStillReadable));
  });

  it("Scenario 16: Scheduled jobs & 24h WhatsApp window notification compliance", async () => {
    const sentNotif = await sendCommerceNotification({
      userId: ownerAId,
      type: "daily_summary",
      title: "Test 24h OK",
      body: "Résumé test",
      dedupeKey: `t16-in-${RUN_TAG}`,
    });
    assert.equal(sentNotif?.status, "sent");

    const skippedNotif = await sendCommerceNotification({
      userId: ownerBId,
      type: "daily_summary",
      title: "Test 24h Skip",
      body: "Hors fenêtre",
      dedupeKey: `t16-out-${RUN_TAG}`,
    });
    assert.equal(skippedNotif?.status, "skipped_window");

    const sellerBlockedNotif = await sendCommerceNotification({
      userId: sellerId,
      businessId: businessAId,
      type: "daily_summary",
      title: "Confidentiel",
      body: "Bénéfice",
      dedupeKey: `t16-seller-${RUN_TAG}`,
    });
    assert.equal(sellerBlockedNotif, null);

    const jobResult = await runPendingScheduledJobs({ seedDefaultBatch: true });
    assert.ok(Array.isArray(jobResult));

    const cronSecret = process.env.CRON_SECRET || "dev-cron-secret-32-chars-minimum";
    if (process.env.CRON_SECRET) {
      const badCron = await cronJobsGet(new Request("http://localhost/api/commerce/jobs/run?secret=wrong"));
      assert.equal(badCron.status, 401);
    }
    const cronBearer = await cronJobsGet(
      new Request("http://localhost/api/commerce/jobs/run?type=subscription_sweep", {
        headers: { Authorization: `Bearer ${cronSecret}` },
      }),
    );
    assert.equal(cronBearer.status, 200);
    const cronJson = (await cronBearer.json()) as { provider?: string; summary?: { total: number } };
    assert.equal(cronJson.provider, "cron-job.org");
    assert.ok(typeof cronJson.summary?.total === "number");

    const cronPing = await cronJobsHead(
      new Request(`http://localhost/api/commerce/jobs/run?secret=${encodeURIComponent(cronSecret)}`),
    );
    assert.equal(cronPing.status, 200);
  });

  it("Scenario 17: Platform Admin APIs + Service 1 CV regression test", async () => {
    const unauthRes = await adminOverviewGet(new Request("http://localhost/api/admin/overview"));
    assert.equal(unauthRes.status, 401);

    const adminPassword = process.env.ADMIN_PASSWORD || "admin-dev-2026";
    const loginRes = await adminAuthPost(
      new Request("http://localhost/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: adminPassword }),
      }),
    );
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    const match = setCookie.match(/(cvd_admin_session=[^;]+)/);
    assert.ok(match);
    adminCookieHeader = match[1];

    const authHeaders = { Cookie: adminCookieHeader };
    const [ovRes, usrRes, plRes, prRes, payRes, aiRes, jbRes, auRes] = await Promise.all([
      adminOverviewGet(new Request("http://localhost/api/admin/overview", { headers: authHeaders })),
      adminUsersGet(new Request("http://localhost/api/admin/users?q=Alpha", { headers: authHeaders })),
      adminPlansGet(new Request("http://localhost/api/admin/plans", { headers: authHeaders })),
      adminPromosGet(new Request("http://localhost/api/admin/promotions", { headers: authHeaders })),
      adminPaymentsGet(new Request("http://localhost/api/admin/payments", { headers: authHeaders })),
      adminAiGet(new Request("http://localhost/api/admin/ai", { headers: authHeaders })),
      adminJobsGet(new Request("http://localhost/api/admin/jobs", { headers: authHeaders })),
      adminAuditGet(new Request("http://localhost/api/admin/audit", { headers: authHeaders })),
    ]);

    assert.equal(ovRes.status, 200);
    assert.equal(usrRes.status, 200);
    assert.equal(plRes.status, 200);
    assert.equal(prRes.status, 200);
    assert.equal(payRes.status, 200);
    assert.equal(aiRes.status, 200);
    assert.equal(jbRes.status, 200);
    assert.equal(auRes.status, 200);

    const ovJson = (await ovRes.json()) as { kpis: { totalBusinesses: number; managedSalesCount: number } };
    assert.ok(ovJson.kpis.totalBusinesses >= 2);
    assert.ok(ovJson.kpis.managedSalesCount >= 1);

    const extendRes = await adminUsersPatch(
      new Request("http://localhost/api/admin/users", {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ userId: ownerBId, action: "extend_days", days: 15 }),
      }),
    );
    assert.equal(extendRes.status, 200);

    const aiPatchRes = await adminAiPatch(
      new Request("http://localhost/api/admin/ai", {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ confidenceThreshold: 0.7 }),
      }),
    );
    assert.equal(aiPatchRes.status, 200);

    const jobRunRes = await adminJobsPost(
      new Request("http://localhost/api/admin/jobs", {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_now" }),
      }),
    );
    assert.equal(jobRunRes.status, 200);

    const cvWelcome = await processIncomingMessage(
      PHONE_CV,
      { kind: "text", text: "bonjour" },
      `cv-reg-1-${RUN_TAG}`,
    );
    const listOpts = cvWelcome.flatMap((m) => m.listOptions ?? []);
    assert.ok(listOpts.some((o) => o.id === "menu_cv"));
    assert.ok(listOpts.some((o) => o.id === "menu_commerce"));

    const cvGallery = await processIncomingMessage(
      PHONE_CV,
      { kind: "list_reply", listId: "menu_cv", text: "Créer un CV" },
      `cv-reg-2-${RUN_TAG}`,
    );
    const cvState = await db.wConversationState.findFirst({
      where: { user: { whatsappNumber: PHONE_CV } },
    });
    assert.equal(cvState?.step, "cv_template");
    assert.ok(cvGallery.some((m) => m.kind === "carousel" || m.kind === "list"));
  });

  it("Scenario 18: WhatsApp menu tap regression (truncated 20-char labels, emojis & numbered option 2)", async () => {
    const phoneTrunc = `${PHONE_TAP}1`;
    const phoneNum = `${PHONE_TAP}2`;
    const phoneShort = `${PHONE_TAP}3`;

    try {
      // 1) Sending "menu" then Zernio 20-char truncated plain text "🏪 Gérer mon commerc" (no buttonId)
      const menu1 = await processIncomingMessage(phoneTrunc, { kind: "text", text: "menu" }, `s18-1-${RUN_TAG}`);
      const commerceOpt = menu1.flatMap((m) => m.listOptions ?? []).find((o) => o.id === "menu_commerce");
      assert.ok(commerceOpt);
      // Verify new concise label is strictly <= 20 UTF-16 code units
      assert.ok(commerceOpt.label.length <= 20, `Label too long (${commerceOpt.label.length}): ${commerceOpt.label}`);

      const tapTrunc = await processIncomingMessage(
        phoneTrunc,
        { kind: "text", text: "🏪 Gérer mon commerc" },
        `s18-2-${RUN_TAG}`,
      );
      const stTrunc = await db.wConversationState.findFirst({ where: { user: { whatsappNumber: phoneTrunc } } });
      assert.equal(stTrunc?.step, "com_onb_owner_name");
      assert.match(tapTrunc[0]?.text ?? "", /prénom et nom/i);

      // 2) Sending "menu" then concise label plain text "🏪 Gérer commerce" + emoji buttons in onboarding
      await processIncomingMessage(phoneShort, { kind: "text", text: "menu" }, `s18-3-${RUN_TAG}`);
      await processIncomingMessage(phoneShort, { kind: "text", text: "🏪 Gérer commerce" }, `s18-4-${RUN_TAG}`);
      await processIncomingMessage(phoneShort, { kind: "text", text: "Koffi Mensah" }, `s18-5-${RUN_TAG}`);
      await processIncomingMessage(phoneShort, { kind: "text", text: "Supermarché Koffi" }, `s18-6-${RUN_TAG}`);
      await processIncomingMessage(phoneShort, { kind: "text", text: "⏭️ Passer" }, `s18-7-${RUN_TAG}`);
      await processIncomingMessage(phoneShort, { kind: "text", text: "⏭️ Passer" }, `s18-8-${RUN_TAG}`);
      await processIncomingMessage(phoneShort, { kind: "text", text: "✅ Terminer" }, `s18-9-${RUN_TAG}`);
      const stShortDone = await db.wConversationState.findFirst({ where: { user: { whatsappNumber: phoneShort } } });
      assert.equal(stShortDone?.step, "com_home");

      // Tap Commerce sub-option by plain text emoji label without listId
      const tapSale = await processIncomingMessage(
        phoneShort,
        { kind: "text", text: "💰 Nouvelle vente" },
        `s18-15-${RUN_TAG}`,
      );
      assert.match(tapSale[0]?.text ?? "", /Nouvelle vente/i);

      // 3) Numbered reply "2" from welcome menu enters Commerce
      await processIncomingMessage(phoneNum, { kind: "text", text: "menu" }, `s18-16-${RUN_TAG}`);
      await processIncomingMessage(phoneNum, { kind: "text", text: "2" }, `s18-17-${RUN_TAG}`);
      const stNum = await db.wConversationState.findFirst({ where: { user: { whatsappNumber: phoneNum } } });
      assert.equal(stNum?.step, "com_onb_owner_name");
    } finally {
      await db.wUser.deleteMany({ where: { whatsappNumber: { in: [phoneTrunc, phoneNum, phoneShort] } } }).catch(() => {});
    }
  });

  it("Scenario 19: Mid-flow context switch (debt_payment -> 'je viens de vendre ...'), voice hint & employee WhatsApp invite", async () => {
    const invitedPhone = `23767586${String(RUN_TAG).slice(-4).padStart(4, "0")}`;
    try {
      // 1) Start "Encaisser dette" -> bot asks "Quel client vous a réglé tout ou partie de sa dette ?"
      const askDebt = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "button", buttonId: "com_debt_pay", text: "💵 Encaisser dette" },
        `s19-debt-ask-${RUN_TAG}`,
      );
      assert.match(askDebt[0]?.text ?? "", /Quel client/i);
      // Every Commerce prompt mentions voice concisely
      assert.match(askDebt[0]?.text ?? "", /vocal/i);

      // 2) User abruptly jumps to a brand new sale instead of answering a customer name
      const jumpSale = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "text", text: "je viens de vendre un appareil de mesure du taux sanguin" },
        `s19-jump-sale-${RUN_TAG}`,
      );
      const jumpText = jumpSale.map((m) => m.text ?? "").join("\n");
      assert.match(jumpText, /appareil de mesure du taux sanguin/i);
      assert.match(jumpText, /prix/i);
      assert.doesNotMatch(jumpText, /Combien je viens de vendre/i);
      assert.match(jumpText, /vocal/i);

      // Finish the jumped sale cleanly (7500 -> Espèces -> Confirmer)
      const askMethod = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "text", text: "7500" },
        `s19-sale-price-${RUN_TAG}`,
      );
      assert.match(askMethod[0]?.text ?? "", /payé|règlement|Espèces/i);
      assert.match(askMethod[0]?.text ?? "", /vocal/i);

      const askConfirm = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "button", buttonId: "com_pay_cash", text: "Espèces" },
        `s19-sale-pay-${RUN_TAG}`,
      );
      assert.match(askConfirm[0]?.text ?? "", /Récapitulatif de la vente/i);
      assert.match(askConfirm[0]?.text ?? "", /7[\s\u00a0\u202f]?500/);

      const doneSale = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "button", buttonId: "com_confirm", text: "Confirmer" },
        `s19-sale-conf-${RUN_TAG}`,
      );
      assert.match(doneSale[0]?.text ?? "", /Vente enregistrée/i);

      // 3) Invite seller inline ("fabrice <phone>") and verify invitation notice + ComNotification
      const startInvite = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "button", buttonId: "com_add_employee", text: "➕ Ajouter vendeur" },
        `s19-emp-start-${RUN_TAG}`,
      );
      assert.match(startInvite[0]?.text ?? "", /nom/i);

      const inlineNamePhone = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "text", text: `fabrice ${invitedPhone}` },
        `s19-emp-inline-${RUN_TAG}`,
      );
      assert.match(inlineNamePhone[0]?.text ?? "", /rôle.*fabrice/i);

      const inviteConfirmed = await processIncomingMessage(
        PHONE_OWNER_A,
        { kind: "button", buttonId: "com_role_seller", text: "🛒 Vendeur" },
        `s19-emp-role-${RUN_TAG}`,
      );
      const confMsg = inviteConfirmed[0]?.text ?? "";
      assert.match(confMsg, /fabrice/i);
      // Either direct invite sent OR explicit wa.me activation link notice is given to owner
      assert.ok(/invitation WhatsApp|wa\.me\//i.test(confMsg), `Missing invite notice in: ${confMsg}`);

      const invitedUser = await db.wUser.findUnique({ where: { whatsappNumber: invitedPhone } });
      assert.ok(invitedUser);
      const inviteNotif = await db.comNotification.findFirst({
        where: { userId: invitedUser.id, type: "employee_invitation" },
      });
      assert.ok(inviteNotif, "Expected employee_invitation notification record for invited seller");
    } finally {
      await db.wUser.deleteMany({ where: { whatsappNumber: invitedPhone } }).catch(() => {});
    }
  });

  it("Scenario 20: Ultra-short onboarding & 1-step daily text/voice ops (purchase, stock in, adjust, expense, payments, undo & RBAC)", async () => {
    const phoneFast = `${PHONE_TAP}9`;
    try {
      // 1) Ultra-short onboarding: 1 combined identity+business line + finish
      await processIncomingMessage(phoneFast, { kind: "list_reply", listId: "menu_commerce", text: "Gérer commerce" }, `s20-onb0-${RUN_TAG}`);
      const rFastBiz = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "Marie Claire, Depot Claire, Cosmétiques, Douala" },
        `s20-onb1-${RUN_TAG}`,
      );
      assert.match(rFastBiz[0]?.text ?? "", /Depot Claire/i);
      const rFastDone = await processIncomingMessage(
        phoneFast,
        { kind: "button", buttonId: "com_onb_finish", text: "✅ Terminer" },
        `s20-onb2-${RUN_TAG}`,
      );
      assert.ok(rFastDone.some((m) => (m.text ?? "").includes("espace commercial est prêt")));

      // 2) Voice/text 1-step stock entry ("Entrée stock 20 sacs de riz")
      const rStockIn = await processIncomingMessage(
        phoneFast,
        { kind: "audio", text: "Entrée stock 20 sacs de riz" },
        `s20-stkin-${RUN_TAG}`,
      );
      assert.match(rStockIn[0]?.text ?? "", /Stock ajouté/i);
      const fastState1 = await db.wConversationState.findFirst({ where: { user: { whatsappNumber: phoneFast } } });
      assert.equal(fastState1?.step, "com_home");

      // Undo stock entry in 1 click
      const rUndoMove = await processIncomingMessage(
        phoneFast,
        { kind: "button", buttonId: "com_undo_move", text: "↩️ Annuler" },
        `s20-undo-${RUN_TAG}`,
      );
      assert.match(rUndoMove[0]?.text ?? "", /Mouvement annulé/i);

      // 3) 1-step purchase by voice transcript
      const rPur = await processIncomingMessage(
        phoneFast,
        { kind: "audio", text: "J'ai acheté 10 cartons de savon à 8000" },
        `s20-pur-${RUN_TAG}`,
      );
      assert.match(rPur[0]?.text ?? "", /Achat enregistré/i);

      // 4) 1-step sale by text ("J'ai vendu 2 cartons de savon à 10000 en espèces")
      const rSale = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "J'ai vendu 2 cartons de savon à 10000 en espèces" },
        `s20-sale-${RUN_TAG}`,
      );
      assert.match(rSale[0]?.text ?? "", /Vente enregistrée/i);

      // 5) 1-step inventory adjust & breakage
      const rInv = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "Il reste 12 savon" },
        `s20-inv-${RUN_TAG}`,
      );
      assert.match(rInv[0]?.text ?? "", /Stock mis à jour/i);
      const rBreak = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "J'ai cassé 2 savon" },
        `s20-brk-${RUN_TAG}`,
      );
      assert.match(rBreak[0]?.text ?? "", /Stock mis à jour/i);

      // 6) 1-step expense ("3000 transport") & withdrawal ("Retrait caisse 5000")
      const rExp = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "3000 transport" },
        `s20-exp-${RUN_TAG}`,
      );
      assert.match(rExp[0]?.text ?? "", /Dépense enregistrée/i);
      const rWith = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "Retrait caisse 5000" },
        `s20-with-${RUN_TAG}`,
      );
      assert.match(rWith[0]?.text ?? "", /Retrait enregistré/i);

      // 7) 1-step customer debt, debt payment & supplier purchase+payment
      const rNewDebt = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "Client Paul me doit 3000" },
        `s20-cdebt-${RUN_TAG}`,
      );
      assert.match(rNewDebt[0]?.text ?? "", /Créance enregistrée/i);
      const rDebtPay = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "Paul a payé 1500" },
        `s20-dpay-${RUN_TAG}`,
      );
      assert.match(rDebtPay[0]?.text ?? "", /Paiement reçu/i);

      await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "J'ai acheté 5 savons à 400 chez Fournisseur Alpha à crédit" },
        `s20-purcred-${RUN_TAG}`,
      );
      const rSupPay = await processIncomingMessage(
        phoneFast,
        { kind: "text", text: "Payé 500 au fournisseur Alpha" },
        `s20-spay-${RUN_TAG}`,
      );
      assert.match(rSupPay[0]?.text ?? "", /Fournisseur payé/i);

      // 8) RBAC preserved: seller cannot add stock or purchase
      const rSellerForb = await processIncomingMessage(
        PHONE_SELLER,
        { kind: "text", text: "Entrée stock 10 savons" },
        `s20-rbac-${RUN_TAG}`,
      );
      assert.match(rSellerForb[0]?.text ?? "", /réservé|accès|propriétaire|responsable/i);
    } finally {
      await db.wUser.deleteMany({ where: { whatsappNumber: phoneFast } }).catch(() => {});
    }
  });
});
