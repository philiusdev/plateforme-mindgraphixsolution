# Inventaire API — plateforme-mindgraphixsolution

Total : 79 routes.

| Route | Méthodes |
|---|---|
| `/api/admin` | GET POST PATCH DELETE |
| `/api/admin/activite-clients` | GET |
| `/api/admin/agency/abonnements` | GET |
| `/api/admin/agency/config` | GET PATCH |
| `/api/admin/agency/contrats/[id]/facture` | POST |
| `/api/admin/agency/demandes/[id]/messages` | GET POST |
| `/api/admin/agency/devis` | GET POST |
| `/api/admin/agency/devis/[id]` | GET POST PATCH |
| `/api/admin/agency/factures/[id]` | PATCH |
| `/api/admin/agency/formules` | GET PATCH |
| `/api/admin/agency/requests` | GET PATCH |
| `/api/admin/agency/requests/[id]` | GET PATCH |
| `/api/admin/agency/vitrine` | GET PATCH |
| `/api/admin/agency/vitrine/media` | POST |
| `/api/admin/annonces/sites` | GET |
| `/api/admin/auth-email-branding` | GET PUT DELETE |
| `/api/admin/connexion` | POST |
| `/api/admin/deconnexion` | POST |
| `/api/admin/journal` | GET |
| `/api/admin/leads/convert` | POST |
| `/api/admin/membres` | GET |
| `/api/admin/notifications` | GET PATCH |
| `/api/admin/recherche` | GET |
| `/api/admin/registre` | GET POST PATCH DELETE |
| `/api/admin/securite` | GET |
| `/api/admin/session` | POST |
| `/api/admin/sites/[siteId]/overview` | GET |
| `/api/admin/sites/credential` | POST |
| `/api/admin/sites/deploy` | GET POST |
| `/api/admin/sites/deployments/[deploymentId]/logs` | GET |
| `/api/admin/sites/integrations` | GET |
| `/api/admin/sites/provision` | GET POST |
| `/api/admin/suivi` | GET PUT |
| `/api/graphql` | POST |
| `/api/health` | GET |
| `/api/internal/site-runner/snapshot` | POST |
| `/api/v1/activity` | POST |
| `/api/v1/agency` | GET |
| `/api/v1/agency/catalogue` | GET |
| `/api/v1/agency/requests` | GET POST |
| `/api/v1/agency/requests/[id]/devis` | GET |
| `/api/v1/agency/requests/[id]/messages` | GET POST |
| `/api/v1/agency/requests/[id]/reponse` | POST |
| `/api/v1/agency/requests/[id]/suivi` | GET |
| `/api/v1/analytics` | GET |
| `/api/v1/analytics/export` | GET |
| `/api/v1/announcements` | GET |
| `/api/v1/auth/2fa/disable` | GET POST |
| `/api/v1/auth/2fa/enable` | POST |
| `/api/v1/auth/2fa/verify` | POST |
| `/api/v1/backup` | GET POST |
| `/api/v1/backup/restore` | GET POST |
| `/api/v1/billing` | GET |
| `/api/v1/billing/abonnement` | POST |
| `/api/v1/billing/catalogue-public` | GET |
| `/api/v1/billing/notification` | POST |
| `/api/v1/billing/paiement` | POST |
| `/api/v1/billing/renouvellement` | GET |
| `/api/v1/heartbeat` | POST |
| `/api/v1/jobs` | GET POST |
| `/api/v1/jobs/[id]` | GET POST |
| `/api/v1/leads` | POST |
| `/api/v1/maintenance` | GET |
| `/api/v1/monitoring/alerts` | GET |
| `/api/v1/monitoring/alerts/[id]` | PATCH |
| `/api/v1/monitoring/health` | GET |
| `/api/v1/monitoring/metrics` | GET |
| `/api/v1/notifications/email` | POST |
| `/api/v1/notifications/sms` | POST |
| `/api/v1/site-content` | GET |
| `/api/v1/sites/sync` | GET |
| `/api/v1/tickets` | POST |
| `/api/v1/webhooks` | GET POST |
| `/api/v1/webhooks/[id]` | GET PATCH DELETE |
| `/api/v1/webhooks/test` | POST |
| `/api/v1/workflows` | GET POST |
| `/api/v1/workflows/[id]` | GET PATCH DELETE |
| `/api/v1/workflows/[id]/execute` | POST |
| `/api/webhooks/vercel` | POST |
