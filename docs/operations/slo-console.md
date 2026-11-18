# Disponibilité et signaux — console MGS

Objectifs **volontairement honnêtes** : aucun chiffre n'est mesuré ici au-delà de
ce qui est réellement vérifié par la sonde. Les cibles ci-dessous sont des
indicateurs de travail, pas des SLA contractuels.

## Signaux surveillés

| Signal | Source | Interprétation |
|---|---|---|
| 4 surfaces HTTP 200 | sonde Vercel + `/api/health` | disponibilité vitrine/admin |
| `/api/health → status` | `app/api/health/route.ts` | `ok` attendu ; `degraded` métier (ex. Royal Shop sans stock/transporteur) n'est pas une panne d'infra |
| Migration livrée | `verifications[].nom = "migrations"`, constant `DERNIERE_MIGRATION_ATTENDUE` | tout déploiement incomplet échoue le CI `migrations:verifier` |
| Présence clients | `customer_activity` / `presence_plateforme()` | seul nombre d'activité admis (aucune statistique inventée) |
| Journaux | `admin_audit_log`, `lib/admin-journal.ts` | preuve d'actions sensibles |
| Backup | `sauvegarde-production.yml` (quotidien) | restauration testée, pas seulement planifiée |
| CI `valider` | `ci.yml` | filet obligatoire avant merge #fusion JAMAIS-direct-master |
| Sessions console | `lib/admin-session-idle.ts` | inactivité **60 min** (depuis 2026-11-18) + max absolu 12 h HMAC côté serveur |

## Fenêtres et limites

- La console se ferme après 60 minutes glissantes sans appel autorisé (bandeau
  « Rester connecté » dès ~10 min restantes) ; rechargement de page = nouvel appel,
  la session se prolonge.
- Les jobs GitHub Actions sont les "gardes de nuit" : migrations, sonde, sauvegarde,
  inventaire `SECURITY DEFINER`. Leur échec est un incident à traiter.

## Escalade

Bloqueur prod → owner (philippefaizsanon@gmail.com) ; aucun contournement
registre/2FA. Voir [`../../SECURITY.md`](../../SECURITY.md).
