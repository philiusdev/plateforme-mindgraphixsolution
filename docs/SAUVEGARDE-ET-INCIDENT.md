# Sauvegarde, restauration et procédure d'incident — MGS

État réel au 2026-12-24. Ce document décrit ce qui existe **réellement** dans
ce dépôt et dans la console ; il ne décrit pas un système idéal.

## Sauvegardes existantes

La base de production est portée par `mgs-vps`. Les sauvegardes vivent sur le
VPS : dump PostgreSQL nocturne à `03:00`, rôles/globales, empreintes SHA-256,
rétention de 45 jours sur le VPS et copie hors site sur le PC de l'exploitant.
Le détail, les commandes de vérification et les limites sont dans
`mgs-vps/docs/sauvegardes.md`.

La console n'exécute **ni dump, ni migration, ni restauration**. Les
sauvegardes préalables à la suppression d'un site sont gérées par l'API
`mgs-vps`.

## Tester la restauration (procédure)

À faire **au moins une fois par trimestre** (et après toute migration majeure),
en suivant `mgs-vps/docs/sauvegardes.md` :

1. Vérifier les derniers dumps et leurs empreintes sur le VPS / la copie locale.
2. Restaurer un dump dans une base temporaire sur le VPS avec
   `pg_restore --no-owner --exit-on-error`, sans toucher à la base de production.
3. Comparer (tables, comptes clés, migrations à jour), vérifier `/health` de
   l'API `mgs-vps`, puis supprimer la base temporaire.
4. Journaliser le test.

Une restauration écrasant la production exige une action humaine délibérée sur
le VPS. C'est voulu.

## Procédure d'incident

### 1) Un jeton d'intégration MGS_VERCEL_TOKEN est compromis

1. Créer un nouveau token Vercel (Settings → Tokens) et le poser en
   `MGS_VERCEL_TOKEN` (Production) via `vercel env update` ou le dashboard.
2. Révoquer l'ancien token (Settings → Tokens → Revoke).
3. Redéployer (Vercel → Redeploy) pour que les nouvelles fonctions lisent la
   nouvelle valeur.
4. Vérifier `/api/health` → `status: ok`.
5. Journaliser l'incident dans le journal d'audit (action `token remplacé`,
   sans la valeur) et prévenir l'équipe de sécurité.

### 2) Un jeton GitHub (MGS_GITHUB_TOKEN) est compromis

1. Révoquer le token concerné sur https://github.com/settings/tokens.
2. Créer un token de portée équivalente (minimum `repo` + `workflow` pour la
   carte « Base de données » ; `repo` pour l'éditeur) et le poser en
   `MGS_GITHUB_TOKEN`.
3. Redéployer ; vérifier la carte « Base de données ».
4. Vérifier qu'aucun commit inattendu n'apparaît sur les dépôts clients
   (branches récentes, PR ouvertes).
5. Remplacer aussi dans les secrets GitHub si le même token y apparaît.

### 3) Bloquer un compte administrateur comprois

Console : « Accès plateforme » / registre des administrateurs (rôle Propriétaire
requis) → retirer ou désactiver le compte (enregistrement journalisé). Si la
console est indisponible, intervenir dans la base PostgreSQL de `mgs-vps` (table
`platform_admins`) selon `mgs-vps/docs/runbook.md` : révoquer l'entrée du
compte concerné. Toujours journaliser après coup.

### 4) Couper tout accès à la console d'administration

Par ordre de radicalité :

1. **Avertissement sonde** : la sonde `/api/health` ne coupe pas l'accès.
2. **Déconnexion globale** : changer `MGS_ACTIVITE_SECRET` dans Vercel puis
   redéployer — toutes les preuves d'activité existantes deviennent invalides ;
   chaque administrateur se reconnecte.
3. **Couper le projet** : Vercel → Settings → toggle production deployment
   off (les déploiements échouent à démarrer). La vitrine publique n'est pas
   concernée (site vitrine séparé ou conserve son propre projet).
4. **Empêcher toute action** : révoquer `MGS_VERCEL_TOKEN` et
   `MGS_GITHUB_TOKEN` — plus aucun effet externe possible, même avec une
   session valide.

### 5) Une suspension de site client est erronée / un site supprimé à tort

- Erreur de suspension : console → fiche site → « Annuler la suspension » ou
  « Réactiver » ; la réactivation restaure l'état d'origine via
  `snapshot_before` (paused, SSO, variables).
- Erreur de suppression : voir les lignes `site_deletion_backups` (30 jours)
  et le bucket chiffré des sauvegardes ; recréer le projet Vercel depuis la
  sauvegarde (variables **sans valeurs secrètes** : les valeurs de secrets
  doivent être ressaisies), re-déployer depuis le dépôt archivé (l'archivage
  par défaut ne détruit pas le dépôt), et prévenir le client.

### 6) Fuite suspectée de la clé de chiffrement des comptes fournisseurs

`MGS_COMPTES_FOURNISSEURS_CLE` chiffre `comptes_fournisseurs`. En cas de
compromission :

1. Générer une nouvelle clé (`openssl rand -hex 32`).
2. Re-changer la variable d'environnement (Production).
3. Chaque compte enregistré (GitHub/Vercel) doit être **re-enregistré** : les
   valeurs chiffrées avec l'ancienne clé ne sont plus lisibles.
4. Journaliser l'incident.

### 7) Dépendance compromise (npm / GitHub Actions)

1. `npm audit` / revue Dependabot : brancher la PR de mise à jour, vérifier
   CI verte, fusionner.
2. Les actions GitHub sont épinglées par SHA (workflow CI) — vérifier qu'aucune
   n'est mobile.
3. En cas de doute sur un artefact publié, `npm ci` depuis le lockfile refuse
   toute résolution différente.

### 8) Alertes anormales à surveiller

Événements à journaliser et traiter comme des incidents, au minimum :

- connexions échouées en série sur un compte (vérifier le journal d'audit) ;
- création d'un nouvel administrateur de la plateforme ;
- remplacement d'un jeton fournisseur ;
- suppression ou suspension en masse (plusieurs lignes `site_operations`
  `delete`/`suspend` proches dans le temps) ;
- annulation automatique de la suspension par un tiers hors de la console
  (détectée par la surveillance planifiée des sites suspendus, cron
  `surveillance-suspendus`, 30 minutes) ;
- toute alerte « Suspendu et vérifié → site encore joignable » (relance HTTP
  en échec pendant la vérification).

## Ce qui n'est pas couvert par ce document

- La restauration réelle sur la production : procédure humaine, hors console,
  par conception.
- Les données personnelles des clients finals : la procédure RGPD
  d'effacement/anonymisation reste en suspens (décision métier/juridique,
  voir `docs/REGISTRE-TRAITEMENTS-MGS.md`).
- Les identifiants fournisseurs de chaque administrateur : chaque admin
  regère les siens depuis « Profil et comptes connectés » ; la rotation n'est
  jamais automatique.
