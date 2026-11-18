# Sécurité du centre de contrôle

> **Vérifié le 2026-11-16 contre le commit `76664ae`** (branche
> `refonte-centre-controle`, fusionnée dans `master` via PR #86).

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

| Menace                                             | Défense                                                                                                                                                                                                                       | Où                                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Vol de cookie par XSS                              | cookies de session `httpOnly`, `SameSite=Lax`, `Secure` en production                                                                                                                                                         | `lib/supabase/server.ts`                                                                     |
| CSRF / site tiers                                  | `Origin` obligatoire sur toute mutation de `/api/admin`, vérifié deux fois (proxy et garde)                                                                                                                                   | `lib/admin-origines.ts`, `proxy.ts`                                                          |
| Compte non administrateur                          | registre `platform_admins` comme seule source de vérité, refus fermé si le registre est illisible                                                                                                                             | `lib/platform-admin-auth.ts`                                                                 |
| Rôle trop large                                    | permissions explicites par action, pas de hiérarchie implicite                                                                                                                                                                | `lib/permissions-administration.ts`                                                          |
| Rejeu d'une session volée sur une action critique  | confirmation par code personnel de 8 caractères (haché scrypt, jamais envoyé par e-mail), à chaque action sensible                                                                                                            | `lib/admin-step-up-http.ts`, `lib/admin-step-up-partage.ts`, `lib/admin-security-phrase.ts`  |
| Code personnel volé ou deviné                      | 2FA TOTP disponible en enrôlement (non exigée à la connexion) ; verrouillage après 3 codes incorrects pour les comptes non propriétaires                                                                                      | `lib/admin-totp.ts`, `app/api/admin/securite/totp/route.ts`, `lib/admin-step-up-http.ts`     |
| Injection de script                                | CSP à nonce par requête, sans `unsafe-inline` pour les scripts                                                                                                                                                                | `lib/csp.ts`, `proxy.ts`                                                                     |
| Escalade persistante                               | le registre des administrateurs exige cette confirmation                                                                                                                                                                      | `app/api/admin/registre/route.ts`                                                            |
| Fuite de secret                                    | inventaire sans valeur, fichiers `.env`/credentials refusés, motifs masqués                                                                                                                                                   | `lib/secret-inventory.ts`, `lib/github-source-safety.ts`                                     |
| Traçabilité                                        | journal d'audit pour les écritures, y compris devis, factures et encaissements                                                                                                                                                | `lib/admin-journal.ts`                                                                       |
| Force brute sur le code personnel (8 caractères)   | 5 essais par adresse et par action et 20 par IP sur 15 minutes, compteur en base, remis à zéro après une preuve réussie (adresse seulement, pas l'IP) ; 3 codes personnels incorrects verrouillent un compte non propriétaire | `lib/admin-rate-limit.ts`, `lib/admin-step-up-http.ts`, `supabase/migrations/202611010001_*` |
| Énumération des administrateurs                    | réponse identique pour une adresse connue et inconnue ; le registre n'est lu qu'après vérification du code ou du lien                                                                                                         | `app/api/admin/connexion/route.ts`, `app/api/admin/session/route.ts`                         |
| Réponse de console conservée sur un poste partagé  | `Cache-Control: no-store` sur toutes les routes `/api/admin` et `/connexion`, `Clear-Site-Data` à la déconnexion                                                                                                              | `next.config.ts`, `app/api/admin/deconnexion/route.ts`                                       |
| Lecture d'une réponse de console par un autre site | `Cross-Origin-Resource-Policy: same-origin`                                                                                                                                                                                   | `next.config.ts`                                                                             |
| Session laissée ouverte sur un poste               | expiration après 30 minutes sans appel autorisé ou 12 heures depuis l'initiation de la session, preuve signée et liée à l'adresse                                                                                             | `lib/admin-session-idle.ts`, `lib/platform-admin-auth.ts`                                    |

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
- **Panne du compteur, refus temporaire (fail-closed), pas panne de
  connexion silencieuse.** Si la table, la fonction ou la configuration
  manque, les routes refusent la tentative avec un `503`
  (`Retry-After: 60`, « La vérification anti-tentatives est temporairement
  indisponible ») et l'incident est journalisé sans adresse : un compteur qui
  ne peut pas garantir la limite refuse, plutôt que de prétendre l'avoir
  appliquée (`lib/admin-rate-limit.ts`, `reponseLimiteConnexionIndisponible()`).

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
secret ou un accès durable. Le serveur exige le **code personnel de
l'administrateur** : 8 caractères ASCII imprimables, haché scrypt (N = 16384,
r = 8, p = 1, sel de 16 octets) dans `admin_security_phrases`
(`credential_version = 2`), transmis en base64url dans l'en-tête
`x-admin-security-phrase`, jamais envoyé par e-mail et jamais stocké côté
navigateur. Il n'y a ni cookie signé ni délai de cinq minutes : chaque requête
sensible porte son propre code.

| Action                                                       | Route                                                                                                   | Statut sans confirmation      |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Ajouter, retirer ou changer le rôle d'un administrateur      | `POST/DELETE/PATCH /api/admin/registre`                                                                 | `428 PHRASE_SECURITE_REQUISE` |
| Archiver ou restaurer un site                                | `POST /api/admin/sites/archive`                                                                         | `428`                         |
| Créer une branche, commiter, ouvrir une pull request         | `POST/PUT /api/admin/sites/:id/code`                                                                    | `428`                         |
| Renouveler les identifiants d'un site                        | `POST /api/admin/sites/credential`                                                                      | `428`                         |
| Provisionner un site                                         | `POST /api/admin/sites/provision`                                                                       | `428`                         |
| Déployer un site                                             | `POST /api/admin/sites/deploy`                                                                          | `428`                         |
| Émettre la facture d'un contrat                              | `POST /api/admin/agency/contrats/:id/facture`                                                           | `428`                         |
| Encaisser une facture de prestation                          | `PATCH /api/admin/agency/factures/:id`                                                                  | `428`                         |
| Vérifier, rejeter ou enregistrer une preuve de paiement      | `POST /api/admin/agency/facturation/preuves/:id`, `POST /api/admin/agency/facturation/preuves/comptoir` | `428`                         |
| Changer un abonnement, encaisser ou régler l'accès           | `POST/PATCH /api/admin` (`billing_*`)                                                                   | `428`                         |
| Créer, retarifer ou retirer une formule                      | `PATCH /api/admin/agency/formules`                                                                      | `428`                         |
| Chiffrer, envoyer ou décider un devis                        | `POST /api/admin/agency/devis`, `PATCH/POST /api/admin/agency/devis/:id`                                | `428`                         |
| Chiffrer une demande, l'accepter ou enregistrer un règlement | `PATCH /api/admin/agency/requests`, `PATCH /api/admin/agency/requests/:id`                              | `428`                         |

Cette liste n'est pas exhaustive : de nombreuses autres routes mutantes
(vitrine, comptes fournisseurs, développement, suivi, notifications,
conversion de leads) exigent le même code personnel ; la source est
`exigerCodePersonnel` / `exigerReauthentification` (`lib/admin-step-up-http.ts`).

Le refus est un contrat unique : statut `428`, code
`PHRASE_SECURITE_REQUISE` (ou `PHRASE_SECURITE_A_CONFIGURER` à la première
action), `cache-control: no-store, private`. Le navigateur le reconnaît, ouvre
le dialogue de code personnel (`components/admin/reauthentification.tsx`),
envoie l'en-tête `x-admin-security-phrase` (base64url du code saisi) et rejoue
la requête initiale ; la vérification est faite côté serveur par la garde
(`exigerCodeSecurite`). Aucun jeton n'est lu ni stocké par le navigateur ; le
dialogue n'appelle aucune route d'envoi ni de vérification par e-mail.

Échecs et verrouillage : trois codes personnels incorrects verrouillent un
compte **non propriétaire** (`COMPTE_ADMIN_VERROUILLE`, `423`, journalisé
`compte_administrateur_verrouille`) ; un autre administrateur doit le
débloquer (`/api/admin/security-phrase/unlock`). Le propriétaire est exempté
du verrouillage mais reste soumis au limiteur (action `verification`). Les
compteurs d'échecs sont remis à zéro après une vérification réussie
(`reinitialiser_echecs_code_securite_admin` / `reinitialiserLimiteConnexion`).
Le code est comparé en temps constant ; la persistance utilise `scrypt` et un
sel unique par code.

Ce que cette garde ne fait pas :

- elle ne remplace pas la CSP : entre deux confirmations, une injection de
  script agit avec la session de l'administrateur (voir §4) ;
- elle ne protège pas les actions encore hors périmètre (voir §6) ;
- elle ne distingue pas un poste de confiance d'un autre : la 2FA TOTP est
  livrée et déployée pour l'enrôlement, mais n'est **pas exigée à la
  connexion** (voir `docs/2FA-ADMIN.md`).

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
  tests/admin-money-audit.test.mjs tests/secret-inventory.test.mjs \
  tests/admin-totp.test.mjs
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
`tests/admin-totp.test.mjs` verrouille les vecteurs RFC 6238 (SHA-1, 6 chiffres,
30 s), la fenêtre de dérive ± 1 période, le rejet des codes mal formés, le
chiffrement AES-256-GCM (clé serveur absente ⇒ pas d'activation ; clé fautive
⇒ secret illisible sans lever d'exception) et la normalisation des codes.
Vérifié le 2026-11-16 : ces huit fichiers passent (105 tests).

## 6. Travaux restants, par ordre d'impact

1. **Exiger la 2FA à la connexion (phase 2, non branchée).** La 2FA TOTP est
   livrée et déployée pour l'enrôlement (voir `docs/2FA-ADMIN.md`), mais la
   connexion n'exige rien : `TOTP_ADMIN_POLICY` absente ⇒ `optional`, et les
   routes de connexion (`/api/admin/session`,
   `/api/admin/security-phrase/verify-login`) ne lisent pas le second facteur
   dans le dépôt commité au 2026-11-16. WebAuthn réduirait encore la fenêtre
   de phishing, après que la phase 2 aura été livrée et relue.
