# Security policy

Ce dépôt porte la plateforme de production (console d'administration,
facturation, sondes). Les rapports de vulnérabilités sont traités en privé.

## Signaler une vulnérabilité

**Ne pas ouvrir d'issue publique pour un problème de sécurité.**

Écrivez à **philippefaizsanon@gmail.com** avec l'objet
`[SECURITE] <courte description>` et, si possible :

- la surface concernée (`/api/admin/…`, `/api/v1/…`, workflow, dépôt) ;
- les étapes de reproduction ou un PoC ;
- l'impact estimé (données exposées, contournement d'authentification,
  élévation de privilège…).

Vous recevrez un accusé de réception **sous 24 h ouvrées**. La sévérité est
d'abord évaluée entre owner et reporter, puis corrigée dans une branche,
fusionnée après CI vert, migrée en base si nécessaire et sondée (`/api/health`).

## Portée actuelle

- Authentification de la console : lien magique + registre
  `public.platform_admins`, 2FA (TOTP ou codes de récupération), step-up code
  personnel (`lib/admin-step-up-http.ts`), minuteur d'inactivité HMAC
  côté serveur (`lib/admin-session-idle.ts`).
- Réinitialisation distante d'un code personnel : possible uniquement si le
  compte cible est **bloqué par les essais répétés** (`failed_attempts ≥ 5` ou
  `locked_until > now()`), et par un administrateur `platform_admins.manage`.
  Auto-réinitialisation toujours possible pour le titulaire.
- RLS partout où un accès navigateur/direct existe ; `service_role` réservé au
  serveur ; secrets hors dépôt (Vercel / GitHub Secrets).

## Ce qui n'est pas un bug

- L'onglet ne fonctionnant pas hors registre : 403 attendu, pas 401.
- `/api/health` déclarant `royal-shop: degraded` sans stock/transporteur :
  état métier, pas panne d'infrastructure.

## Processus

- Correctif sur branche `fix/*`, PR, CI vert, merge, sonde prod vérifiée.
- Post-mortem (ingénierie) dans `docs/` si impact production avéré.
- Aucune « security exception » propriétaire : un contournement de registre
  ou de 2FA n'est **jamais** accordé en production.
