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
| Escalade persistante | le registre des administrateurs exige cette confirmation | `app/api/admin/registre/route.ts` |
| Fuite de secret | inventaire sans valeur, fichiers `.env`/credentials refusés, motifs masqués | `lib/secret-inventory.ts`, `lib/github-source-safety.ts` |
| Traçabilité | journal d'audit pour les écritures, champs sensibles masqués | `lib/admin-journal.ts` |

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

Le refus est un contrat unique : statut `428`, code `AUTH_RECENTE_REQUISE`,
`cache-control: no-store`. Le navigateur le reconnaît, ouvre le dialogue de
confirmation (`components/admin/reauthentification.tsx`), envoie le code par
`/api/admin/connexion`, le fait vérifier par `/api/admin/session`, puis rejoue
la requête initiale. Aucun jeton n'est lu ni stocké par le navigateur.

Ce que cette garde ne fait pas :

- elle ne remplace pas une protection XSS : un script same-origin peut agir
  **avant** l'expiration des cinq minutes ;
- elle ne protège pas les actions encore hors périmètre (voir §5) ;
- elle ne vérifie pas la force du code : c'est Supabase Auth qui le borne et le
  limite dans le temps.

## 4. Vérifications

```bash
npm run lint
npx tsc --noEmit
node --experimental-strip-types --test tests/admin-step-up.test.mjs \
  tests/admin-site-code.test.mjs tests/secret-inventory.test.mjs
```

`tests/admin-step-up.test.mjs` garde trois propriétés : le refus reste un
contrat unique, le navigateur sait le reconnaître et rejouer, et chaque route
sensible — y compris les décisions d'argent — appelle la garde.

## 5. Travaux restants, par ordre d'impact

1. **CSP à nonce par requête.** `next.config.ts` l'explique déjà : sans CSP, une
   injection de script agit avec la session de l'administrateur. La correction
   demande un nonce généré par `proxy.ts`, transmis à Next.js, puis validée sur
   un parcours réel de connexion.
2. **Argent hors facturation.** L'émission, l'encaissement, les abonnements et
   le catalogue sont couverts. L'acceptation d'un devis et la signature d'un
   contrat restent à trancher avec le métier : elles engagent aussi un montant.
3. **Expiration d'inactivité.** Une session ouverte sur un poste laissé sans
   surveillance reste valide. Une limite serveur (par exemple 30 minutes) est
   plus sûre qu'un simple minuteur d'interface.
4. **2FA ou clé d'accès.** Le lien magique et le code à 8 chiffres protègent
   l'entrée ; ils ne distinguent pas un poste de confiance d'un autre. WebAuthn
   réduirait la fenêtre de phishing.
5. **Couverture du journal.** Les paiements et les abonnements ne sont pas tous
   journalisés. Le journal doit rester une pièce comptable, pas seulement une
   trace technique.
