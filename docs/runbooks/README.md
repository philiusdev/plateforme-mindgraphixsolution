# Runbooks

Index des procédures d'exploitation. Aucun de ces documents ne remplace la
lecture du code de la route concernée — ils indiquent **le geste** et le
**lien de vérité**.

| Procédure | Vérité détaillée | Geste |
|---|---|---|
| Restaurer la base après incident | dépôt `mgs-vps` : `docs/sauvegardes.md` et `docs/runbook.md` | sauvegardes nocturnes sur le VPS (rétention 45 jours) ; restauration `pg_restore` sur le VPS, jamais depuis la console |
| Déployer / vérifier la prod | [`../DEPLOIEMENT-ET-SECRETS.md`](../DEPLOIEMENT-ET-SECRETS.md) | push `master` sur Vercel ; sonde `/api/health` après déploiement |
| Appliquer une migration | dépôt `mgs-vps` : `migrations/` et `docs/runbook.md` | migration côté `mgs-vps`, puis vérifier `/health` de l'API et `/api/health` de la console |
| Rotation d'un secret (API MGS / Vercel / Brevo) | [`../DEPLOIEMENT-ET-SECRETS.md`](../DEPLOIEMENT-ET-SECRETS.md) | rotation manuelle puis sonde ; jamais via commit |
| Réinitialiser le code personnel d'un admin | [`../../SECURITY.md`](../../SECURITY.md) | seulement si le compte est bloqué (`failed_attempts ≥ 5` ou `locked_until > now()`) ; le titulaire peut se réinitialiser lui-même |
| Enrôler la 2FA d'un admin | [`../2FA-ADMIN.md`](../2FA-ADMIN.md) | console → Accès API → Double authentification ; codes de récupération sauvegardés hors ligne |
| Audit Herald (rapport d'analyse) | [`../HERALD-AUDIT-20261118.md`](../HERALD-AUDIT-20261118.md) | lecture seule ; tri horodaté, pas de correction en lot |

Règle : **tout geste d'infra modifie au minimum la documentation correspondante
dans la même PR** — la doc n'est jamais « à écrire plus tard ».
