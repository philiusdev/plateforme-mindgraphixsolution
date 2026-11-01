# Sécurité du centre de contrôle

Ce document décrit les défenses du centre de contrôle, ce qu'elles couvrent
réellement, et les travaux qui restent. Il ne remplace pas
[`DEPLOIEMENT-ET-SECRETS.md`](DEPLOIEMENT-ET-SECRETS.md) pour la rotation des
secrets.

## 1. Ce qu'on protège

Le centre de contrôle peut, avec la même session :

- lire toutes les données des espaces clients ;
- accorder ou retirer des accès à la plateforme ;
- archiver un site et couper son accès public ;
- renouveler les identifiants d'un site ;
- écrire dans le dépôt GitHub d'un site client et ouvrir une pull request ;
- modifier la facturation et les encaissements.

Une session volée n'est donc pas « un écran de lecture en plus » : c'est la
plateforme entière. Les défenses ci-dessous partent de ce constat.

## 2. Défenses en place

| Menace | Défense | Où |
| --- | --- | --- |
| Vol de cookie par XSS | cookies de session `httpOnly`, `SameSite=Lax`, `Secure` en production | `lib/supabase/server.ts` |
| CSRF / site tiers | `Origin` obligatoire sur toute mutation de `/api/admin`, vérifié deux fois (proxy et garde) | `lib/admin-origines.ts`, `proxy.ts` |
| Compte non administrateur | registre `platform_admins` comme seule source de vérité, refus fermé si le registre est illisible | `lib/platform-admin-auth.ts` |
| Rôle trop large | permissions explicites par action, pas de hiérarchie implicite | `lib/permissions-administration.ts` |
| Rejeu d'une session volée sur une action critique | confirmation par code e-mail de 5 minutes | `lib/admin-step-up.ts` |
| Injection de script | CSP à nonce par requête, sans `unsafe-inline` pour les scripts | `lib/csp.ts`, `proxy.ts` |
| Escalade persistante | le registre des administrateurs exige cette confirmation | `app/api/admin/registre/route.ts` |
| Fuite de secret | inventaire sans valeur, fichiers `.env`/credentials refusés, motifs masqués | `lib/secret-inventory.ts`, `lib/github-source-safety.ts` |
| Traçabilité | journal d'audit pour les écritures, y compris devis, factures et encaissements | `lib/admin-journal.ts` |

## 3. Confirmation récente (« step-up »)

Une session valide ne suffit pas pour les actions qui engagent un client, un
secret ou un accès durable. Le serveur exige un cookie signé, posé uniquement
lors d'une connexion **par code reçu par e-mail**, et valable **cinq minutes**.

| Action | Route | Statut sans confirmation |
| --- | --- | --- |
| Ajouter, retirer ou changer le rôle d'un administrateur | `POST/DELETE/PATCH /api/admin/registre` | `428 AUTH_RECENTE_REQUISE` |
| Archiver ou restaurer un site | `POST /api/admin/sites/archive` | `428` |
| Créer une branche, commiter, ouvrir une pull request | `POST/PUT /api/admin/sites/:id/code` | `428` |
| Renouveler les identifiants d'un site | `POST /api/admin/sites/credential` | `428` |
| Provisionner un site | `POST /api/admin/sites/provision` | `428` |
| Déployer un site | `POST /api/admin/sites/deploy` | `428` |
| Émettre la facture d'un contrat | `POST /api/admin/agency/contrats/:id/facture` | `428` |
| Encaisser une facture de prestation | `PATCH /api/admin/agency/factures/:id` | `428` |
| Changer un abonnement, encaisser ou régler l'accès | `POST/PATCH /api/admin` (`billing_*`) | `428` |
| Créer, retarifer ou retirer une formule | `PATCH /api/admin/agency/formules` | `428` |
| Chiffrer, envoyer ou décider un devis | `POST /api/admin/agency/devis`, `PATCH/POST /api/admin/agency/devis/:id` | `428` |
| Chiffrer une demande, l'accepter ou enregistrer un règlement | `PATCH /api/admin/agency/requests`, `PATCH /api/admin/agency/requests/:id` | `428` |

Le refus est un contrat unique : statut `428`, code `AUTH_RECENTE_REQUISE`,
`cache-control: no-store`. Le navigateur le reconnaît, ouvre le dialogue de
confirmation (`components/admin/reauthentification.tsx`), envoie le code par
`/api/admin/connexion`, le fait vérifier par `/api/admin/session`, puis rejoue
la requête initiale. Aucun jeton n'est lu ni stocké par le navigateur.

Ce que cette garde ne fait pas :

- elle ne remplace pas la CSP : entre deux confirmations, une injection de
  script agit avec la session de l'administrateur (voir §4) ;
- elle ne protège pas les actions encore hors périmètre (voir §5) ;
- elle ne vérifie pas la force du code : c'est Supabase Auth qui le borne et le
  limite dans le temps.

## 4. Politique de sécurité du contenu (CSP)

Chaque document reçoit un nonce de 128 bits, propre à la requête. `proxy.ts` le
génère, le pose sur la requête et sur la réponse, et Next.js l'attache à ses
propres scripts. `app/layout.tsx` le transmet au script inline du thème, que
Next.js ne peut pas noncer à notre place.

`script-src` refuse `'unsafe-inline'` et `script-src-attr 'none'` interdit les
gestionnaires en attribut : un script injecté ne peut pas deviner le nonce. Les
limites sont assumées :

- `style-src` autorise `unsafe-inline` parce que les composants utilisent des
  attributs `style`, qu'un nonce ne couvre pas. Le risque résiduel est une
  injection de style, pas l'exécution de code.
- Le nonce exige le rendu dynamique : une page pré-générée n'a pas de requête,
  donc pas de nonce. La console est déjà personnalisée par session.
- `frame-ancestors 'self'` reprend le choix de `X-Frame-Options: SAMEORIGIN`.

Vérification sur un serveur réel :

```bash
npm run build && npm start
curl -sI http://localhost:3000/connexion | grep -i content-security-policy
curl -s http://localhost:3000/connexion | grep -o 'nonce="[^"]*"'
```

Le nonce de l'en-tête et celui du HTML doivent être identiques.

## 5. Vérifications

```bash
npm run lint
npx tsc --noEmit
node --experimental-strip-types --test tests/admin-step-up.test.mjs \
  tests/admin-site-code.test.mjs tests/csp-nonce.test.mjs \
  tests/admin-money-audit.test.mjs tests/secret-inventory.test.mjs
```

`tests/admin-step-up.test.mjs` garde trois propriétés : le refus reste un
contrat unique, le navigateur sait le reconnaître et rejouer, et chaque route
sensible — y compris les décisions d'argent — appelle la garde.
`tests/csp-nonce.test.mjs` verrouille l'unicité du nonce, l'absence
d'`unsafe-inline` pour les scripts et la transmission du nonce au script inline.
`tests/admin-money-audit.test.mjs` vérifie que la chaîne devis → contrat →
facture journalise chaque acte après sa réussite, jamais avant.

## 6. Travaux restants, par ordre d'impact

1. **Expiration d'inactivité.** Une session ouverte sur un poste laissé sans
   surveillance reste valide. Une limite serveur (par exemple 30 minutes) est
   plus sûre qu'un simple minuteur d'interface.
2. **2FA ou clé d'accès.** Le lien magique et le code à 8 chiffres protègent
   l'entrée ; ils ne distinguent pas un poste de confiance d'un autre. WebAuthn
   réduirait la fenêtre de phishing.