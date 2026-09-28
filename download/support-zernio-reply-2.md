# Réponse au support Zernio n°2 (EN) — après leur grep + confirmation gate + caveat WABA

> **Comment l'utiliser** : copiez le message ci-dessous dans le fil de support
> existant. Aucun crochet à compléter cette fois — envoyez tel quel.
> Ce message pose les DEUX questions qui accélèrent votre décision d'achat :
> (1) le proxy « client existant +237 sur numéro dédié », (2) le flux/coût/
> annulation du numéro dédié le moins cher comme test Go/No-Go.

---

Hi,

Thanks for running the grep — and for the honest caveat on the dedicated number, which is exactly the right way to frame it. The platform-wide zero (no inbound from any +237 sender in 7 days, not even unmatched) is actually the most useful data point yet.

One practical note on the colleague-abroad test: I don't have anyone abroad who can run it right now. And honestly, given that 11+ sessions from other countries activated fine on the same sandbox account while zero +237 lines exist platform-wide, my account path seems unlikely to be the variable — so I'd rather put that effort into the more decisive test below.

Two things would let me make the buy-or-wait call with confidence:

1. **Fastest proxy (your data, free):** do you have any existing customer on a dedicated/connected number (their own WABA) currently receiving inbound from +237 — or from any Central/West African country code? Even one working example would strongly suggest the problem is specific to the shared sandbox WABA rather than Meta's general +237 routing, and I'd proceed with a dedicated number right away.

2. **The decisive test I can run myself:** I'm considering reserving the cheapest dedicated virtual number, connecting it, and simply sending a message from my own two +237 phones before committing to anything bigger. If `message.received` fires, the caveat is fully de-risked. If it doesn't, I'll know to hold off until the Meta routing question is resolved. To plan this properly, could you tell me:
   - the exact flow and cost to reserve + connect a virtual number (cheapest tier)?
   - whether there's a trial period or a straightforward cancellation if the +237 inbound test fails?

And I'll stay tuned for your team's answer on whether this is a known Meta regional routing issue — if it is, is there a typical resolution path (a Meta support case from your side), and any realistic timeline?

Thanks again for the responsiveness and the straight answers. This is exactly what a builder needs from a platform.

Best regards,
[Votre nom]

---

## 🎯 Pourquoi ces deux questions (contexte pour vous, pas pour le support)

| Question | Ce qu'elle débloque | Si la réponse est… |
|---|---|---|
| **Proxy client +237 dédié** | La preuve que le routage Meta +237 → WABA privée FONCTIONNE ailleurs | « Oui » → achetez, le caveat est levé d'avance |
| **Flux / coût / annulation du numéro** | Votre test Go/No-Go autonome (avec vos propres téléphones) | Prix bas + annulation simple → testez sans risque |

## 🌳 Arbre de décision complet

```
Proxy client +237 dédié existe ?
├─ OUI  → Réserver le numéro → PRODUCTION GO
├─ NON/INCONNU → Réserver le numéro LE MOINS CHER (test autonome)
│   ├─ message.received part depuis vos +237 → PRODUCTION GO
│   └─ Rien n'arrive → NO-GO pour l'instant
│       ├─ Attendre l'escalade Zernio ↔ Meta
│       └─ Repli démo : simulateur web CVDirect (déjà construit)
└─ Support tranche « bug Meta régional connu » → attendre leur timeline
```

## 📱 Option bonus : numéro virtuel étranger pour le test sandbox

Si vous vouliez quand même un numéro non camerounais (pour le test
« collègue ») : des services comme **Sonetel** vendent des numéros
étrangers capables de recevoir des SMS, et **WhatsApp Business** peut
cohabiter avec votre WhatsApp personnel sur le même téléphone (2e app,
numéro différent). **MAIS** : WhatsApp rejette fréquemment les numéros
VOIP à l'inscription (succès aléatoire), et ce test ne validerait que le
chemin sandbox — déjà exonoré par leurs propres données. Le test du
numéro dédié avec vos propres téléphones est strictement plus utile.
