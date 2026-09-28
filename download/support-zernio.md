# Message à envoyer au support Zernio

> **Comment l'utiliser** : copiez la version qui vous convient ci-dessous
> (l'anglais est recommandée pour un support technique international)
> et envoyez-la via le canal de support de votre dashboard Zernio
> (chat ou email). Joignez la capture d'écran `zernio2.png` si possible.
> **Avant d'envoyer** : vérifiez que le numéro (+237 69 38 45 94 1) est bien
> celui affiché dans le panneau « Votre numéro » de CVDirect, et signez
> avec votre nom.

---

## Version FR

**Objet : Sandbox WhatsApp — session d'activation bloquée « pending » malgré nos réponses (sandbox +1 202 908 7457)**

Bonjour,

Je développe un bot WhatsApp Business via votre API (compte `6a180a034c7f364ffded3c9c`, sandbox +1 202 908 7457). Depuis le 26 septembre 2026, il m'est **impossible d'activer ma session sandbox** : elle reste perpétuellement « pending » (`activatedAt: null`), quel que soit le nombre de réponses envoyées.

**Ce qui fonctionne :**
- Je reçois bien le message template du sandbox sur mon téléphone (+237 69 38 45 94 1) à chaque création de session ;
- Mon webhook fonctionne : les livraisons `webhook.test` arrivent toutes en HTTP 200 (5 livraisons, dernière le 28 sept. à 16:43 UTC) ;
- Mon intégration est validée de bout en bout (signature HMAC, moteur de conversation, envois sortants).

**Ce qui ne fonctionne pas :**
- J'ai répondu « start » puis envoyé plusieurs messages **depuis l'application mobile WhatsApp** (pas WhatsApp Web) — aucun n'a jamais activé la session ;
- `GET /inbox/conversations` → 0 conversation : aucun de mes messages n'a jamais atteint Zernio ;
- `GET /webhooks/logs` → 0 événement `message.received` depuis le début (uniquement des `webhook.test`) ;
- La session actuelle (créée le 28 sept., expire le 29 sept. 16:37 UTC) est toujours « pending », `activatedAt: null`.

**Mes demandes :**
1. Pouvez-vous vérifier le pipeline de réception du numéro sandbox +1 202 908 7457 (acheminement Meta → Zernio des messages provenant du +237 69 38 45 94 1) ?
2. Mon numéro est-il filtré ou bloqué quelque part côté Zernio ?
3. Si le problème ne peut pas être corrigé rapidement, pouvez-vous activer manuellement la session sandbox pour +237 69 38 45 94 1 ?

Je peux fournir des captures d'écran et les réponses brutes de vos API si nécessaire.

Cordialement,
[Votre nom]

---

## Version EN (recommandée)

**Subject: WhatsApp sandbox — session stuck at "pending" despite replies (sandbox +1 202 908 7457)**

Hello,

I'm building a WhatsApp Business bot on top of your API (account `6a180a034c7f364ffded3c9c`, sandbox number +1 202 908 7457). Since September 26, 2026, I have been unable to activate my sandbox session: it stays "pending" forever (`activatedAt: null`), no matter how many times I reply to the template message.

**What works:**
- I do receive the sandbox template message on my phone (+237 69 38 45 94 1) every time a session is created;
- My webhook works: all `webhook.test` deliveries arrive with HTTP 200 (5 deliveries, latest Sept 28 at 16:43 UTC);
- My integration is verified end-to-end (HMAC signature validation, conversation engine, outbound sends).

**What does not work:**
- I replied "start" and then sent several other messages **from the mobile WhatsApp app** (not WhatsApp Web) — none of them ever activated the session;
- `GET /inbox/conversations` → 0 conversations: none of my messages ever reached Zernio;
- `GET /webhooks/logs` → 0 `message.received` events ever recorded (only `webhook.test`);
- The current session (created Sept 28, expires Sept 29 16:37 UTC) is still "pending" with `activatedAt: null`.

**My requests:**
1. Could you check the inbound pipeline of sandbox number +1 202 908 7457 (Meta → Zernio routing of messages sent from +237 69 38 45 94 1)?
2. Is my number filtered or blocked anywhere on your side?
3. If this cannot be fixed quickly, could you manually activate the sandbox session for +237 69 38 45 94 1?

I can provide screenshots and raw API responses if needed.

Best regards,
[Your name]
