# Plateforme MindGraphixSolution

Console d'administration Next.js de l'écosystème MGS. Elle s'appuie sur l'API
MGS du dépôt `mgs-vps` pour l'authentification, les données, les sites, la
facturation et les notifications ; elle ne se connecte jamais directement à la
base PostgreSQL et n'envoie pas d'e-mail elle-même. Les e-mails transactionnels
passent par Brevo côté `mgs-vps`.

## Démarrage local

```sh
npm ci
cp .env.example .env.local   # renseigner MGS_API_URL et MGS_ACTIVITE_SECRET
npm run dev
```

Les variables lues par la console sont listées dans `.env.example` et
recensées dans `lib/secret-inventory.ts`. Le détail du déploiement et de la
rotation des secrets est dans
[`docs/DEPLOIEMENT-ET-SECRETS.md`](docs/DEPLOIEMENT-ET-SECRETS.md).

## Architecture

- La console est déployée sur Vercel (`https://plateforme-mindgraphixsolution.vercel.app`).
- Les routes `/api/admin/*`, `/api/auth/*` et `/api/v1/*` relaient vers l'API
  `mgs-vps` (`MGS_API_URL`). Les secrets serveur (`MGS_ACTIVITE_SECRET`,
  `CRON_SECRET`, jetons GitHub/Vercel, facturation) restent dans Vercel.
- La connexion administrateur se fait par lien magique et code personnel, avec
  2FA TOTP optionnelle. L'accès est réservé aux adresses inscrites dans le
  registre des administrateurs porté par `mgs-vps`.
- La rotation des identifiants d'un site (`MGS_SITE_KEY` / `MGS_SITE_SECRET`)
  se fait depuis la fiche du site ; la console relaie la demande à `mgs-vps`,
  qui révoque l'ancienne paire et ne conserve que le hash SHA-256 du secret.
- Les données métier, les schémas des boutiques et les sauvegardes vivent dans
  `mgs-vps` ; la sonde `/api/health` de la console relaie l'état de l'API et de
  sa base.

## Fonctionnalités

- tableau de bord des sites, espaces clients et activité ;
- demandes, devis, propositions, tickets et journal d'audit ;
- configuration de l'agence commune et de la vitrine ;
- facturation et abonnements (Wave / Orange Money lorsque configurés) ;
- développement des sites (Vercel, GitHub, variables d'environnement sans
  exposition des valeurs) et registre de sécurité ;
- gestion des administrateurs, codes personnels et double authentification.

## Vérifications

```sh
npm run build
npm run lint
npm run migrations:verifier
node --experimental-strip-types --test "tests/*.test.mjs" "services/*.test.mjs" "services/site-runner/*.test.mjs"
```

`npm run migrations:verifier` confirme que la console n'attend plus de migration
locale : le schéma de vérité est celui de `mgs-vps`. Après déploiement,
`GET https://plateforme-mindgraphixsolution.vercel.app/api/health` doit
répondre `status: ok`, avec l'API MGS et la base joignables.

## Pour les contributeurs

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — vue synthétique et flux de la plateforme
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — branches, PR (jamais `master` direct), CI `valider`
- [`SECURITY.md`](SECURITY.md) — signaler une faille (privé uniquement)
- [`CHANGELOG.md`](CHANGELOG.md) — politique master-release et historique
- [`docs/README.md`](docs/README.md) — index de toute la documentation métier et sécurité
- [`docs/ETAT-DU-PROJET.md`](docs/ETAT-DU-PROJET.md) — état réel du projet, migrations et blocages
- [`docs/OPERATIONS-CONSOLE.md`](docs/OPERATIONS-CONSOLE.md) — opérations depuis la console
- [`docs/SAUVEGARDE-ET-INCIDENT.md`](docs/SAUVEGARDE-ET-INCIDENT.md) — sauvegardes et incidents
