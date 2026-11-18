# AUDIT — Fuites de secrets et données personnelles dans les `console.*`

- **Date** : 2026-11-18
- **Agent** : `audit-log-secrets` (sous-agent OpenCode)
- **Objet** : inventaire des appels `console.log/error/warn/debug/info` susceptibles de faire fuiter une donnée sensible (e-mail, clé, jeton, session), domaine **routes API** et domaine **frontend Next / Expo**.
- **Périmètre** :
  - `plateforme-mindgraphixsolution` — worktree d'audit `/home/philiusdev/.cache/mgs-agent-audit-secrets` (racine du document, branche `docs/audit-secrets` depuis `origin/master`, HEAD `2d35214`) ;
  - `friperie-app` (`/home/philiusdev/Projects/friperie-app`) ;
  - `site-vitrine-mindgraphixsolution` (`/home/philiusdev/Projects/site-vitrine-mindgraphixsolution`) ;
  - `FasoMode` (`/home/philiusdev/Projects/FasoMode`) ;
  - `mgs-agency-connector` — **gabarits uniquement** : `templates/next-generic/components/**` (`/home/philiusdev/Projects/mgs-agency-connector`).
- **Contraintes respectées** : aucune exécution de code, aucune édition dans les dépôts clients ; analyse mécanique (grep) ligne par ligne. Aucune valeur de secret réelle n'est reproduite dans ce document (les exemples citent des noms de variables/templates, jamais des valeurs).
- **Statut des dépôts** : lecture seule. Seule modification : ce fichier de rapport dans le worktree plateforme.

---

## 1. Synthèse exécutive

| Dépôt | console.* | A « mitigé » | B « suspect » | C « propre » |
|---|---|---|---|---|
| plateforme-mindgraphixsolution (worktree) | 831 | 174 | 518 | 139 |
| friperie-app | 94 | 16 | 78 | 0 |
| site-vitrine-mindgraphixsolution | 57 | 7 | 39 | 11 |
| FasoMode | 179 | 19 | 139 | 21 |
| mgs-agency-connector (gabarits `next-generic/components`) | 0 | 0 | 0 | 0 |
| **Total** | **1161** | **216** | **774** | **171** |

Ventilation de **B (774)** :

| Tier | Contenu | Lignes |
|---|---|---|
| **B1 — données explicites** | e-mails / téléphones / extrait de code PKCE / valeur de clé imprimée | **20** |
| **B2 — fragments non bornés** | corps de réponse fournisseur ou tiers, 200 premiers caractères d'un payload webhook | **12** |
| **B3 — objets d'erreur entiers / messages libres** | motif ubiquitaire `console.error("…", error)` ; contenu dépendant du fournisseur/de la base (messages PostgreSQL/GoTrue/Resend peuvent reprendre l'entrée, et c'est précisément ce qui rend la fuite possible) | **742** |

**Lecture** :

1. **Aucun des dépôts audités n'imprime en console la valeur d'un secret serveur** (`SUPABASE_SERVICE_ROLE_KEY`, `MGS_SITE_SECRET`, mot de passe, jeton JWT, en-tête `Authorization`) — à une exception près, assumée et documentée : `scripts/create-site-credential.mjs` affiche la clé du site nouvellement créée (B1, §4.1). Les logs serveur de la plateforme utilisent en général un idiomatisme sain (`codeErreurJournal()`, `.code` uniquement, compteurs) → 216 « A ».
2. **Les fuites réelles sont dans les scripts d'exploitation et dans les journaux côté client** : e-mails/téléphones clients imprimés en clair (scripts d'audit), emails d'administratrices/administrateurs journalisés dans les refus d'accès, 8 premiers caractères du code PKCE pendant l'échange, 200 premiers caractères d'un payload de webhook tiers (deux fichiers), coordonnées de clients WhatsApp (OTP) journalisées.
3. **742 lignes B3** ne sont pas des fuites avérées mais des « surfaces » : un objet d'erreur non borné transmis tel quel au journal. Le contenu dépend de ce que renvoie la source (PostgreSQL/GoTrue/Resend/Shopify…). Traitement recommandé : journaliser `code`/`.message` **après assainissement** comme le fait déjà `codeErreurJournal()`, plutôt que l'objet entier.
4. **FasoMode** est le dépôt où le ratio B est le plus élevé (139/179, 78 %) et où les fuites actives côté client sont les plus nombreuses (app Expo : les `console.*` s'affichent sur l'appareil de l'utilisatrice/l'utilisateur).
5. **Connecteur MGS (gabarits `next-generic/components`)** : zéro occurrence `console.*` (11 fichiers TSX/TS + 1 CSS inspectés, y compris motifs élargis `console.assert/trace`).

---

## 2. Méthodologie

### 2.1 Passe principale (imposée)

```
grep -En "(console\.(log|error|warn|debug|info))" --include="*.ts" --include="*.tsx" --include="*.mjs" <repo>
```

exclusions : `node_modules`, `.next`, `dist`, `build`, `.turbo`, `.git`, `android/`, `ios/`.
Tri préalable par mots-clés (insensible à la casse) :
`email|e-mail|secret|token|key|cle|mot de passe|password|auth|header|jwt|supabase|MGS_|salt|cookie|session|credential|api[-_]?key|authorization|service.?role|env` — 250 lignes retenues pour revue manuelle lecture-par-lecture.

### 2.2 Passe secondaire « liens/jetons » (ajoutée, car hors mots-clés d'origine)

Les jetons d'invitation et liens magiques n'étaient couverts par aucun mot-clé ; ajout :
`link|lien|magic|otp|invitation|reset|process.env|action_link` → 129 lignes supplémentaires revues manuellement (dont `[mgs-ws-client] Connexion à <url>`, `step('paramètres reçus', …)`).

### 2.3 Passe tertiaire « objets entiers sans mot-clé » (fiabilité B3)

Toute ligne restante portant un argument objet/valeur sans mot-clé sensible a été triée par règles documentées (`.code/.status/.name` + comptages → A ; sinon → B). 403 lignes concernées ; les motifs dominants (vérifiés par décompte `sed | uniq -c`) sont exclusivement des `console.error("<texte statique>.", error|erreur)`.

### 2.4 Instructions multi-lignes

La grep ne capture que la ligne contenant `console.` ; les arguments placés sur les lignes suivantes étaient mal classés. Un parseur (équilibrage de parenthèses + chaînes, `multiline.py`) a extrait **112 instructions multi-lignes**, revues une à une (86 classées par erreur par les règles initiales, reclassées : ex. `app/api/admin/activite-clients/route.ts:153` → B1, `{email, role}` sur les 4 lignes suivantes).

### 2.5 Grille de catégorisation

| Cat. | Définition (appliquée) |
|---|---|
| **A — MITIGÉ** | Le journal ne porte que des **métadonnées** : code d'erreur / statut HTTP / compteur / nom d'erreur / étiquette fixe / booléen de présence ; ou valeur **explicitement masquée** (ex. `email → [email]`, `hasToken: Boolean(token)`, `code` validé par regex `^[A-Z0-9_-]{1,32}$`). |
| **B — SUSPECT** | Le journal imprime (ou est susceptible d'imprimer) une **valeur non bornée** : objet d'erreur entier, `.message` libre, corps de réponse fournisseur/tiers, identifiant personnel, donnée client. |
| **C — PROPRE** | Aucune valeur dynamique sensible, ou collision de sous-chaînes (« renvoyer » → « env » ; « renvoys » dans `PLAFOND_CATALOGUE` etc.), ou occurrence en commentaire/doc (comptée en C, ex. `lib/observabilite.ts` cite `console.log("texte")` dans un JSDoc). |

### 2.6 Limites assumées

- Audit **statique, sans exécution** : le contenu réel d'un `error.message` en production n'est pas vérifiable ici ; B3 reflète ce risque, pas une fuite démontrée.
- Les identificateurs sans mot-clé sensible interpolés nus (nom de variable arbitraire) échappent par construction ; aucune ne portait de donnée de paiement (Stripe/Orange Money/Wave n'impriment ni fait ni référence carte/numéro de transaction dans un `console.*`).
- Occurrences dans commentaires/JSDoc : comptées, classées C (quelques unités).
- Comptes par dépôt établis par les règles ci-dessus + revue manuelle ; les totaux sont reproductibles (`grep` + ce script, paramètres identiques à §2.1–2.4).

---

## 3. Résultats par domaine

### 3.1 Routes API (serveur)

- **plateforme** : dominant → A (code-only) ; 518 B dont B1-admin-emails (§4.2), Resend `detail` journalisé tel quel lors d'un refus d'envoi (`app/api/admin/membres/inviter/route.ts:184`), corps de réponse `Resend`/`GoTrue`/`PostgreSQL` repris dans `.message` (motif omniprésent), `error` entier (motif `…catch (err) { console.error("…", err); }`).
- **friperie-app** : routes publiques `app/api/auth/rate-limit/route.ts` — 4 lignes A (texte fixe) ; le reste = objets d'erreur Supabase entiers (`securite.ts:142/151/181/185`, `app/api/agency/_interne/`) → B3. `proxy.ts:28` `error.message` → B3.
- **site-vitrine-mindgraphixsolution** : `lib/email/liens-de-developpement.ts:109/116` — **B2/B3 forts** : la réponse brute de l'endpoint admin `generate_link` (GoTrue) est journalisée même en cas d'échec ; c'est le fichier de repli « développement » du provider e-mail (§4.5). `app/api/agency/webhook/route.ts:58` et `lib/agency/webhook-receiver.ts:44` — **B2 ×2** : les 200 premiers caractères (`JSON.stringify(donnees).slice(0, 200)`) du payload du webhook tiers sont journalisés aux deux endroits qui reçoivent cet événement.
- **FasoMode (`supabase/functions/**`, Deno)** : 100 % de journaux serveur des OTP/SMS/WhatsApp ; aucun code OTP n'est imprimé (vérifié : `profile-phone-verification`, `whatsapp-webhook`) ; en revanche numéros de téléphone clients journalisés (`whatsapp-webhook/index.ts:74,109,116`) → B1 ; payloads d'erreur fournisseur entiers (`_shared/whatsapp.ts:110`, `_shared/twilio.ts:77,123`) → B2/B3.

### 3.2 Frontend (Next / Expo — côté client)

- **plateforme** : `components/admin/registre-admins.tsx:422` — B3 (`cause.message`) ; `components/admin/*` sinon propres (le tableau de bord journalise peu en client).
- **friperie-app** : `components/store-provider.tsx` (B3 ×4 : `signOutError`, erreur de session démo), `components/checkout-form.tsx:301,310` (erreurs d'upload/insert → B3), `components/login-page.tsx`, `components/order-updates.tsx:19` (A), `components/admin-dashboard.tsx:345` (A, texte fixe).
- **site-vitrine-mindgraphixsolution** : `components/espace-client/ProfilForm.tsx:61,76` (corps de refus serveur affiché dans la console navigateur → B2/B3), `components/lead-form.tsx:175` (idem).
- **FasoMode** : toutes les écrans `src/app/(store)/messages/[phone].tsx`, `src/app/(store)/checkout.tsx`, `src/app/auth/callback.tsx` (**B1** — extrait de code PKCE, §4.3), `src/context/auth-context.tsx`, `src/lib/api/auth.ts` → majorité B3 + 1 B1 + PII.

**Aucune valeur de secret serveur n'apparaît dans un journal côté client** (vérifié : ni `process.env.*`, ni en-tête `Authorization`, ni `access_token`/`refresh_token` interpolés nus ; seuls des booléens `Boolean(token)`/`Boolean(accessToken)` sont imprimés).

### 3.3 mgs-agency-connector (gabarits)

`templates/next-generic/components/` — 11 fichiers `.tsx/.ts` + 1 CSS inspectés : **zéro occurrence** `console.*` (pattern élargi inclus). Rien à signaler.

---

## 4. Références précises (fichier:ligne — sensibilité, sans valeur)

> 5 références demandées + points d'attention regroupés. Aucune valeur réelle n'est reproduite.

### 4.1 `scripts/create-site-credential.mjs:81-82` — plateforme — **B1 « valeur imprimée »**
Le script affiche `MGS_SITE_KEY=<id>` et `MGS_SITE_SECRET=<secret>` (lignes d'impression explicites, précédées d'un avertissement « Identifiants affichés une seule fois »). C'est la **fonctionnalité voulue**, mais concrètement : la valeur complète du secret part sur stdout (historique shell, journaux CI, transcriptions) — le seul endroit du périmètre où la valeur complète d'un secret MGS est imprimée.
Sensibilité : **critique si capturée** (secret site → accès tenant). Fichier exécuté à la main uniquement.

### 4.2 `app/api/admin/activite-clients/route.ts:153` (idem :184,229,296,412) — plateforme — **B1 « e-mail d'administrateur en clair »**
Les cinq `console.warn` « accès refusé / secours migration / filtré hors périmètre » journalisent `{ email, role, … }` où `email = authorization.email` : l'**adresse d'identité du membre MGS** demandant la vue agrégée (+`role`, +`tenant_id:` en :184). Donnée personnelle du personnel, en clair, dans les journaux serveur — y compris en cas de simple dégradation.
Sensibilité : **modérée** (PII interne, pas secret).

### 4.3 `src/app/auth/callback.tsx:236` (via le site d'impression `:119`) — FasoMode — **B1 « extrait de code PKCE »**
`step('paramètres reçus', …)` → `code: code ? \`${code.slice(0, 8)}… (${code.length})\` : undefined` ; le `console.info('[auth-callback] …', extra ?? '')` ligne 119 imprime l'extrait (8 premiers caractères du code d'autorisation), accompagné de `returnTo` (URL complète), `type`, `Boolean(accessToken)`, `Boolean(refreshToken)`. Aucun `__DEV__` ne garde la ligne : **en production aussi**.
Sensibilité : **haute** (fragment de code d'autorisation en journal, même réduit — permet la corrélation/début d'énumération, et signale l'URL de retour).

### 4.4 `scripts/probe-mgs-link.mjs:29` (et `:25/:35` ; pendant `probe-order-link.mjs:23/:31`) — friperie-app — **B1 « e-mails et téléphones de clients »**
Script de sonde lisant `.env.local` (`SUPABASE_SERVICE_ROLE_KEY`) et imprimant : adresse recherchée → id d'utilisateur (`:25`), **email + téléphone + rôle** de profils (`:29/:23`), et un **dump JSON** de `tenant_memberships` (`:35`). `scripts/probe-mgs-link.mjs:21` contient en dur une adresse e-mail personnelle codée en constante (hors journal — constat adjacent consigné ici au passage ; non reproduite).
Sensibilité : **haute** (PII clients récupérée/imprimée hors tout garde-fou ; scripts de développement commités).

### 4.5 `lib/email/liens-de-developpement.ts:109` — site-vitrine-mindgraphixsolution — **B2 « corps brut de la réponse admin »**
`console.warn('[email] lien direct refusé (…) :', await reponse.text())` — le corps complet de la réponse d'administration GoTrue (`/auth/v1/admin/generate_link`, émis avec la clé d'administration) est journalisé tel quel en cas d'échec. Le chemin nominal de ce fichier de repli « développement » remet un lien magique exploitable côté client ; tout corps ressortant de cet appel — cause détaillée du fournisseur, dépendante de la clé d'administration — part en clair dans les journaux.
Sensibilité : **haute en repli dev** (le corps peut reprendre l'écho de la clé d'admin ou des paramètres ; aucun assainissement).

### 4.6 (Bonus) `app/api/agency/webhook/route.ts:58` et `lib/agency/webhook-receiver.ts:44` — site-vitrine — **B2 « payload tiers non borné »**
`JSON.stringify(donnees).slice(0, 200)` : les 200 premiers caractères du payload du webhook entrant (dont la structure porte des références métier/client) sont imprimés intégralement dans les journaux serveur — aux **deux** sites d'entrée de l'événement (route + receiver partagé).
Sensibilité : **modérée à haute** (dépend du contrat webhook ; données métier client).

### 4.7 (Bonus) `supabase/functions/whatsapp-webhook/index.ts:74,109,116` — FasoMode — **B1 « téléphone en clair »**
Vérification OTP WhatsApp : journalisent `requestedPhone`/`senderPhone` (`:74`), `message.from` (`:109`), `{ challengeId, phone }` (`:116`). Aucun **code** OTP n'est journalisé (conforme), mais le numéro de la personne est en clair, y compris côté « demande de code refusée ».
Sensibilité : **modérée** (PII ; pas de secret).

---

## 5. Bonnes pratiques observées (à généraliser) — « A exemplaires »

| Localisation | Motif |
|---|---|
| `plateforme lib/jobs/handlers/webhook.ts:101-102` | Host seul + longueur de l'URL ; le chemin n'est **jamais** affiché (commentaire explicite : « il peut porter un secret »). Statut HTTP en `:102`. |
| `plateforme supabase/functions/auth-email-start/index.ts:188,191,200` | `deliveryError.message.replaceAll(email, "[email]")` — l'adresse est **masquée** avant journalisation ; `{ etape, detail }` seulement. |
| `plateforme supabase/functions/whatsapp-webhook/index.ts:135` | `{ mode, hasToken: Boolean(token) }` — booléen de présence, jamais la valeur. |
| `plateforme app/api/v1/billing/notification/route.ts:87` | `signature_recue: Boolean(signature)` — présence de la signature, jamais sa valeur. Idem `:156/:179` = métadonnées de transaction (prestataire, références, n° facture). |
| `plateforme lib/platform-admin-auth.ts` (×6) et `lib/admin-totp-connexion.ts` | `codeErreurJournal()` / `.code` / étiquettes fixes uniquement. |
| `plateforme app/api/admin/securite/totp/route.ts:347` | `{ code: erreurChiffrement.name }` — nom de l'erreur de chiffrement, pas le secret. |
| `friperie-app app/api/auth/rate-limit/route.ts` (×3) | Texte fixe de configuration, aucune valeur. |

---

## 6. Constats complémentaires (hors comptage stricto sensu)

1. **Scripts d'audit friperie-app lisent `.env.local` en clair** (`scripts/probe-mgs-link.mjs`, `scripts/probe-order-link.mjs`, `scripts/probe-order-link.mjs:14`) et créent un client `SUPABASE_SERVICE_ROLE_KEY` en dur dans la source d'un outil de diagnostic — contraire à l'usage documenté (scripts exécutés lecture seule, jamais committés avec des clés). Recommandation : supprimer ces scripts ou les déplacer hors dépôt + rotation des usages.
2. **`scripts/detect-account-duplicates.mjs` (plateforme)** imprime des doublons avec e-mail/téléphone de comptes en clair dans un `console.log` diagnostic (`:335,:343,:355,:363,:370`) → couvert en B1 ; le **rapport CSV/JSON** produit localement contient les mêmes données (hors périmètre console, mais même exposition).
3. **`app/api/admin/sites/[siteId]/env/**` (plateforme)** journalise des erreurs Supabase entières lors des lectures/écritures de **variables d'environnement de projet Vercel** (objets entiers, `.message` non borné) — B3 ; le périmètre « variables d'environnement » est le plus exposé fonctionnellement (un message de lecture peut reprendre une valeur entière erronée).
4. **Journalisation d'audit métier saine** : `journaliserAction(admin, authorization.email, …)` (plateforme) écrit dans la table d'audit, pas dans la console — hors comptage, mais c'est la voie recommandée (§7).
5. **Aucun `console.*` n'imprime** : en-tête `Authorization`, valeur de `Cookie`/`set-cookie`, `SUPABASE_SERVICE_ROLE_KEY`, `MGS_SITE_SECRET`, `MGS_SITE_KEY` (hors §4.1), code TOTP, code OTP, mot de passe — **vérifié par motifs dédiés sur les 5 périmètres**.
6. **Correspondance grep/commentaires** : quelques « occurrences » sont en réalité des mentions dans des commentaires/JSDoc (ex. `lib/observabilite.ts:122`, `services/site-runner/docker-runtime.mjs:6`) — classées C.

---

## 7. Recommandations (non appliquées — audit seul)

1. **B1/B2 — corriger avant tout** : retirer/masquer les e-mails/téléphones des journaux (ou remplacer par un hash/identifiant tenant) ; supprimer `probe-*.mjs` ou les exclure du build ; ne plus journaliser de corps de réponse fournisseur sans **assainissement** (allowlist de champs) — `liens-de-developpement.ts:109`, `webhook/route.ts:58`, `webhook-receiver.ts:44`, `membres/inviter/route.ts:184`.
2. **B3 (742) — normaliser** : remplacer `console.error("…", error)` par `journaliserAction()` (déjà en place côté plateforme pour l'audit métier) ou par le micro-helper `codeErreurJournal(error)` existant ; cible : zéro objet non borné en console. Lint : `no-console` en warning + règle custom interdisant les arguments non-« code-like ».
3. **Échange PKCE (FasoMode `auth/callback.tsx`)** : retirer `code.slice(0, 8)` du `console.info`, conserver `{ returnTo: <hôte seul>, type, Boolean(…) }` derrière un flag explicite.
4. **Client Expo** : équivalent de `__DEV__` pour tout `console.*` résiduel (`auth-context.tsx` n'en protège qu'un seul).
5. **Scripts** : tout script qui affiche un identifiant exploitable (`create-site-credential.mjs`) — documenter « sortie = secrets, ne pas partager les logs CI » ou passer par un affichage unique avec redirection chiffrée ; scripts `probe-*` : suppression.
6. **Tests** : `tests/e2e/connexion-locale.spec.ts:125` et `tests/e2e/protecion-config.ts:66` — texte fixe, conforme ; conserver le caractère « n'imprime jamais le mot de passe de test ».
7. **Verif** : après correction, rejouer ce protocole (grep + multi-lignes) et ajouter `eslint no-console` en gate CI.

---

## 8. Annexes

### 8.1 Détail des comptages par dépôt

| Dépôt | console.* | A | B | C |
|---|---|---|---|---|
| plateforme (worktree) | 831 | 174 | 518 | 139 |
| friperie-app | 94 | 16 | 78 | 0 |
| site-vitrine-mindgraphixsolution | 57 | 7 | 39 | 11 |
| FasoMode | 179 | 19 | 139 | 21 |
| connector `next-generic/components` | 0 | 0 | 0 | 0 |
| **Total** | **1161** | **216** | **774** | **171** |

B = 20 × B1 + 12 × B2 + 742 × B3.

### 8.2 Chemins clés audités

`app/api/**` (plateforme, friperie, vitrine) · `lib/**` · `components/**` (client) · `supabase/functions/**` (FasoMode) · `scripts/**` · `tests/**` · `proxy.ts` (friperie) · `templates/next-generic/components/**` (connecteur).

### 8.3 Reproductibilité

Commande unique par dépôt (§2.1) ; catégorisation : revue manuelle des lignes à mots-clés (379 lignes) + règles documentées (§2.3) + parseur multi-lignes (§2.4, 112 instructions). Les séries complètes (lignes + catégories) sont conservées dans le dossier de session de l'agent (`/tmp/opencode/audit-secrets/`), non commitées.

### 8.4 Balance « ce qui est journalisé en clair nulle part »

- Valeurs de clés/jetons en clair : **0** hors `create-site-credential.mjs` (§4.1) ;
- Codes OTP/TOTP en clair : **0** ;
- Mots de passe : **0** ;
- En-têtes `Authorization` / cookies : **0** ;
- E-mails : **y compris** dans `activite-clients` (admin) et les PII scripts (§4.2, §4.4) ;
- Téléphones clients : FasoMode `whatsapp-webhook` (§4.7).

---

*Rapport rédigé sans exécution ni modification des dépôts audités ; seule sortie écrite : ce document.*
