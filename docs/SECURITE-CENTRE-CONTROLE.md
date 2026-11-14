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
| Force brute sur le code à 8 chiffres | 5 essais par adresse et 20 par IP sur 15 minutes, compteur en base, remis à zéro après une preuve réussie | `lib/admin-rate-limit.ts`, `supabase/migrations/202611010001_*` |
| Énumération des administrateurs | réponse identique pour une adresse connue et inconnue ; le registre n'est lu qu'après vérification du code ou du lien | `app/api/admin/connexion/route.ts`, `app/api/admin/session/route.ts` |
| Réponse de console conservée sur un poste partagé | `Cache-Control: no-store` sur toutes les routes `/api/admin` et `/connexion`, `Clear-Site-Data` à la déconnexion | `next.config.ts`, `app/api/admin/deconnexion/route.ts` |
| Lecture d'une réponse de console par un autre site | `Cross-Origin-Resource-Policy: same-origin` | `next.config.ts` |
| Session laissée ouverte sur un poste | expiration après 30 minutes sans appel autorisé ou 12 heures depuis l'initiation de la session, preuve signée et liée à l'adresse | `lib/admin-session-idle.ts`, `lib/platform-admin-auth.ts` |

### Expiration d'inactivité

Une session Supabase peut rester valide des semaines. La console la refuse
après **30 minutes sans appel autorisé** ou **12 heures depuis l'initiation de
la session**, selon le premier seuil atteint. Le cookie `mgs-admin-activite`
porte un horodatage signé par HMAC, la date de début de session et l'adresse
connectée : un cookie volé ne peut être ni prolongé ni présenté avec une autre
identité. La garde (`requirePlatformAdmin`) vérifie la fraîcheur après
l'identité et avant la lecture du registre, puis repousse l'échéance à chaque
appel autorisé. La page d'accueil applique la même règle, sinon elle
afficherait un écran dont les données seraient refusées.

Quand l'échéance est dépassée, la réponse est `401` et les cookies de session
Supabase sont effacés : il faut une nouvelle preuve d'identité (code ou lien),
pas seulement recharger la page. C'est un délai glissant : une console
utilisée en continu ne se ferme pas au bout de 30 minutes, elle se ferme après
30 minutes de silence, et la session n'est jamais conservée au-delà de 12
heures cumulées.

### Limitation des tentatives de connexion

Supabase Auth applique ses propres limites, mais elles appartiennent au
prestataire : elles peuvent changer, être relevées pour un autre usage, et ne
couvrent pas un chemin d'appel ajouté plus tard. La console tient donc son
propre compteur, en base pour compter juste derrière plusieurs instances
serverless.

- **Fenêtre de 15 minutes.** 5 essais par adresse et par action, 20 par IP.
  Le refus est un `429` avec `Retry-After: 900`, identique pour une adresse
  connue et inconnue.
- **Aucune adresse en clair.** Seules des empreintes HMAC-SHA-256 sont
  écrites, avec la clé de service comme secret ; les lignes expirent au bout
  d'un jour.
- **Remise à zéro sur preuve, pas sur envoi.** Un envoi de lien réussi ne
  remet pas le compteur à zéro — sinon l'attaquant le remettrait lui-même à
  chaque envoi. Seule une vérification de code ou de lien réussie efface les
  essais de l'adresse.
- **Panne du compteur, pas panne de connexion.** Si la table ou la fonction
  manque, la connexion continue et l'incident est journalisé sans adresse :
  refuser tout le monde à cause d'un compteur secondaire serait pire que le
  risque couvert.

### Comptes GitHub et Vercel personnels, édition locale

Deux surfaces ont été ajoutées au Centre : les comptes de publication de chaque
administrateur, et l'édition directe des dépôts déjà présents sur le poste.

- **Jeton jamais relu par le navigateur.** Il est vérifié chez le fournisseur
  puis chiffré en AES-256-GCM avec `MGS_COMPTES_FOURNISSEURS_CLE` ; la base ne
  contient que le chiffré et un aperçu de quatre caractères. Une route ne le
  sert qu'à son propriétaire, ou aux autres administrateurs quand il a coché le
  partage — le rôle exigé par l'action reste celui de la route appelante
  (`lib/comptes-fournisseurs.ts`).
- **Mode compte unique.** Réservé à `platform_admins.manage`, avec confirmation
  renforcée : il désactive les comptes personnels de tous les autres et fait
  utiliser les comptes GitHub et Vercel désignés pour toutes les opérations sur
  les sites, existants comme nouveaux. Le compte désigné ne peut pas être
  déconnecté tant qu'un autre ne l'a pas remplacé. S'il n'a pas accès à un
  dépôt ou à un projet existant, l'action échoue explicitement sans retomber
  sur un compte individuel (`app/api/admin/development/comptes/mode/route.ts`,
  `lib/comptes-fournisseurs.ts`).
- **Mode individuel.** `sites.compte_github_id` et `sites.compte_vercel_id`
  identifient les comptes qui gèrent chaque site. Les routes utilisent ces
  jetons; elles ne les remplacent pas silencieusement par les jetons de la
  plateforme si le compte associé est indisponible.
- **Édition locale fermée par défaut.** Elle exige
  `MGS_DOSSIERS_LOCAUX_RACINE` et refuse de s'activer sur Vercel. Un projet est
  un sous-dossier direct de cette racine contenant `.git` ; les liens
  symboliques sont résolus et doivent rester dans le projet, les fichiers
  sensibles sont refusés, aucune commande du projet n'est exécutée, et chaque
  écriture porte l'empreinte du fichier lu (`lib/dossiers-locaux.ts`).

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
- elle ne protège pas les actions encore hors périmètre (voir §6) ;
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
  tests/admin-rate-limit.test.mjs tests/admin-session-idle.test.mjs \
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
`tests/admin-rate-limit.test.mjs` verrouille l'atomicité du compteur, l'absence
d'adresse en clair dans la migration et les en-têtes qui empêchent la relecture
d'une réponse de console après déconnexion.
`tests/admin-session-idle.test.mjs` vérifie qu'une preuve d'activité ne peut
être ni prolongée ni réutilisée avec une autre adresse, que la garde et l'écran
appliquent la même échéance, et que la déconnexion l'efface.

## 6. Travaux restants, par ordre d'impact

1. **2FA ou clé d'accès.** Le lien magique et le code à 8 chiffres protègent
   l'entrée ; ils ne distinguent pas un poste de confiance d'un autre. WebAuthn
   réduirait la fenêtre de phishing.
