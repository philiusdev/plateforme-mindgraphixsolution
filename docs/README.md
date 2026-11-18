# Index de la documentation

Carte d'orientation. Les noms de fichiers font foi ; ce fichier ne contient
aucune vérité projet — il indique **où regarder**. La vérité projet vit dans
`ETAT-DU-PROJET.md` et la sonde `/api/health`.

## Entrée de jeu

| Document | Quoi |
|---|---|
| [`ARCHITECTURE.md`](../ARCHITECTURE.md) | Vue synthétique : flux, frontières, gardes |
| [`CONTRIBUTING.md`](../CONTRIBUTING.md) | Branches, PR, CI, qualité |
| [`SECURITY.md`](../SECURITY.md) | Signaler une faille (privé), règles de durcissement |
| [`CHANGELOG.md`](../CHANGELOG.md) | Politique master-release, historique des PR |

## Produit et état réel

| Document | Quoi |
|---|---|
| [`ETAT-DU-PROJET.md`](ETAT-DU-PROJET.md) | État honnête du projet, migrations, blocages |
| [`SEMAINE-LANCEMENT-2026-11.md`](SEMAINE-LANCEMENT-2026-11.md) | Checklist de mise en production (actions humaines) |
| [`OPERATIONS-CONSOLE.md`](OPERATIONS-CONSOLE.md) | Exploitation de la console au quotidien |
| [`performance-budgets.md`](performance-budgets.md) | Budgets perf (LCP, JS, etc.) |

## Sécurité

| Document | Quoi |
|---|---|
| [`SECURITE-CENTRE-CONTROLE.md`](SECURITE-CENTRE-CONTROLE.md) | Menaces, gardes, 2FA, step-up, inactivité |
| [`securite-durcissement.md`](securite-durcissement.md) | Durcissement appliqué (RLS, grants, sondes) |
| [`2FA-ADMIN.md`](2FA-ADMIN.md) | Enrôlement TOTP, codes de récupération |
| [`REGISTRE-TRAITEMENTS-MGS.md`](REGISTRE-TRAITEMENTS-MGS.md) | Registre des traitements (base/outillage) |
| [`security/`](security/) | Inventaires et diagnostics RLS datés (point-in-time) |

## Base de données et déploiement

| Document | Quoi |
|---|---|
| [`DEPLOIEMENT-ET-SECRETS.md`](DEPLOIEMENT-ET-SECRETS.md) | Env Vercel, Rotation, déploiement |
| [`ARCHITECTURE-MULTI-SCHEMA.md`](ARCHITECTURE-MULTI-SCHEMA.md) | Schémas `royal_shop` / `faso_mode` / `public` |
| [`SAUVEGARDE-ET-INCIDENT.md`](SAUVEGARDE-ET-INCIDENT.md) | Sauvegarde quotidienne, restauration testée, incident |
| `supabase/migrations/` | Fichiers versionnés ; `npm run migrations:verifier` |

## Facturation et commerce

| Document | Quoi |
|---|---|
| [`PAIEMENTS-GO-LIVE.md`](PAIEMENTS-GO-LIVE.md) | Spec go-live Wave / Orange Money (attente credentials métiers) |
| [`BILLING-WAVE-OM.md`](BILLING-WAVE-OM.md) | Détails techniques prestataire |
| `app/api/v1/billing/` | Contrat facturation sites (routes versionnées) |

## Produit console et journal

| Document | Quoi |
|---|---|
| [`DIRECTION-ARTISTIQUE-COCKPIT.md`](DIRECTION-ARTISTIQUE-COCKPIT.md) | Grammaire visuelle de la console |
| [`design-verification.md`](design-verification.md) | Protocole de vérification design |
| [`PROMPT-AUDIT-LOGIQUE-CENTRE-CONTROLE.md`](PROMPT-AUDIT-LOGIQUE-CENTRE-CONTROLE.md) | Prompt d'audit logique console |

## Opérations (runbooks)

| Document | Quoi |
|---|---|
| [`runbooks/README.md`](runbooks/README.md) | Index des procédures — restore, incident, rotation |
| [`operations/slo-console.md`](operations/slo-console.md) | Cibles de disponibilité et signaux |
| [`operations/github-branch-protection.md`](operations/github-branch-protection.md) | Règles de branche / merge / CI |

## ADR (décisions actées)

| Document | Décision |
|---|---|
| [`adr/0001-non-reformatage-sources-tests-exacts.md`](adr/0001-non-reformatage-sources-tests-exacts.md) | Sources asservies par tests exact-strings : pas de reformatage |
| [`adr/0002-reset-distant-uniquement-si-bloque.md`](adr/0002-reset-distant-uniquement-si-bloque.md) | Reset distant = uniquement si compte bloqué par les essais |
| [`adr/template-decision.md`](adr/template-decision.md) | Gabarit |

## Cursors historiques

`hercules-*.md` / `herald-audit` : documents d'audit ponctuels, conservés tels
quels (point-in-time). Ne pas les « mettre à jour » ; créer un nouveau document daté.
