# Réponse au support Zernio (EN) — après leur diagnostic + votre test n°2

> **Comment l'utiliser** : copiez le message ci-dessous dans le fil de support
> existant. **AVANT d'envoyer, complétez le crochet [•]** sur les coches de
> distribution (voir explication en bas de fichier) — c'est l'information la
> plus décisive. Joignez si possible une capture du fil WhatsApp montrant
> votre message « start » avec ses coches.

---

**Subject: RE: WhatsApp sandbox — session stuck at "pending" despite replies**

Hi,

Thanks for digging into this so quickly — the breakdown was really helpful.

I ran the different-number test you suggested, and the result adds an important data point:

**The second number fails exactly the same way — and both numbers are from Cameroon (+237).**

Test details (second number: **+237 6 75 86 44 48** — different SIM, different handset, different WhatsApp account):
- Fresh sandbox session created from my dashboard at 20:38 UTC today (Sept 28); the `sandbox_start` template arrived on that phone immediately — consistent with your Meta wamid ACKs;
- Replied "start" within minutes, from the mobile WhatsApp app on the primary handset — not WhatsApp Web, not a linked device;
- As of 20:46 UTC: session still "pending" (`activatedAt: null`, expires Sept 29 20:38 UTC), zero bot response;
- On my side, `GET /inbox/conversations` still returns 0 conversations, and `GET /webhooks/logs` still shows 0 `message.received` events (only `webhook.test` deliveries).

So this is not specific to one handset or one WhatsApp account: two different +237 numbers, two different SIMs, two different accounts — identical failure. Combined with your list of healthy activations this week (Mexico, Brazil, UAE, Argentina, Colombia, India — no African numbers in that list), this really looks like **Meta is not routing inbound messages from Cameroonian (+237) senders to the shared sandbox WABA at all**.

To answer your specific checkpoints:
- Reply sent within 24h of the template: **yes, within minutes** (both tests);
- From the primary handset, not a linked device: **yes, both times** — mobile app only, WhatsApp Web never used;
- Delivery indicator on my "start" reply: **[FILL IN: "a single grey check (sent, never delivered)" / "double grey check (delivered)"]** — same result on both phones.

I think that last detail matters: if my replies show as *delivered* (double check) while you see zero inbound lines, that would point at something between Meta's delivery layer and your sandbox intake rather than Meta itself. If they show a single check, Meta simply never delivered them.

Three questions to close the loop:
1. Could you grep your logs for **any inbound line from any +237 wa_id** over the past 7 days — even unmatched ones? (Both my numbers: `237693845941` and `237675864448`.) If there are zero inbound lines from the whole country, a regional delivery issue is confirmed.
2. Have other users from Cameroon or Central/West Africa reported the same thing recently?
3. Workaround: I'm considering **reserving a dedicated (paid) virtual number** instead of the shared sandbox. Can you confirm that with a connected number, **any inbound message fires `message.received` directly** — i.e., there is no reply-gated session activation step — so this issue would be bypassed entirely? If yes, I'd like to proceed down that path.

Happy to run any further test you need — for example, if a session is created for a non-Cameroonian number (a colleague abroad), I can coordinate that test to isolate the country variable.

Thanks again for the responsiveness — this is exactly the kind of support that makes a product worth building on.

Best regards,
[Votre nom]

---

## 📌 Explication — les coches de distribution (à vérifier AVANT d'envoyer)

Ouvrez sur le téléphone le fil avec **+1 202 908 7457** et regardez votre
message « start » :

| Ce que vous voyez | Ce que ça veut dire | Conséquence |
|---|---|---|
| **1 coche grise** ✓ | Envoyé mais **jamais distribué par Meta** | Confirme le bug Meta (régional Cameroun) — rien à faire côté Zernio |
| **2 coches grises** ✓✓ | **Distribué** (reçu par les serveurs du destinataire) | **Contredit** le « zéro inbound » de Zernio → le problème serait entre Meta et leur intake |
| **2 coches bleues** ✓✓ | Distribué et lu | Zernio (ou un humain) l'a lu → problème côté Zernio |

Remplacez le crochet **[FILL IN …]** dans le message par ce que vous voyez
(vérifiez sur les DEUX téléphones si possible — le résultat doit être le même).
Joindre une capture d'écran des coches est un gros plus pour leur investigation.
