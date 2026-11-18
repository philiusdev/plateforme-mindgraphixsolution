# Protection de branche `master` — cible

Ce document décrit la cible. **Appliquer les réglages via GitHub `Settings → Branches`**
(ou `gh api -X PUT repos/<owner>/<repo>/branches/master/protection`) ; aucun script
ne le fait automatiquement — un mauvais clic peut verrouiller le dépôt.

## Recommandations

1. **Require a pull request before merging** — 1 approval (l'owner) ; do not bypass.
2. **Require status checks to pass** — `valider` (workflow `ci.yml`) et `Vercel` ;
   « Require branches to be up to date before merging ».
3. **Block force pushes** et **block deletions**.
4. **Require conversation resolution**.
5. **Require linear history** : NON — le dépôt fusionne par merge commit ; ne pas
   changer ce modèle sans ADR (verrouilleur releases et trails visibles).
6. **Restrict who can push** : owner seul ; pas d'autres write-collaborators sur le
   repo prod ; pont Vercel uniquement.
7. **Require signed commits** : optionnel — évaluer après activation de la clé
   de signature sur identifier les commits avant de l'imposer.

## Dependabot / sécurité GitHub

- `dependabot.yml` présent : activer **Dependabot security updates** + **alerts**.
- **Secret scanning** + **push protection** : activer si le plan du dépôt le
  permet (privé = plan avancé requis ; vérifier en amont) — même sans, le gate
  CI `npm audit --omit=dev` reste la barrière.

## Vérification

Après activation : lire `gh api repos/<owner>/<repo>/branches/master/protection`
et coller le résultat dans un document daté (le reporter dans `docs/ETAT-DU-PROJET.md`).
