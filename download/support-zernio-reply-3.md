# Réponse au support Zernio n°3 (EN) — après leur diagnostic root cause (formats Cameroun 8 vs 9 chiffres)

> **Comment l'utiliser** : copiez le message ci-dessous dans le fil de support.
> Il est court : notre côté est prêt, il ne reste que leur confirmation « fix live ».
> Aucun crochet à compléter.

---

Hi,

Thanks for the correction and for digging all the way to the root cause — the legacy 8-digit vs modern 9-digit Cameroon formats explains everything we observed, including the identical failure on my second number.

Good news on the production note: I've already implemented the dual-format matching on my side. All phone keying (user records, conversations, journals, outbound sends) now canonicalizes "237" + 8 digits to the modern 9-digit form, so both sender formats resolve to the same user — it's deployed to production as of today. One detail for my own maintenance: after your fix ships, will the sender phone in the webhook payloads remain in the legacy 8-digit format (i.e., is my canonicalization still needed long-term), or will you normalize it on your side? Either way works for me — my normalization is idempotent.

I'll test exactly as you described as soon as you confirm the fix is live: one message from the second phone before Sept 29 20:38 UTC if possible (otherwise I'll add the phone again for a fresh template).

Thanks again for the fast, thorough support on this — from "zero inbound" to root cause in two exchanges is genuinely impressive.

Best regards,
[Votre nom]

---

## 📋 Vos actions au moment où le support confirme « fix live »

1. **Avant le 29 sept. 20:38 UTC (= 21:38 heure Douala)** : envoyez n'importe
   quel message depuis le **2ᵉ téléphone** (+237 675 86 44 48) au numéro
   sandbox. Pas besoin du mot « start » précisément — **n'importe quelle
   réponse active la session** (preuve de propriété).
2. **Si la session a expiré entre-temps** : re-ajoutez le numéro dans le
   panneau « Votre numéro » de CVDirect (bouton Activer) → un nouveau
   template arrive → répondez-lui depuis le téléphone.
3. Puis envoyez **« Bonjour »** → le bot doit répondre (accueil CVDirect).
4. Si le bot semble reprendre une ancienne conversation en cours : envoyez
   **« menu »** pour revenir à l'accueil.
5. Surveillez la carte **« Diagnostic de la chaîne »** dans le panneau
   sandbox : L1 passera au vert et les maillons 3/4/5 s'animeront avec
   l'origine « Vercel ».
