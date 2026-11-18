# Runbooks

Index des procédures d'exploitation. Aucun de ces documents ne remplace la
lecture du code de la route concernée — ils indiquent **le geste** et le
**lien de vérité**.

| Procédure | Vérité détaillée | Geste |
|---|---|---|
| Restaurer la base après incident | [`../SAUVEGARDE-ET-INCIDENT.md`](../SAUVEGARDE-ET-INCIDENT.md) | `scripts/supabase-migration-backup.mjs verify` puis restauration assistée ; run 43959616615 documenté |
| Déployer / vérifier la prod | [`../DEPLOIEMENT-ET-SECRETS.md`](../DEPLOIEMENT-ET-SECRETS.md) | Vercel `master` ; sonde `/api/health` 30 s après ; workflow `sonde-production.yml` |
| Appliquer une migration | [`../OPERATIONS-CONSOLE.md`](../OPERATIONS-CONSOLE.md) + workflow `base-de-donnees.yml` | PR avec fichier sous `supabase/migrations/` ; constant `DERNIERE_MIGRATION_ATTENDUE` synchronisée |
| Rotation d'un secret (Supabase / Resend / Vercel) | [`../DEPLOIEMENT-ET-SECRETS.md`](../DEPLOIEMENT-ET-SECRETS.md) | rotation manuelle puis sonde ; jamais via commit |
| Réinitialiser le code personnel d'un admin | [`../../SECURITY.md`](../../SECURITY.md) + ADR 0002 | seulement si le compte est bloqué (`failed_attempts ≥ 5` ou `locked_until > now()`) ; le titulaire peut se réinitialiser lui-même |
| Enrôler la 2FA d'un admin | [`../2FA-ADMIN.md`](../2FA-ADMIN.md) | console → Accès API → Double authentification ; codes de récupération sauvegardés hors ligne |
| Audit Herald (rapport d'analyse) | [`../HERALD-AUDIT-20261118.md`](../HERALD-AUDIT-20261118.md) | lecture seule ; tri horodaté, pas de correction en lot |

Règle : **tout geste d'infra modifie au minimum la documentation correspondante
dans la même PR** — la doc n'est jamais « à écrire plus tard ».
