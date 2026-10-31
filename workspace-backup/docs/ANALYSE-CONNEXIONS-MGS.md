# Analyse des connexions — Centre de contrôle, sites clients et site vitrine MGS

**Périmètre :** `plateforme-mindgraphixsolution` (centre de contrôle), `mgs-agency-connector` (module copié dans chaque site), `template-boutique-mgs`, `friperie-app` (Royal Shop), `FasoMode` (mobile), `site-vitrine-mindgraphixsolution`.

**Nature :** analyse + correction mineure de parité de contrat (voir §11). Ce document synthétise les liens réels tels qu'ils existent dans le code et les migrations.

**Deux systèmes ne doivent jamais être confondus** (rappel du connecteur) :

- **Système A — boutique ↔ agence** : lien serveur-à-serveur, clé + secret, facturation, annonces, demandes, services.
- **Système B — MGS Account** : identité des clients finaux, authentification Supabase partagée, espace personnel, historique d'achats.

---

## 1. Topologie

Tous partagent **un seul projet Supabase** (`cfzkeffycmwcigznmjgj`) : `auth`, `storage`, et les données de plateforme dans `public`. Les données métier sont cloisonnées par schéma (`royal_shop`, `faso_mode`).

---

## 2. Centre de contrôle — responsabilités

- Authentification des sites (`lib/site-auth.ts::authenticateSite`) : clé + secret haché (SHA-256, comparaison en temps constant), résolution du tenant, suspension/facturation, rate-limit 60 req/min/site, présence.
- Provisionnement GitHub/Vercel (`app/api/admin/sites/provision`), credentials (`app/api/admin/sites/credential`), déploiement (`app/api/admin/sites/deploy`).
- Console admin : sites, santé, factures, tickets, demandes, annonces, agence, abonnements, activité client, leads.
- Exposition publique : `/api/v1/site-content` (contenu de la vitrine), `/api/v1/leads`.
- Maintenance : purge des journaux, activités, demandes MGS (`app/api/v1/maintenance`).

---

## 3. Système A — connexion site ↔ agence

Chaque site client embarque une copie de `mgs-agency-connector` (Next.js : `lib/agency/*`, `app/api/agency/*`). FasoMode (mobile) utilise plutôt la fonction Edge Supabase `mgs-agency`.

Authentification : en-tête `X-Site-Key` + `Authorization: Bearer <secret>`. La plateforme stocke uniquement le hash SHA-256 du secret.

Endpoints consommés par les sites :

| Route plateforme | Rôle |
|---|---|
| `GET /api/v1/agency` | Identité agence, offres, prestations, demandes, abonnement, bouton flottant |
| `GET/POST /api/v1/agency/requests` | Demandes de prestation (lecture + création) |
| `POST /api/v1/agency/requests/[id]/messages` | Messagerie client ↔ agence |
| `POST /api/v1/agency/requests/[id]/reponse` | Acceptation/refus d'un devis |
| `GET /api/v1/announcements` | Annonces ciblées par site |
| `GET /api/v1/billing` | Abonnement, forfaits, factures impayées |
| `POST /api/v1/billing/paiement` | Initier un paiement |
| `POST /api/v1/heartbeat` | Déclarer `template_version` |
| `GET /api/v1/agency/catalogue` | Catalogue public (offres/prestations) pour la vitrine |

Cache et revalidation : lectures mises en cache côté site pendant `MGS_CACHE_REVALIDATE_S` (60 s par défaut, max 300 s, 0 = pas de cache), étiquette `mgs-agence`. Purge immédiate via `POST /api/agency/revalidate`. Court-circuit 20 s par chemin après un 5xx/429.

Limites de débit (trois, distinctes) :

1. **60 req/min par site** — appliqué en base (`api_requete_admise`), côté plateforme.
2. **5 appels / 60 s par session** — limiteur en mémoire du site (`app/api/agency/_interne/limite.ts`), uniquement sur `POST /api/agency/request`.
3. **1 lecture par chemin / 20 s** — après échec, côté site.

Présence : `authenticateSite` rafraîchit `public.sites.last_seen_at` à chaque requête authentifiée (fenêtre d'écriture 10 min). L'état « en ligne » se dérive de cet horodatage (fenêtre 90 min).

Contrat partagé : `lib/agency-shared-contract.ts` (plateforme) est copié verbatim dans `mgs-agency-connector/lib/agency/contrat-partage.ts`, puis dans chaque site. Garantit des libellés identiques sur les 4 sites.

---

## 4. Système B — MGS Account (identité client)

- Auth Supabase partagée entre tous les schémas : un seul jeu d'identités.
- `public.mgs_profiles`, `public.my_mgs_orders()`, `public.my_mgs_stores()` agrégent les commandes de Royal Shop et Faso Mode pour l'espace client.
- Site vitrine consomme `my_mgs_orders_page` (RPC) pour l'historique d'achats (`lib/mgs-account-orders.ts`).
- Royal Shop et Faso Mode écrivent leurs commandes dans leur schéma avec `mgs_account_id` rattaché à `auth.uid()` (via trigger).

---

## 5. Site vitrine MGS — connexions spécifiques

Le site vitrine est à la fois **client** (il utilise le connecteur agence pour ses propres offres) et **vitrine** (contenu éditable depuis la console).

| Connexion | Mécanisme |
|---|---|
| Contenu de la vitrine | `GET /api/v1/site-content` (public, sans auth) → `agency_site_content` ; fallback sur défauts locaux ; revalidation 30 s |
| Catalogue d'offres client | `GET /api/v1/billing` + `GET /api/v1/agency/catalogue` via connecteur |
| Historique d'achats client | RPC `my_mgs_orders_page` (Supabase partagé, auth.uid()) |
| Bouton flottant / agence | Connecteur agence (comme les autres sites) |
| Leads | `POST /api/v1/leads` (public, rate-limit IP, rattachement optionnel à un site) |
| Offres client (espace client) | `lib/offres-client.ts` filtre le catalogue pour ne pas exposer abonnement/factures |

La vitrine n'a pas de `MGS_SITE_KEY`/`secret` obligatoires pour le contenu public, mais en utilise pour l'agence.

---

## 6. FasoMode (mobile) — particularité

- Application Expo/React Native : ne peut pas garder le secret côté client.
- Passe par la fonction Edge Supabase `mgs-agency` (`supabase/functions/mgs-agency/index.ts`), qui garde les secrets dans les secrets Edge et relaie les appels vers la plateforme.
- Actions supportées : heartbeat, billing, announcements, agency, ticket, create-request, respond-request, create-subscription, start-payment, activity.
- `callAgency`/`callAgencyDetailed` côté mobile invoquent `supabase.functions.invoke('mgs-agency')`.
---

## 7. Matrice de connexion

| Site | Système A (agence) | Système B (MGS Account) | Contenu vitrine | Leads |
|---|---|---|---|---|
| Royal Shop (friperie) | oui (connecteur Next) | oui (commandes) | non | via plateforme |
| FasoMode (mobile) | oui (Edge fn) | oui (commandes) | non | via plateforme |
| Template boutique | oui (connecteur Next) | selon implémentation | non | via plateforme |
| Vitrine MGS | oui (connecteur Next) | oui (historique achats) | oui (site-content) | oui (leads) |

---

## 8. Authentification & sécurité

- Site ↔ plateforme : HTTPS obligatoire (sauf localhost), clé + secret, hash SHA-256 en temps constant, rate-limit, suspension tenant, facturation bloquante (`tenant_access_blocked`).
- Secrets jamais `NEXT_PUBLIC_`. Plateforme ne stocke que le hash.
- Console admin : niveaux `lecture`/`admin`/`superadmin` (`platform_admins`), garde centrale, journalisation.
- Rôles site : `public.profiles.role` = `admin` autorise l'espace agence.
- Origine des appels : contrôle d'origine dans `app/api/agency/_interne/securite.ts`.

---

## 9. Données partagées vs cloisonnées

| Couche | Partagé | Cloisonné |
|---|---|---|
| Auth (`auth.users`) | oui | — |
| Storage (buckets) | oui (nommage par préfixe) | — |
| `public` (tenants, sites, agence, facturation, MGS Account) | oui | — |
| Données métier (produits, commandes, stock) | — | schéma par client (`royal_shop`, `faso_mode`) |
| RLS | service_role contourne ; filtres tenant/site essentiels | — |

---

## 10. Flux fonctionnels clés

1. **Création de site client** : console provisionne dépôt GitHub depuis template, projet Vercel, variables serveur, credential site, invitation admin. Voir `docs/CREATION-PROJETS-CLIENTS.md`.
2. **Demande de prestation** : site → `POST /api/v1/agency/requests` → plateforme insère `agency_requests` (tenant+site), trigger écrit l'événement `created`, abonnement détermine couverture/prix.
3. **Messagerie** : `POST /api/v1/agency/requests/[id]/messages` (client via site, agent via console), atomique avec événement de suivi.
4. **Facturation** : abonnement par tenant, factures impayées bloquent l'accès (`tenant_access_blocked` → HTTP 402).
5. **Annonces** : ciblées par `target_site_ids`, filtrées en base par dates.
6. **Activité client** : `POST /api/client-activity` (site) → `customer_activity`, relayé pour la console (connexions/déconnexions admin).
7. **Leads** : formulaire public → plateforme, rattachement optionnel à un site (vérifié si identifiants présents).

---

## 11. Points de vigilance / dettes

1. **Dérive de contrat** : `contrat-partage.ts` doit rester identique à `agency-shared-contract.ts` (vérifié par `diff`). Vérification effectuée : toutes les copies (friperie, vitrine, template, next-generic, connecteur) sont désormais alignées ; une dérive a été corrigée dans `mgs-agency-connector/templates/next-generic` (fonction `decrirePrixService`, libellé « Sur devis »).
2. **Sites clients dispersés** : Royal Shop, template, vitrine ont des copies du connecteur ; toute modif doit être propagée (`diff -r`).
3. **FasoMode mobile** : secret dans Edge Function, pas dans l'app ; dépendance aux secrets Edge.
4. **Cache 60 s** : changements admin visibles au pire après le délai ; `revalidate` est le chemin normal.
5. **Migrations non appliquées** : état réel de la base non vérifiable depuis le dépôt (voir `ARCHITECTURE-MULTI-SCHEMA.md`).
6. **`my_mgs_orders()` / `my_mgs_stores()`** : seules fonctions franchissant la frontière « toutes boutiques » ; un nouveau client y est invisible tant qu'elles ne sont pas réécrites.
7. **Data API** : exposition des schémas client à PostgREST configurée hors dépôt.
8. **Template boutique** : documentation faible (41 % de fichiers avec docblock) — risque pour les intégrateurs.
9. **Son de santé** : `/api/health` du site ne dit rien de la connexion ; utiliser `/api/health` de la plateforme + `verifier-connexion.mjs`.

---

## 12. Références code clés

- `plateforme-mindgraphixsolution/lib/site-auth.ts` — authentification site.
- `plateforme-mindgraphixsolution/lib/site-credentials.ts` — rotation clé/secret.
- `plateforme-mindgraphixsolution/lib/site-presence.ts` — présence.
- `plateforme-mindgraphixsolution/lib/agency-shared-contract.ts` — contrat partagé.
- `plateforme-mindgraphixsolution/app/api/v1/*` — API consommée par les sites.
- `mgs-agency-connector/lib/agency/client.ts` — client HTTP côté site.
- `mgs-agency-connector/lib/agency/space.ts` — chargement de l'espace agence.
- `mgs-agency-connector/scripts/verifier-connexion.mjs` — diagnostic.
- `FasoMode/supabase/functions/mgs-agency/index.ts` — relais mobile.
- `site-vitrine-mindgraphixsolution/lib/contenu-vitrine.ts` — contenu public.
- `site-vitrine-mindgraphixsolution/lib/mgs-account-orders.ts` — historique achats.
- `site-vitrine-mindgraphixsolution/lib/offres-client.ts` — offres publiques.
- `docs/ARCHITECTURE-MULTI-SCHEMA.md`, `docs/AUDIT-ARCHITECTURE-MGS.md`, `docs/ETAT-DU-PROJET.md` — contexte plateforme.
- `mgs-agency-connector/docs/DIAGNOSTIC-CONNEXION.md` — diagnostic connexion.

---

*Analyse produite par lecture du code et des migrations. Aucune valeur runtime (secrets, base distante) n'a été vérifiée.*
