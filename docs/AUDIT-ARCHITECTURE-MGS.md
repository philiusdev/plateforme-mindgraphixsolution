# Audit initial de l’architecture MGS

## Périmètre et limite

Cet état des lieux porte sur le dépôt `plateforme-mindgraphixsolution` : la
console centrale, ses API, les migrations du backend commun et les contrats
exposés aux sites. Les dépôts séparés des boutiques et du site public ne sont pas
dans ce périmètre; leur code et leurs déploiements doivent être audités avant
toute affirmation de sécurité de bout en bout.

Ce document est une cartographie initiale, pas une certification ni la preuve
que tous les parcours en production ont été testés. Les historiques, tests SQL
et sondes existants sont des atouts, mais doivent être complétés par des tests
inter-tenant exécutés sous des identités réelles.

## Capacités déjà présentes

| Domaine | État observé |
| --- | --- |
| Espaces et rattachement | `tenants`, `tenant_memberships`, `sites.tenant_id` et fonctions de rôle existent. Les sites API sont résolus depuis des credentials propres au site, pas depuis un `tenant_id` fourni par le navigateur. |
| Authentification des sites | `authenticateSite()` vérifie clé et secret haché, refuse les clés révoquées, résout le tenant, applique suspension/facturation, limite le débit par site et note la présence. |
| Protection des secrets | Les secrets de site sont stockés hachés dans la base et montrés lors de leur création/rotation. La clé `service_role` est utilisée serveur; elle contourne RLS, donc les filtres tenant des routes et fonctions restent essentiels. |
| Administration | Le registre `platform_admins` porte les niveaux `lecture`, `admin`, `superadmin`. Les routes appellent une garde centrale; les onglets sont filtrés selon le rôle. Le journal d’administration trace les mutations importantes. |
| Console | Recherche globale, listes paginées, états de sites, quelques mesures générales, activité client, demandes, tickets, annonces, agence, abonnements et factures existent. |
| Activité et commandes | `customer_activity` reçoit des événements limités et dédupliqués. L’onglet d’activité dispose de filtres serveur et d’une pagination. Les achats Faso Mode et Royal Shop présents dans le backend commun sont consultables côté administration. |
| Compte client MGS | Des fonctions SQL `my_mgs_orders()` agrègent les commandes associées à `auth.uid()`; chaque source filtre également l’identité authentifiée. Ce dépôt ne contient toutefois pas l’interface complète du portail client. |
| Accès API des boutiques | Les routes `/api/v1/*` observées appellent `authenticateSite()`, hors exceptions documentées (cron, webhook signé et lecture publique). Les messages et demandes sont aussi filtrés par tenant et site. L’API d’annonces filtre maintenant portée et dates en base, plutôt qu’après avoir chargé les annonces de tous les sites. |
| Provisionnement GitHub/Vercel | La création depuis MGS provisionne déjà un dépôt privé depuis le template, un projet Vercel et les variables propres au site, puis conserve `tenant → site → dépôt/projet`. La vue intégrée présente les branches, derniers commits, PR ouvertes et déploiements récents; l’explorateur source masque les chemins/fichiers sensibles et les motifs probables de credentials. Les comptes autorisés peuvent créer une branche `mgs/development/<site-id>/...` ou reprendre une branche MGS existante, filtrer les fichiers du dossier affiché, modifier un fichier texte borné, créer un fichier et valider un commit après examen du contenu/diff; les écritures vérifient le SHA actuel pour refuser les conflits et sont auditées. Une pull request peut être ouverte vers la branche principale après comparaison, mais MGS ne la fusionne pas. Avant de créer une branche, un commit ou une pull request, le serveur vérifie la liste des variables Vercel; il bloque si l’audit est impossible ou si des variables non publiques sensibles touchent Preview/Development. Les commits ne ciblent jamais la branche principale. Aucun code n’est exécuté par le serveur MGS et la détection des credentials dans le code source n’est pas exhaustive. Les nouveaux projets reçoivent la clé/secret API du site et l’identité admin uniquement dans l’environnement Vercel Production; Preview/Development ne reçoivent pas ces identifiants. Les projets provisionnés auparavant restent bloqués pour les écritures tant qu’une configuration Preview/Development sûre n’est pas confirmée. |
| Agence et facturation | Catalogue commun, demandes par tenant, devis, contrats, messages, abonnements et factures sont déjà modélisés. Les contrôles distinguent la couverture d’une prestation du paiement réellement confirmé. Le webhook signé rapproche maintenant d’abord le numéro de facture unique, refuse les références prestataire ambiguës et exige montant/devise vérifiables avant tout règlement automatique. |
| Base de données | Les migrations sont versionnées; la sonde de santé vérifie le schéma attendu et le workflow exécute plusieurs tests SQL transactionnels. |

## Fonctionnalités partielles ou absentes du périmètre audité

| Domaine | Écart constaté |
| --- | --- |
| RBAC | Les routes d’administration et les onglets de console utilisent maintenant des permissions nommées par ressource/action, centralisées dans `lib/permissions-administration.ts`. Elles restent mappées aux trois rôles globaux existants (`lecture`, `admin`, `superadmin`) : les permissions ne sont pas personnalisables ni stockées par administrateur, et aucun rôle personnalisé n’est introduit. |
| Customer 360 administrateur | L’activité et les achats sont visibles dans des vues distinctes. Il n’y a pas encore de fiche canonique réunissant identité vérifiée, boutiques, commandes normalisées, support, facturation et historique. |
| Couverture des achats | Les achats directement interrogés proviennent des schémas partagés connus; d’autres sites alimentent des événements, ce qui n’équivaut pas à une synchronisation complète et normalisée des commandes. |
| Customer 360 client | Le portail du site public possède déjà l’historique authentifié et vérifie l’identité de chaque ligne. Il reste limité aux deux boutiques connectées et ne fournit pas le détail d’une commande. La pagination, la recherche et les filtres boutique/statut/période sont maintenant ajoutés au portail par une RPC qui ne prend aucun identifiant client; elle lit directement les deux sources avec filtres serveur et indexes adaptés. L’audit a aussi confirmé que le téléphone Faso Mode peut être modifié sans OTP alors qu’il servait à retrouver les commandes historiques : les anciennes associations téléphone sont maintenant conservées mais masquées jusqu’à une vérification, et seules les associations issues de la session authentifiée qui a créé la commande sont exposées. Les commandes écrites par `service_role` restent sans rattachement utilisateur tant qu’une preuve d’identité serveur n’est pas définie. La migration et ses tests SQL restent à confirmer sur la base partagée. |
| Centre de sécurité | Une vue admin locale regroupe maintenant les appels API authentifiés/admis sur 1, 7 ou 30 jours, le compte des credentials actifs/révoqués et les 25 dernières entrées du cycle de vie des clés, avec pagination et sans secret ni empreinte réseau. Elle explicite que les refus d’authentification, codes de réponse métier, sessions Auth et incidents ne sont pas collectés par les tables actuelles : ils ne sont donc ni simulés ni présentés comme surveillés. Les alertes restent à construire après instrumentation dédiée. |
| Support | Les tickets ont un cycle de statut, et le changement actuel est complété localement par quatre priorités, une attribution à un administrateur actif et un ordre de file qui remonte les urgences. Les mutations passent par l’API admin et le journal existant; la base annule l’attribution quand le compte admin est supprimé. La migration et le test SQL sont préparés, mais non appliqués ici. Commentaires, pièces jointes et SLA restent absents. |
| Analytics | La console expose des mesures de synthèse et l’activité client sur une fenêtre définie. Périodes personnalisées, comparaisons, exports et vues enregistrées ne sont pas établis par cet audit. |
| Exploitation multi-boutiques | Faso Mode et Royal Shop ne représentent pas tous les sites potentiels. Leur bascule et les connexions aux dépôts sources doivent être vérifiées séparément; une clé active ne prouve pas qu’un connecteur transmet correctement. |
| IDE et environnement de développement | L’onglet dédié « Développement · Éditeur » liste les sites reliés à GitHub et ouvre directement leur explorateur. L’éditeur source permet des brouillons, des commits atomiques sur branches de développement et l’ouverture de pull requests, avec examen/diff, validation humaine et audit. La coloration syntaxique et l’autocomplétion restent à développer. Le terminal `npm`/`node` protégé par `development.terminal` utilise un workflow GitHub à la demande et un conteneur de projet temporaire sans réseau ni secrets. Il reste désactivé jusqu’à la configuration du workflow, des variables MGS/GitHub, l’application de la migration et la vérification d’une limite de dépenses Actions à zéro. Les builds gérés par MGS et l’autonomie IA comparable à Manus restent absents. Aucun code de site n’est exécuté dans le processus web MGS. |

Le module `lib/site-runtime-policy.ts` définit et teste le contrat du runtime
(UUID site/tenant, limites CPU/mémoire/processus/durée, réseau, secrets et
commandes). Le worker et son intégration sont implémentés dans
`services/site-runner/`, mais ne constituent pas une isolation opérationnelle
avant leur hébergement privé, leur raccordement réseau privé et leur validation
sur une configuration de test.

La vue Vercel peut charger à la demande les événements de build d'un déploiement
récent du projet associé. L'API revérifie l'appartenance du déploiement au projet,
borne la réponse et masque des motifs connus de secrets. Un endpoint webhook
séparé vérifie le HMAC-SHA1 Vercel sur le corps brut, associe les événements aux
projets déjà liés à un site, déduplique les livraisons et conserve seulement
l'identifiant, le type, la cible et l'état. Il met à jour l'état courant sans
laisser un événement ancien le faire régresser. Le journal reste vide tant que
le secret dédié, l'URL de webhook publique et la migration ne sont pas configurés
sur les services hébergés.

## Risques et priorités

### P0 — Autorisation et isolement

- Avant d'activer le terminal : héberger et tester le worker sur une machine
  distincte avec Docker rootless, réseau privé et clé HMAC dédiée; prouver qu'il
  ne peut accéder ni aux secrets MGS ni aux données d'un autre site.
- Appliquer la migration d'historique Vercel et configurer le webhook sur le
  compte Vercel, avec uniquement les cinq événements de cycle de déploiement
  documentés et le secret HMAC dédié.
- Une API avec `service_role` contourne les politiques RLS : chaque lecture ou
  écriture doit être bornée côté serveur par les identifiants résolus lors de
  l’authentification, jamais par une valeur de tenant considérée fiable venant
  du client.
- Le webhook de paiement doit maintenir un rapprochement non ambigu et vérifier
  les attributs monétaires de toute notification réussie; les événements sans
  montant/devise ou les références prestataire dupliquées sont maintenant
  refusés.
- Ajouter des tests d’isolation négatifs : utilisateur A contre tenant B,
  credential de site A contre ressources du site B, identifiant de commande
  altéré et accès direct aux RPC. Les migrations examinées contiennent des
  protections ciblées, mais il n’existe pas encore de suite complète couvrant
  ces cas.
- Les rôles administrateur illisibles ne doivent pas être convertis en droits.
  Le code refuse désormais ces rôles au lieu de les interpréter comme `admin`.

### P1 — Identité client et Customer 360

- Garder l’identité fondée sur le compte authentifié et les rattachements
  contrôlés; une adresse e-mail ou un identifiant fourni par le client ne prouve
  pas la propriété d’une commande.
- Le profil Faso Mode permet actuellement de modifier un numéro sans prouver sa
  maîtrise. Ne pas utiliser ce champ pour révéler des commandes historiques :
  la migration de durcissement conserve les liens téléphoniques existants mais
  ne les expose plus au compte. Les nouvelles commandes ne sont associées qu'à
  l'identité de la session qui les crée; les écritures serveur attendent un
  mécanisme d'attribution d'identité explicitement vérifié.
- Définir le modèle commun d’une commande et ses clés source avant d’agréger
  d’autres boutiques. Conserver provenance, devise, états source, dates et
  identifiant client vérifié; ne pas fusionner automatiquement des personnes.
- Tester les fonctions `my_mgs_orders()` avec plusieurs utilisateurs et
  commandes anciennes/nouvelles dans chaque source avant d’ajouter des écrans.

### P2 — Permissions et support

- Vérifier et tester la correspondance route → permission → niveau, puis définir
  les besoins de permissions persistées avant d’introduire des rôles
  personnalisés; les contrôles serveur restent la source d’autorité.
- Compléter le support par les échanges de commentaires, les pièces jointes
  contrôlées et des engagements de réponse (SLA) définis avant leur mise en
  œuvre. Priorité et attribution sont préparées dans une migration locale;
  leur application et validation sur la base isolée restent nécessaires.

### P3 — Pilotage et ergonomie

- Ajouter des indicateurs seulement lorsque leur définition est vérifiable
  depuis la base; séparer ventes créées, payées, remboursées et revenus nets.
- Étendre ensuite graphiques, périodes, exports, filtres sauvegardés et actions
  groupées, avec pagination serveur et confirmations pour les mutations.

### P4 — Centre de sécurité et échelle

- Agréger les événements utiles sans collecter le contenu privé des boutiques.
- Définir rétention, alertes, seuils, quotas et limites de coût avant d’ajouter
  des traitements continus ou des synchronisations massives.

## Première correction issue de l’audit

Dans `lib/platform-admin-auth.ts`, une valeur de rôle non reconnue renvoie
maintenant `null`. Une ligne corrompue ou inattendue du registre n’obtient donc
plus implicitement le niveau `admin`. ESLint, TypeScript et la vérification du
registre des migrations passent après cette modification.

## Ordre de réalisation recommandé

1. Écrire et exécuter les tests d’autorisation et d’isolation inter-tenant.
2. Auditer chaque route/RPC de lecture et d’écriture avec `service_role`; corriger
   les filtres de ressources selon tenant et site.
3. Vérifier les fonctions d’achats et le portail client dans leurs dépôts
   respectifs; étendre ensuite les sources et détails Customer 360 avec les
   mêmes contrôles d’identité et de provenance.
4. Étendre la matrice RBAC et ses tests d’autorisation, sans ajouter de
   permissions personnalisables en base avant que leur modèle de révocation,
   d’audit et de compatibilité soit défini.
5. Compléter l’observabilité GitHub/Vercel (configuration effective des webhooks,
   statut build et preview), puis étendre l’éditeur. Ajouter ensuite un runtime isolé
   explicitement choisi, puis IA avec diffs et validation humaine; aucun
   déploiement production automatique par l’IA.
6. Étendre journalisation, support, centre de sécurité et analytics par lots
   fonctionnels, avec tests de permissions et de volumétrie à chaque lot.
