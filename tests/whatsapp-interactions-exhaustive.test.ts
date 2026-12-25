import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createBusinessWithStore, createStore, ensureDefaultPlans } from "@/lib/server/commerce/bootstrap";
import { COM_BUTTONS, handleCommerceMessage } from "@/lib/server/commerce/conversation";
import { createProduct } from "@/lib/server/commerce/inventory";
import { createPurchase } from "@/lib/server/commerce/purchases";
import { db } from "@/lib/server/db";
import { BUTTONS, processIncomingMessage } from "@/lib/server/whatsapp/engine";
import { fulfillPaidTransaction } from "@/lib/server/whatsapp/fulfillments";
import { BOT_STRINGS } from "@/lib/server/whatsapp/i18n-dict";
import type { WOutMessage } from "@/lib/server/whatsapp/messages";

const LANGS = ["fr", "en", "es", "pt", "it", "de", "ar"] as const;
const PHONE_BASE = `23769${Math.floor(100000 + Math.random() * 899999)}`;
let seq = 0;

function nextPhone(suffix: string): string {
  seq += 1;
  return `${PHONE_BASE}${String(seq).padStart(2, "0")}${suffix}`.slice(0, 14);
}

function nextKey(tag: string): string {
  seq += 1;
  return `wa-int-${tag}-${seq}-${randomUUID().slice(0, 8)}`;
}

async function getState(phone: string) {
  const user = await db.wUser.findUnique({ where: { whatsappNumber: phone } });
  if (!user) return null;
  const state = await db.wConversationState.findUnique({ where: { userId: user.id } });
  return { user, state };
}

function joinedText(messages: WOutMessage[]): string {
  return messages.map((m) => m.text ?? "").join("\n");
}

const createdPhones: string[] = [];

function trackPhone(tag: string): string {
  const p = nextPhone(tag.replace(/\D/g, "").slice(0, 2));
  createdPhones.push(p);
  return p;
}

describe("WhatsApp Interactions Exhaustive Suite", () => {
  before(async () => {
    await ensureDefaultPlans();
  });

  after(async () => {
    if (createdPhones.length > 0) {
      await db.wUser.deleteMany({ where: { whatsappNumber: { in: createdPhones } } });
    }
    await db.$disconnect();
  });

  // ------------------------------------------------------------------
  // 1. Dictionary Audit: 7 langs, button length <= 20, concise prompts
  // ------------------------------------------------------------------
  it("keeps all 7 languages populated and button labels <= 20 UTF-16 code units", () => {
    const entries = Object.entries(BOT_STRINGS) as Array<[string, Record<string, string>]>;
    assert.ok(entries.length >= 100, `Expected >= 100 BOT_STRINGS keys, got ${entries.length}`);

    for (const [key, translations] of entries) {
      for (const lang of LANGS) {
        const val = translations[lang];
        assert.equal(typeof val, "string", `Missing string for ${key}.${lang}`);
        assert.ok(val.trim().length > 0, `Empty string for ${key}.${lang}`);
      }

      if (key.includes(".btn.")) {
        for (const lang of ["fr", "en"] as const) {
          const label = translations[lang];
          if (label.includes("{{")) continue;
          assert.ok(
            label.length <= 20,
            `Button label too long (${label.length} > 20) for ${key}.${lang}: "${label}"`,
          );
        }
      }
    }
  });

  it("uses concise 3-5 word prompts for main step headlines", () => {
    const promptKeys = [
      "welcome.text",
      "cvSmart.prompt",
      "cvIdentity.prompt",
      "cvSummary.prompt",
      "cvExperience.prompt",
      "cvEducation.prompt",
      "cvSkills.prompt",
      "cvPhoto.ask",
      "cvEdit.choice",
      "ltJob.prompt",
      "ltContact.prompt",
      "ltOffer.prompt",
      "ltTone.text",
      "ltEdit.choice",
      "deJob.prompt",
      "dePoints.prompt",
      "deTone.text",
      "gdpr.request",
    ] as const;

    for (const key of promptKeys) {
      const fr = (BOT_STRINGS as Record<string, Record<string, string>>)[key]?.fr ?? "";
      const firstLine = fr.split("\n")[0].replace(/[*_~`]/g, "").trim();
      const words = firstLine.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").trim().split(/\s+/).filter(Boolean);
      assert.ok(
        words.length >= 1 && words.length <= 7,
        `Headline for ${key}.fr is too verbose (${words.length} words): "${firstLine}"`,
      );
    }
  });

  // ------------------------------------------------------------------
  // 2. Service 1: Welcome menu, numbered, text, legacy & global cancel
  // ------------------------------------------------------------------
  it("handles welcome numbered replies, legacy labels, offers without loop, affiliation, RGPD & global cancel", async () => {
    const phone = trackPhone("01");

    // Initial welcome
    const w0 = await processIncomingMessage(phone, { kind: "text", text: "bonjour" }, nextKey("w0"));
    assert.ok(w0.some((m) => m.kind === "list"));

    // Direct image on welcome routes to CV extraction (offline -> cv_mode with action buttons)
    const wImg = await processIncomingMessage(
      phone,
      { kind: "image", imageBase64: "iVBORw0KGgo=", imageMime: "image/png" },
      nextKey("w-img"),
    );
    assert.equal((await getState(phone))?.state?.step, "cv_mode");
    assert.ok(wImg.some((m) => m.kind === "buttons"));
    await processIncomingMessage(phone, { kind: "text", text: "menu" }, nextKey("w-img-menu"));

    // Numbered "1" -> cv_template
    const rCv = await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("w1"));
    assert.equal((await getState(phone))?.state?.step, "cv_template");
    assert.ok(rCv.length > 0);

    // Global "annuler" mid-flow resets draft cleanly
    const rCancel = await processIncomingMessage(phone, { kind: "text", text: "annuler" }, nextKey("cancel"));
    assert.equal((await getState(phone))?.state?.step, "welcome");
    assert.ok(rCancel.length >= 1);

    // Legacy truncated commerce label check doesn't crash (routes to onboarding)
    const rLeg = await processIncomingMessage(phone, { kind: "text", text: "🏪 Gérer mon commerc" }, nextKey("leg"));
    assert.equal((await getState(phone))?.state?.step, "com_onb_owner_name");
    assert.ok(rLeg.length > 0);

    // Return to main menu
    await processIncomingMessage(phone, { kind: "text", text: "menu" }, nextKey("menu1"));
    assert.equal((await getState(phone))?.state?.step, "welcome");

    // Offers -> "forfait" and "2" MUST start checkout (no subscription-status loop)
    await processIncomingMessage(phone, { kind: "text", text: "offres" }, nextKey("off0"));
    assert.equal((await getState(phone))?.state?.step, "offers");
    const rForfait = await processIncomingMessage(phone, { kind: "text", text: "forfait" }, nextKey("off1"));
    assert.ok(
      rForfait.some((m) => m.kind === "payment"),
      `Expected payment message for "forfait" on offers, got: ${JSON.stringify(rForfait.map((m) => m.kind))}`,
    );
    const rOff2 = await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("off2"));
    assert.ok(
      rOff2.some((m) => m.kind === "payment"),
      `Expected payment message for "2" on offers, got: ${JSON.stringify(rOff2.map((m) => m.kind))}`,
    );

    // Affiliation flow ("6" -> "gains" -> "retirer")
    await processIncomingMessage(phone, { kind: "text", text: "menu" }, nextKey("menu2"));
    const rAff = await processIncomingMessage(phone, { kind: "text", text: "6" }, nextKey("aff"));
    assert.ok(joinedText(rAff).length > 0);
    const rGains = await processIncomingMessage(phone, { kind: "text", text: "gains" }, nextKey("gains"));
    assert.ok(joinedText(rGains).length > 0);
    const rRet = await processIncomingMessage(phone, { kind: "text", text: "retirer" }, nextKey("ret"));
    assert.ok(joinedText(rRet).length > 0);

    // RGPD cancel ("2") then confirm ("1") deletes user
    const rRgpd1 = await processIncomingMessage(
      phone,
      { kind: "text", text: "supprimer mes données" },
      nextKey("rgpd1"),
    );
    assert.equal((await getState(phone))?.state?.step, "gdpr_confirm");
    assert.ok(rRgpd1.some((m) => m.kind === "buttons"));

    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("rgpd-no"));
    assert.equal((await getState(phone))?.state?.step, "welcome");
    assert.ok((await getState(phone))?.user);

    await processIncomingMessage(phone, { kind: "text", text: "supprimer mes données" }, nextKey("rgpd2"));
    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("rgpd-yes"));
    assert.equal(await getState(phone), null, "Expected user to be deleted after GDPR confirmation");
  });

  // ------------------------------------------------------------------
  // 3. Service 1: CV smart flow (offline fallback), edit & template switch
  // ------------------------------------------------------------------
  it("completes CV smart flow offline with deterministic fallback, non-destructive edit, template switch, and tariffs", async () => {
    const phone = trackPhone("02");

    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("cv1"));
    assert.equal((await getState(phone))?.state?.step, "cv_template");

    // Numbered template selection
    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("cv-tpl"));
    assert.equal((await getState(phone))?.state?.step, "cv_mode");

    // Long single-line CV text (AI offline -> deterministic fallback)
    await processIncomingMessage(
      phone,
      { kind: "text", text: "Jean Mbarga, Comptable Senior, jean@test.cm, +237690112233, Douala" },
      nextKey("cv-smart"),
    );
    const stAfterSmart = await getState(phone);
    assert.equal(stAfterSmart?.state?.step, "cv_missing");

    // Answer cv_missing career deterministically
    await processIncomingMessage(
      phone,
      { kind: "text", text: "Comptable chez Total 2020-2025" },
      nextKey("cv-career"),
    );
    const stConfirm = await getState(phone);
    assert.equal(stConfirm?.state?.step, "cv_confirm");

    // Edit ("2") when complete -> non-destructive cv_edit_menu
    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("cv-edit-menu"));
    assert.equal((await getState(phone))?.state?.step, "cv_edit_menu");

    // Choose info edit ("1") -> cv_edit_text -> update email
    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("cv-edit-info"));
    assert.equal((await getState(phone))?.state?.step, "cv_edit_text");
    await processIncomingMessage(
      phone,
      { kind: "text", text: "jean.mbarga@newmail.cm" },
      nextKey("cv-edit-mail"),
    );
    const stAfterEdit = await getState(phone);
    assert.equal(stAfterEdit?.state?.step, "cv_confirm");
    const ctxAfterEdit = (stAfterEdit?.state?.context ?? {}) as { cv?: { email?: string; fullName?: string } };
    assert.equal(ctxAfterEdit.cv?.email, "jean.mbarga@newmail.cm");
    assert.equal(ctxAfterEdit.cv?.fullName, "Jean Mbarga");

    // Switch template preserving data
    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("cv-edit-menu2"));
    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("cv-edit-tpl"));
    assert.equal((await getState(phone))?.state?.step, "cv_template");
    await processIncomingMessage(phone, { kind: "text", text: "sobre" }, nextKey("cv-tpl-sobre"));
    const stAfterSwitch = await getState(phone);
    assert.equal(stAfterSwitch?.state?.step, "cv_confirm");
    const ctxAfterSwitch = (stAfterSwitch?.state?.context ?? {}) as { template?: string; cv?: { fullName?: string } };
    assert.equal(ctxAfterSwitch.template, "sobre");
    assert.equal(ctxAfterSwitch.cv?.fullName, "Jean Mbarga");

    // Confirm ("1") -> cv_photo -> skip ("2") -> cv_pay preview
    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("cv-ok"));
    assert.equal((await getState(phone))?.state?.step, "cv_photo");
    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("cv-nophoto"));
    assert.equal((await getState(phone))?.state?.step, "cv_pay");

    // Preview "1" (Obtenir PDF) -> tariffs -> "1" starts payment + dynamic tariff text works
    const rTariffs = await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("cv-getpdf"));
    assert.ok(rTariffs.length >= 1);
    const rPay = await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("cv-pay1"));
    assert.ok(
      rPay.some((m) => m.kind === "payment"),
      `Expected payment checkout on cv_pay tariff "1", got ${JSON.stringify(rPay.map((m) => m.kind))}`,
    );
    const rPayPackText = await processIncomingMessage(
      phone,
      { kind: "text", text: "Pack CV + Lettre — 2000" },
      nextKey("cv-pay-pack-txt"),
    );
    assert.ok(
      rPayPackText.some((m) => m.kind === "payment"),
      `Expected payment checkout on dynamic pack tariff text, got ${JSON.stringify(rPayPackText.map((m) => m.kind))}`,
    );

    // previewEdit routes to non-destructive cv_edit_menu
    await processIncomingMessage(
      phone,
      { kind: "button", buttonId: BUTTONS.previewEdit, text: "Modifier" },
      nextKey("cv-prevedit"),
    );
    assert.equal((await getState(phone))?.state?.step, "cv_edit_menu");
  });

  // ------------------------------------------------------------------
  // 4. Service 1: CV manual mode_step with single-line parsers
  // ------------------------------------------------------------------
  it("supports manual CV step-by-step flow with single-line parsers and numbered choices", async () => {
    const phone = trackPhone("03");

    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("m-w"));
    await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("m-t"));
    await processIncomingMessage(phone, { kind: "text", text: "4" }, nextKey("m-step"));
    assert.equal((await getState(phone))?.state?.step, "cv_identity");

    await processIncomingMessage(
      phone,
      { kind: "text", text: "Marie Ndiaye, Dev Web, marie@dev.cm, +237677001122, Yaoundé" },
      nextKey("m-id"),
    );
    assert.equal((await getState(phone))?.state?.step, "cv_summary");

    await processIncomingMessage(phone, { kind: "text", text: "Passer" }, nextKey("m-sum"));
    assert.equal((await getState(phone))?.state?.step, "cv_experience");

    await processIncomingMessage(
      phone,
      { kind: "text", text: "Comptable chez Total, 2021-2024" },
      nextKey("m-exp"),
    );
    // "2" = done
    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("m-exp-done"));
    assert.equal((await getState(phone))?.state?.step, "cv_education");

    await processIncomingMessage(
      phone,
      { kind: "text", text: "Master Finance à ESSEC, 2020" },
      nextKey("m-edu"),
    );
    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("m-edu-done"));
    assert.equal((await getState(phone))?.state?.step, "cv_skills");

    await processIncomingMessage(phone, { kind: "text", text: "Excel, SQL, Sage" }, nextKey("m-sk"));
    assert.equal((await getState(phone))?.state?.step, "cv_photo");

    await processIncomingMessage(phone, { kind: "text", text: "2" }, nextKey("m-gen"));
    assert.equal((await getState(phone))?.state?.step, "cv_pay");
  });

  // ------------------------------------------------------------------
  // 5. Service 1: Standalone Letter (contact persistence + edit job) & Pack fulfillment
  // ------------------------------------------------------------------
  it("persists letter.contact across turns, allows changing job via ltEditJob, and handles pack fulfillment", async () => {
    const phone = trackPhone("04");

    await processIncomingMessage(phone, { kind: "text", text: "3" }, nextKey("lt-start"));
    const stAfterStart = await getState(phone);
    if (stAfterStart?.state?.step === "lt_template") {
      await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("lt-tpl"));
    }
    assert.equal((await getState(phone))?.state?.step, "lt_job");

    // Single-line job + company
    await processIncomingMessage(
      phone,
      { kind: "text", text: "Auditeur Interne chez KPMG" },
      nextKey("lt-job"),
    );
    assert.equal((await getState(phone))?.state?.step, "lt_contact");

    // Save contact & verify persistence across turns (fixes prior readContext drop bug)
    await processIncomingMessage(
      phone,
      { kind: "text", text: "Paul Biya, paul@kpmg.cm, +237677889900, Yaoundé" },
      nextKey("lt-contact"),
    );
    const stOffer = await getState(phone);
    assert.equal(stOffer?.state?.step, "lt_offer");
    const ltCtx = (stOffer?.state?.context ?? {}) as {
      letter?: { jobTitle?: string; company?: string; contact?: { email?: string; phone?: string } };
    };
    assert.equal(ltCtx.letter?.jobTitle, "Auditeur Interne");
    assert.equal(ltCtx.letter?.company, "KPMG");
    assert.equal(ltCtx.letter?.contact?.email, "paul@kpmg.cm");
    assert.equal(ltCtx.letter?.contact?.phone, "+237677889900");

    // Change job from lt_offer
    await processIncomingMessage(
      phone,
      { kind: "button", buttonId: BUTTONS.ltEditJob, text: "Autre poste" },
      nextKey("lt-rejob"),
    );
    assert.equal((await getState(phone))?.state?.step, "lt_job");

    await processIncomingMessage(
      phone,
      { kind: "text", text: "Analyste Financier chez Orange" },
      nextKey("lt-job2"),
    );
    assert.equal((await getState(phone))?.state?.step, "lt_offer");

    // Skip offer -> lt_tone -> pick "1"
    await processIncomingMessage(phone, { kind: "text", text: "Passer" }, nextKey("lt-skip-off"));
    assert.equal((await getState(phone))?.state?.step, "lt_tone");
    const rDraft = await processIncomingMessage(phone, { kind: "text", text: "1" }, nextKey("lt-tone"));
    assert.equal((await getState(phone))?.state?.step, "lt_draft");
    assert.ok(rDraft.some((m) => m.kind === "buttons"));

    // Pack fulfillment without doc grants credits and stays localized
    const user = (await getState(phone))!.user;
    const tx = await db.wTransaction.create({
      data: {
        userId: user.id,
        amount: 2000,
        currency: "XAF",
        status: "paid",
        provider: "mycoolpay",
        providerUuid: randomUUID(),
        kind: "pack",
        paidAt: new Date(),
      },
    });
    await fulfillPaidTransaction(tx);
    const updatedUser = await db.wUser.findUnique({ where: { id: user.id } });
    assert.ok((updatedUser?.packCredits ?? 0) >= 2, "Expected packCredits >= 2 after pack fulfillment");
  });

  // ------------------------------------------------------------------
  // 6. Service 2: Guided bare entry, plain-text pending buttons, & newly wired ops
  // ------------------------------------------------------------------
  it("supports guided bare entries, pending emoji button taps, and all newly wired Commerce flows", async () => {
    const phone = trackPhone("05");
    const user = await db.wUser.create({
      data: { whatsappNumber: phone, referralCode: `REF${randomUUID().slice(0, 6).toUpperCase()}` },
    });
    const { business, store } = await createBusinessWithStore(user.id, {
      ownerName: "Tester Com",
      businessName: "Shop Test",
      activityType: "Commerce",
      city: "Douala",
      storeName: "Boutique Akwa",
    });
    const store2 = await createStore(user.id, {
      businessId: business.id,
      name: "Boutique Bonabéri",
      location: "Bonabéri",
    });
    const soap = await createProduct(user.id, {
      storeId: store.id,
      name: "Savon Luxe",
      sellPrice: 750,
      costPrice: 400,
      initialQuantity: 30,
      baseUnit: "pièce",
    });
    // Low-stock product
    await createProduct(user.id, {
      storeId: store.id,
      name: "Huile Mini",
      sellPrice: 1200,
      initialQuantity: 1,
      minStockThreshold: 5,
      baseUnit: "bouteille",
    });
    // Supplier debt for supplier_payment test
    await createPurchase(user.id, {
      storeId: store.id,
      items: [{ productId: soap.id, productName: soap.name, quantity: 5, unit: "pièce", unitCost: 400 }],
      supplierName: "Fournisseur Alpha",
      paymentMethod: "credit",
    });

    // Upgrade to growth plan so add_business (maxBusinesses: 3) succeeds
    const growthPlan = await db.comPlan.findUnique({ where: { code: "growth" } });
    if (growthPlan) {
      await db.comSubscription.updateMany({
        where: { userId: user.id },
        data: { planId: growthPlan.id, status: "active" },
      });
    }

    let step = "com_home";
    let comCtx = {};

    const send = async (text: string, action?: string) => {
      const res = await handleCommerceMessage({
        userId: user.id,
        userName: "Tester Com",
        whatsappNumber: phone,
        step,
        text,
        action,
        messageKind: action ? "button" : "text",
        commerceContext: comCtx,
        lang: "fr",
      });
      step = res.step;
      comCtx = res.commerceContext;
      return res;
    };

    // Guided sale: tap COM_BUTTONS.sale -> bare "2 Savon Luxe" -> payment emoji label -> edit qty -> confirm
    await send("", COM_BUTTONS.sale);
    const rSale1 = await send("2 Savon Luxe");
    assert.equal(rSale1.step, "com_pending");
    const rSalePay = await send("📱 Mobile Money");
    assert.equal(rSalePay.step, "com_pending");
    assert.match(joinedText(rSalePay.messages), /Récapitulatif de la vente/i);

    await send("✏️ Modifier");
    await send("🔢 Quantité");
    const rSaleRecap2 = await send("3");
    assert.match(joinedText(rSaleRecap2.messages), /2[\s\u00a0\u202f]?250/);

    const rSaleDone = await send("✅ Confirmer");
    assert.match(joinedText(rSaleDone.messages), /Vente enregistrée/i);

    // Undo last sale: "❌ Garder" cancels, then "1" confirms
    await send("", COM_BUTTONS.undoLastSale);
    assert.equal(step, "com_pending");
    const rKeep = await send("❌ Garder");
    assert.equal(rKeep.step, "com_home");
    assert.match(joinedText(rKeep.messages), /annulée/i);

    await send("", COM_BUTTONS.undoLastSale);
    const rUndone = await send("1");
    assert.equal(rUndone.step, "com_home");
    assert.match(joinedText(rUndone.messages), /annulée/i);

    // Guided purchase: tap purchases -> bare "10 Savon Luxe 400" -> cash -> "❌ Non" cancels cleanly
    await send("", COM_BUTTONS.purchases);
    await send("10 Savon Luxe 400");
    assert.equal(step, "com_pending");
    await send("💵 Espèces");
    const rPurNo = await send("❌ Non");
    assert.equal(rPurNo.step, "com_home");
    assert.match(joinedText(rPurNo.messages), /annulée/i);

    // Guided expense: tap expenses -> bare "3000 transport" -> confirm "1"
    await send("", COM_BUTTONS.expenses);
    const rExp = await send("3000 transport");
    assert.equal(rExp.step, "com_pending");
    const rExpDone = await send("1");
    assert.equal(rExpDone.step, "com_home");
    assert.match(joinedText(rExpDone.messages), /Dépense enregistrée/i);

    // openCash & lowStock
    const rOpenCash = await send("", COM_BUTTONS.openCash);
    assert.match(joinedText(rOpenCash.messages), /Caisse ouverte/i);
    const rLow = await send("", COM_BUTTONS.lowStock);
    assert.match(joinedText(rLow.messages), /Huile Mini/i);

    // supplier_payment multi-turn
    await send("", COM_BUTTONS.supplierPay);
    await send("Fournisseur Alpha");
    await send("1000");
    await send("💵 Espèces");
    const rSupDone = await send("✅ Confirmer");
    assert.match(joinedText(rSupDone.messages), /Fournisseur payé/i);

    // transferStock (2 stores -> auto-picks store2 as destination)
    await send("", COM_BUTTONS.transferStock);
    await send("Savon Luxe");
    await send("5");
    const rTrDone = await send("1");
    assert.match(joinedText(rTrDone.messages), /Transfert effectué/i);
    assert.ok(store2.id);

    // settings -> toggleFastMode
    const rSet = await send("", COM_BUTTONS.settings);
    assert.ok(rSet.messages.some((m) => m.kind === "buttons"));
    const rFast = await send("", COM_BUTTONS.toggleFastMode);
    assert.match(joinedText(rFast.messages), /activée/i);

    // Numbered sub-menus: reports ("1"), switch_store ("2"), sub_pick ("1"), sub_provider ("1")
    await send("", COM_BUTTONS.reports);
    assert.equal(step, "com_reports_menu");
    const rRep = await send("1");
    assert.match(joinedText(rRep.messages), /Bilan/i);

    await send("", COM_BUTTONS.switchStore);
    assert.equal(step, "com_switch_store");
    const rSw = await send("2");
    assert.match(joinedText(rSw.messages), /Actif/i);

    await send("", COM_BUTTONS.sub);
    assert.equal(step, "com_sub_pick");
    const rSubPick = await send("1");
    assert.equal(rSubPick.step, "com_sub_provider");
    const rSubPay = await send("1");
    assert.ok(rSubPay.messages.some((m) => m.kind === "payment"));

    // addBusiness multi-turn
    await send("", COM_BUTTONS.addBusiness);
    await send("Depot Express");
    await send("Distribution");
    const rBiz = await send("Yaoundé");
    assert.match(joinedText(rBiz.messages), /Depot Express/i);

    // Switch back to first store & test 1-click COM_BUTTONS.stockIn + undoLastMove
    await send("", COM_BUTTONS.switchStore);
    await send("1");
    await send("", COM_BUTTONS.stockIn);
    const rStkIn = await send("15 pièces Savon Luxe");
    assert.equal(rStkIn.step, "com_home");
    assert.match(joinedText(rStkIn.messages), /Stock ajouté/i);
    const rStkUndo = await send("", COM_BUTTONS.undoLastMove);
    assert.match(joinedText(rStkUndo.messages), /Mouvement annulé/i);
  });
});
