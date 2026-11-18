# Changelog

politique : **master est la release** — pas de versions taguées. Les déploiements
sont continus (Vercel) ; chaque entrée liste les PR fusionnées, la migration
serveur associée et tout changement env/secret à appliquer hors dépôt.

## Unreleased

En revue au 2026-11-18 (non mergés, en cours d'intégration) :

- Thème « Pharaonique nuit du Nil » (repaint intégral, Bodoni Moda/Fraunces).
- Session console : inactivité 30 → 60 min + bandeau « Rester connecté ».
- Notifications : portail ancré sous la cloche (cause racine du mauvais affichage).
- Assistant personnel propriétaire (Synthèse) + route `/api/admin/assistant-personnel`.
- Parcours code personnel : 3 phases explicites côté UI (actuel → nouveau → confirmation).

## 2026-11

- **#149** — réinitialisation distante d'un code personnel **refusée** sauf si le compte cible est bloqué par les essais répétés (`failed_attempts ≥ 5` ou `locked_until > now()`).
- **#147/#146/#144/#148** — ingénierie : hooks inutilisés supprimés, notifications client (achats/commandes), nettoyage Herald mécanique conservé, formatage non-sources (suite tests préservée).
- **#145/#143/#142** — ingénierie : audit et dossier Herald (amp-ref-tmp supprimé + garde).
- **#141/#140/#139** — Produit : onglet Synthèse (présence) + section Synthèse fiche site.
- **#137/#136/#138** — Facturation : paiement par tenant, Royal Shop et Faso Mode (Wave/Orange Money en attente credentials métiers — refus explicite du code).
- **#126/#127/#125/#124/#123** — Produit/docs : console↔Vitrine, Panneau notifications lisible, revert design #124.
- **#122/#120/#119** — Support : RPC `full_name`, inscriptions console, e2e connexion locale.
- **#117-#112/#110** — Sécurité/CI : sauvegardes prod vérifiées, brutes pollueurs résorbées, cache santé, design-system.
- **Migrations** livrées ce mois-ci : `202611170001` invitations, `202611170002` fix `full_name`, `202611180001` `site_paiements_config`, `202611180002` `kpi_plateforme` (inutilisé, compat), `202611180003` `presence_plateforme`.

Règle : **une PR = un changement lisible**, migrations annoncées dans la description,
secrets jamais commités, rollback = `git revert` de la PR + sonde vérifiée.
