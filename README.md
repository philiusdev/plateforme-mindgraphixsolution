# Plateforme MindGraphixSolution

Back-office central. Les routes `/api/v1/*` exigent `X-Site-Key` et `Authorization: Bearer ...`; le secret de service reste côté serveur.

## Pour les contributeurs

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — vue synthétique et flux de la plateforme
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — branches, PR (jamais `master` direct), CI `valider`
- [`SECURITY.md`](SECURITY.md) — signaler une faille (privé uniquement)
- [`CHANGELOG.md`](CHANGELOG.md) — politique master-release et historique
- [`docs/README.md`](docs/README.md) — index de toute la documentation métier et sécurité

## Documents

- [`DEPLOIEMENT-ET-SECRETS.md`](docs/DEPLOIEMENT-ET-SECRETS.md) — déploiement Vercel, variables d'environnement et rotation des secrets.
- [`ETAT-DU-PROJET.md`](docs/ETAT-DU-PROJET.md) — état réel du projet, migrations et blocages.
- [`AUDIT-ARCHITECTURE-MGS.md`](docs/AUDIT-ARCHITECTURE-MGS.md) — cartographie initiale des capacités, écarts et priorités d’architecture/sécurité.
- [`APPLIQUER-MGS-ACCOUNT.md`](docs/APPLIQUER-MGS-ACCOUNT.md) — appliquer ou réappliquer le MGS Account sur le projet commun.
- [`DIRECTION-ARTISTIQUE-COCKPIT.md`](docs/DIRECTION-ARTISTIQUE-COCKPIT.md) — références, grammaire visuelle et couverture de la refonte cinématique de la console.
- [`CIBLE-CENTRE-CONTROLE-IDE-VPS.md`](docs/CIBLE-CENTRE-CONTROLE-IDE-VPS.md) — cible fonctionnelle et sécurité de l’IDE hébergé sur le VPS.

## Première connexion Supabase

Le backend commun est le projet Supabase `cfzkeffycmwcigznmjgj` (« MindGraphix - Backend commun »), situé dans l’organisation `mindgraphix`. Le schéma de gestion MGS, le registre RLS des tenants et les schémas isolés `royal_shop` et `faso_mode` sont appliqués et exposés au Data API.

La migration Royal Shop contient 26 villes, 155 quartiers, 5 catégories et 3 réglages. Elle ne contient aucun profil, produit, transporteur, commande, compte Auth ni fichier Storage provenant de l’ancien projet.

Le schéma Faso Mode reprend les 16 tables, 33 politiques RLS, fonctions et publications Realtime de la base active. Le snapshot importé contient 10 comptes Auth et leurs identités, 10 profils, 6 produits, 4 commandes, 6 articles de commande, 32 paniers, 52 messages, 15 notifications, 10 écritures comptables, 9 lignes de stock, 16 mouvements de stock et 1 réglage de boutique. Les 39 fichiers Storage ont été copiés dans les buckets préfixés `faso-*`; les liens d’images et les six liens privés de preuve/chat ont été réécrits.

Les mots de passe hachés, jetons de confirmation/récupération et sessions Auth n’ont pas été copiés. Les clients devront se reconnecter par le parcours OTP e-mail ; les identifiants et UUID utilisateur sont conservés. Les comptes Auth issus de Google gardent leur identité, mais l’application Faso Mode utilise uniquement la connexion par OTP ou lien e-mail. Google OAuth est toujours désactivé dans le backend commun : la vérification de `/auth/v1/settings` indique que le fournisseur Google n’est pas activé. L’API Supabase source ne fournit qu’une empreinte, pas le vrai secret client réutilisable. Le callback à autoriser dans Google Cloud est `https://cfzkeffycmwcigznmjgj.supabase.co/auth/v1/callback`.

Les dépôts de la plateforme et du site de l'agence sont privés sur `philiusdev`. La plateforme (`https://plateforme-mindgraphixsolution.vercel.app`) est déployée sur Vercel. L'adresse canonique du site public est `https://mindgraphix.vercel.app` et cette adresse sert le site (la console, la base `sites` et le README de la vitrine pointent là). `https://mindgraphixsolution.vercel.app` (rattachée le 2026-11-17) et `https://site-vitrine-mindgraphixsolution.vercel.app` restent des alias du même déploiement. Les demandes de devis du site sont transmises à la plateforme. Le connecteur MGS de Faso Mode est déployé sur son projet Supabase source et les API de facturation, d'annonces et de présence répondent pour les deux sites.

Le tableau de bord `/` est réservé aux adresses inscrites dans `public.platform_admins`. La connexion se fait uniquement par lien envoyé par e-mail ; une adresse absente du registre est toujours refusée, sans création implicite de compte. Il permet de consulter l’état des sites et l’activité des boutiques, suspendre/réactiver un tenant, renommer un site, gérer les devis et tickets, et publier/supprimer des annonces. Les abonnements et factures sont modélisés depuis `202609290010` et s’administrent dans l’onglet « Facturation » ; les commandes et produits restent administrés dans les tableaux de bord dédiés des boutiques. Ajouter `https://plateforme-mindgraphixsolution.vercel.app` aux URL de redirection autorisées de Supabase Auth pour recevoir les liens de connexion sur le tableau de bord.

L’onglet « Clients · Activité » affiche les achats présents dans le backend partagé et, après la migration `202610120005`, les connexions au compte MGS et les changements métier réalisés dans les schémas `faso_mode` et `royal_shop`. La migration `202610120006` ajoute `POST /api/v1/activity`, relais authentifié par les identifiants serveur du site et dédupliqué par identifiant source. Les connecteurs Faso Mode et boutiques web transmettent les connexions/déconnexions, profils, commandes et articles, paiements, demandes de devis, messages (métadonnées seulement), paniers et adresses. Aucune conversation, image/preuve, adresse détaillée, page consultée ou frappe n’est transmise. Les entrées sont conservées 90 jours. Pour les événements source, les secrets `MGS_PLATFORM_URL`, `MGS_SITE_KEY` et `MGS_SITE_SECRET` doivent rester côté Edge/serveur. Le relais et les connecteurs ont été vérifiés avec un événement synthétique ensuite supprimé, mais les parcours réels de clients n’ont pas encore été observés ; les événements antérieurs au déploiement ne peuvent pas être reconstitués.

La recherche de l’activité filtre côté serveur les actions et achats par boutique, personne, référence de commande et article avant pagination. La recherche globale inclut aussi cette famille et ouvre l’onglet correspondant. Les compteurs couvrent 90 jours : les actions viennent du journal, les acheteurs identifiés et commandes des tables de Faso Mode et Royal Shop, et les autres boutiques utilisent leurs commandes relayées dans le journal. Les montants portent sur les commandes créées, sans affirmer qu’elles sont payées. Le sélecteur liste tous les tenants et indique s’ils ont des identifiants de site actifs ; leur présence ne prouve pas que le connecteur est déployé ou transmet correctement. Une boutique sans événements n’est donc pas présentée comme étant en panne.

Les deux boutiques tournent en production sur le backend commun (schémas `faso_mode` et `royal_shop`, migres et verifiés). Les anciens projets dédiés restent en veille. Avant toute bascule d'anciens comptes, valider la synchronisation des données et les parcours OTP comme d'habitude.

Depuis la migration `202609290012`, l’état en ligne d’une boutique n’est plus stocké : il se dérive de `public.sites.last_seen_at`, que `lib/site-auth.ts` rafraîchit à chaque requête boutique authentifiée, quelle que soit la route. Une requête acceptée prouve que la boutique répond. La fenêtre de 90 minutes est écrite une seule fois, dans `lib/site-presence.ts`, et partagée par le tableau de bord et la sonde `/api/health` : les deux ne peuvent plus se contredire. La route `/api/v1/heartbeat` est conservée pour la compatibilité avec les clients existants, mais n’est plus nécessaire à la présence et ne sert plus qu’à déclarer `template_version`.

Les migrations versionnées dans `supabase/migrations` décrivent le socle MGS, les deux tenants, le schéma Royal Shop, les droits `service_role` de Royal et le baseline Faso Mode. Configurez `.env.local` depuis `.env.example` avec les identifiants du backend commun avant d’exécuter les commandes locales.

La sonde `/api/health` compare la version de la base à `DERNIERE_MIGRATION_ATTENDUE`, une constante écrite dans `app/api/health/route.ts`. Cette constante peut mentir sans qu’aucune page ne le montre : trop ancienne, elle laisse passer un déploiement à moitié appliqué ; inexistante, elle déclare sain un déploiement incomplet. `npm run migrations:verifier` compare la constante aux fichiers réellement livrés et échoue si elles divergent.

```sh
npm run migrations:verifier
```

Le script signale aussi les trous de numération sans les corriger. `202609290009` n’existe pas dans le dépôt ; personne ne sait s’il a été annulé avant livraison ou s’il manque, et il n’a pas été inventé pour faire disparaître le message.

## L’agence commune et le bouton flottant

Depuis `202609280006` et `202609290017`, l’agence est une entité unique, partagée par tous les sites, et non une configuration par boutique. Trois tables, trois rôles distincts, et une seule ligne chacune là où c’est nécessaire :

| Table             | Une ligne ?      | Rôle                                                                       | Écrit par                  |
| ----------------- | ---------------- | -------------------------------------------------------------------------- | -------------------------- |
| `agency_settings` | oui, `id = true` | identité (nom, WhatsApp, email, site) et réglages du bouton flottant       | `/api/admin/agency/config` |
| `agency_services` | non              | prestations demandables, prix, délai, espace réservé, formule d’abonnement | `/api/admin/agency/config` |
| `agency_offers`   | non              | offres marketing affichées dans « Nos autres services »                    | `/api/admin`               |

Une table, un lecteur, un écrivain : l’identité et le bouton ne sont plus modifiables depuis deux écrans qui divergeaient, l’un supprimant l’indicatif `226` du numéro que l’autre affichait. La seule chose réservable à un espace est une prestation, via son `tenant_id`.

Les sites lisent tout cela par `/api/v1/agency`, authentifié comme les autres routes boutique (`X-Site-Key` et `Authorization: Bearer ...`). Cette route est en lecture seule et ne renvoie que les prestations communes et celles de son propre espace ; le filtre est dans la requête, jamais après. `/api/v1/agency/requests` enregistre et liste les demandes, en couvrant une demande seulement si la formule réellement souscrite est bien celle qui porte la prestation.

Le portail de facturation suit la même frontière. `GET /api/v1/billing` expose le catalogue actif des forfaits de l'agence, mais l'abonnement et les factures impayées du seul espace associé à la clé du site. `POST /api/v1/billing/abonnement` accepte uniquement `plan_id`; le tenant n'est jamais fourni par le client. Un forfait payant crée une facture et reste `incomplete` jusqu'au règlement. Le paiement est un second appel à `/api/v1/billing/paiement`; seule la notification signée du prestataire, ou une régularisation confirmée dans l'administration, marque la facture payée.

La reprise d'un forfait est idempotente. Un espace avec un abonnement `active`, `past_due`, `trialing` ou `incomplete` ne peut pas le remplacer lui-même; une évolution ou une résiliation passe par l'administration de la plateforme. Après une annulation, une nouvelle souscription reste possible dès que les factures impayées sont réglées; sinon l'API répond `409` avec ce motif. Le renouvellement émet une facture et ne lance aucun prélèvement récurrent. Sans identifiants prestataire configurés, le paiement en ligne reste désactivé, la facture n'est jamais marquée payée automatiquement et le règlement doit être régularisé explicitement.

`lib/agency-shared-contract.ts` est la source unique du vocabulaire partagé entre la plateforme, les sites et le connecteur MGS : libellés de statuts, colonnes lues, types, présentation des prix et règles de couverture. Ce fichier n’importe rien et n’a aucun calcul qui lui soit propre. Le connecteur `mgs-agency-connector` en recopie une copie ; toute modification ici doit donc être reportée là-bas, sinon les deux camps répondront sur deux contrats différents. Aucun agent ne le fait automatiquement : c’est une recopie assumée, et l’écart se voit en comparant les fichiers.

L’administration de l’agence est dans l’onglet « Mon agence » du tableau de bord, qui affiche d’abord la file des demandes, puis la configuration via `AdminAgencyConfig`, puis les offres. La configuration n’affiche jamais de valeur d’exemple : une ligne absente est signalée comme absente, jamais remplie à la place de l’administrateur.

La préparation locale des clients ne constitue pas encore une bascule de production. Royal Shop reste configuré pour l’ancien projet et son projet source est en pause; Faso Mode reste configuré pour son projet d’origine, qui est toujours actif. Ne changez pas leurs URL, clés, schémas ou secrets Edge avant les vérifications d’accès inter-tenant, d’Auth, de Storage, de Realtime et du connecteur MGS.

Les identifiants MGS de Faso Mode et Royal Shop ont déjà été créés. Le script ci-dessous sert à les renouveler volontairement : il révoque les anciens secrets après rotation.

```sh
npm run site:credential -- "Faso Mode"
npm run site:credential -- "Royal Shop"
```

Chaque commande affiche une clé publique de site et un secret aléatoire une seule fois. La base ne conserve que le hash SHA-256 du secret. Copiez ces identifiants dans les secrets serveur/Edge Functions du projet client correspondant, jamais dans son code navigateur.

Ne liez pas les migrations du backend commun aux projets source `gprjiaoawnhihtxgdepy` (Faso Mode) ou `dowjkoowwocwvmqiowrm` (Royal Shop). Les migrations `202609280003_royal_shop_schema.sql`, `202609280004_royal_shop_service_role_privileges.sql` et `202609280005_faso_mode_schema.sql` sont destinées uniquement au backend commun `cfzkeffycmwcigznmjgj`.
