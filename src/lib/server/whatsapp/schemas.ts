// ============================================================
// CVDirect WhatsApp — Schémas Zod des requêtes entrantes
// Validation systématique avant toute écriture (règle projet).
// Les images/documents arrivent en base64 : plafonds larges mais
// bornés (8 Mo de JSON), très au-dessus du 200 Ko du site web.
// ============================================================

import { z } from "zod";

export const wInMessageSchema = z.object({
  kind: z.enum(["text", "button", "list_reply", "image", "document"]),
  text: z.string().max(4000).optional(),
  buttonId: z.string().max(120).optional(),
  listId: z.string().max(120).optional(),
  imageBase64: z.string().max(6_500_000).optional(),
  // Whitelist stricte (audit 12-a n°9) : défense en profondeur, seuls
  // les mimes d'images réellement traités par le VLM sont acceptés.
  imageMime: z.enum(["image/png", "image/jpeg", "image/jpg", "image/webp"]).optional(),
  documentBase64: z.string().max(6_500_000).optional(),
  documentFilename: z.string().max(200).optional(),
});

export type WInMessagePayload = z.infer<typeof wInMessageSchema>;

/** POST /api/whatsapp/simulate — même moteur que le webhook Zernio. */
export const wSimulateRequestSchema = z.object({
  phone: z.string().min(8).max(20),
  message: wInMessageSchema,
  messageKey: z.string().min(1).max(200).optional(),
});

/** POST /api/whatsapp/webhook — entrée Zernio normalisée. */
export const wWebhookRequestSchema = z.object({
  phone: z.string().min(8).max(20),
  message: wInMessageSchema,
  messageKey: z.string().min(1).max(200).optional(),
});

/** POST /api/whatsapp/mycoolpay/webhook — confirmation paiement. */
export const wPaymentWebhookSchema = z.object({
  // Regex stricte (audit 12-a n°6) : UUID alphanumérique/tirets uniquement —
  // interdit les sauts de ligne et caractères de contrôle (injection de log).
  transaction_uuid: z
    .string()
    .regex(/^[A-Za-z0-9-]{8,64}$/, "UUID de transaction invalide (alphanumérique et tirets uniquement)."),
  status: z.enum(["paid", "failed", "refunded"]),
  signature: z.string().max(200).optional(),
});

/** GET /api/whatsapp/mycoolpay/checkout?tx=… */
export const wCheckoutQuerySchema = z.object({
  tx: z.string().min(8).max(64),
});
