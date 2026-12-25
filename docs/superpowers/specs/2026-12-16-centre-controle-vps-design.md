# Design — Centre de contrôle complet, indépendant de Supabase

## Intent
Permettre de gérer les opérations réellement prises en charge par la plateforme depuis le centre de contrôle, avec un choix Liste/Grille là où l’écran présente une collection. Garder Vercel pour les interfaces et utiliser le VPS MGS pour les services et les données, sans couper une dépendance avant preuve de migration.

## État observé
- Sites (`components/admin/tableau-sites.tsx`) est actuellement une pile de cartes; son filtre « Vue » concerne les actifs/archives.
- Journal (`components/admin-journal.tsx`) est en cartes et sa lecture API est GET-only.
- `components/ui/tableau.tsx` sait rendre tableau/cartes, mais n’expose pas de sélecteur. Sites et Journal ont des rendus spécifiques.
- L’API de la fiche site conserve une clé wire `supabase` qui contient des compteurs calculés via PostgreSQL MGS. Le nom à l’écran est donc un alias obsolète, pas la preuve d’une lecture Supabase.
- Le centre utilise encore un fallback `SUPABASE_SERVICE_ROLE_KEY` pour signer le cookie d’activité si `MGS_ACTIVITE_SECRET` manque.
- Le dépôt configure PostgreSQL/Better Auth et stockage local, mais le backend choisit S3 par défaut; la configuration actuellement déployée n’a pas été vérifiée.
- Les builds mobiles/distributions Royal Shop et FasoMode ne sont pas prouvés. Le script de sauvegarde versionné n’inclut pas les fichiers; une restauration combinée DB+fichiers n’est pas prouvée.
- Une capacité API sans contrôle UI a été confirmée: lire l’image de signature d’un contrat signé (`agency.view`, événement d’audit côté backend). Le tiroir affiche le signataire et la date mais pas l’image. Les autres écarts d’endpoints repérés ne démontrent pas de fonctionnalité manquante.

## Goals
1. Donner aux utilisateurs autorisés un contrôle Liste/Grille cohérent pour les collections administratives pertinentes: Sites, Journal, Espaces, Clients, Devis/Facturation, Registre, Propositions et Sécurité/Sessions.
2. Préserver toutes les recherches, filtres, tris, paginations, actions et autorisations existants dans les deux modes.
3. Présenter les compteurs de fiche comme données MGS/VPS, sans libellé Supabase trompeur.
4. Rendre consultable depuis le tiroir de contrat l’image de signature autorisée par le backend, sans URL publique ni appel direct depuis le navigateur vers l’API externe.
5. Retirer les dépendances d’exécution Supabase par étapes vérifiables, en laissant les composants historiques/compatibilité nécessaires jusqu’à coordination.
6. N’autoriser une désactivation effective de Supabase qu’après vérification opérationnelle et restauration sûre de la base et des fichiers.

## Non-goals
- Déplacer le site public ou le centre de contrôle hors de Vercel.
- Supprimer des bases, données, commandes, archives d’import, objets de stockage, historiques ou scripts de migration.
- Réécrire les noms de clés API externes sans recenser tous les consommateurs, ni casser une compatibilité wire maintenue.
- Ajouter des opérations métier qui ne sont pas déjà supportées par les API et leurs contrôles d’accès.
- Transformer Messages en grille ou modifier la sémantique du fil de conversation; l’Activité reste un journal en lecture seule.
- Réaliser une bascule, un arrêt, une suppression ou une rotation de secrets en production dans cette tranche.

## Anti-goals
- Ne pas masquer le mot « Supabase » en prétendant que toute la migration est vérifiée.
- Ne pas créer un contrôle visuel qui n’est pas relié à une opération réelle et autorisée.
- Ne pas élargir les rôles ou permissions pour rendre une action plus pratique.
- Ne pas exposer les pièces signées, jetons ou URLs de stockage via un lien public ou dans les logs.

## Options examinées
### A. Migration progressive avec preuves — retenue
Séparer les améliorations de console des changements de runtime; maintenir les compatibilités temporairement; exiger les preuves de sauvegarde/restauration, builds mobiles et configuration VPS avant toute sortie de Supabase. C’est le meilleur équilibre entre l’objectif « tout depuis la console » et la préservation des données.

### B. Interface seulement
Ajouter Liste/Grille et renommer le libellé, sans corriger le fallback runtime ni préparer les preuves VPS. C’est moins risqué à court terme mais ne satisfait pas l’indépendance technique demandée.

### C. Retrait immédiat de toutes les références
Renommer les contrats, supprimer les fallbacks/scripts/archives et désactiver Supabase en un lot. Rejetée: des consommateurs externes sont inconnus, des URLs/jetons historiques subsistent, les builds mobiles et sauvegardes restaurables ne sont pas prouvés.

## Design retenu

### Présentation des collections
- Ajouter un contrôle accessible « Liste / Grille » sur les collections incluses, sans réutiliser le mot « Vue » déjà employé comme filtre de statut Sites.
- Liste reste la forme compacte (tableau/lignes); Grille reprend les cartes. Préserver l’ordre, la recherche, les filtres, la pagination et les actions, sans modifier la source des données.
- Garder le rendu actuel comme mode initial pour chaque écran; le choix est temporaire à l’écran (pas de nouvelle persistance ni de réglage global dans cette tranche).
- Garder Messages, formulaires/écrans de détail et tableaux de bord hors du sélecteur. Journal reste lecture seule.
- Conserver les adaptations mobile/accessibilité existantes; boutons avec état sélectionné annoncé aux technologies d’assistance.

### Capacités administratives
- Faire un rapprochement API ↔ console à partir des audits: ne considérer comme lacune que les opérations backend confirmées et sans chemin UI alternatif.
- Pour l’image de signature du contrat, créer un relais same-origin protégé et l’afficher dans le tiroir uniquement à l’utilisateur autorisé; appeler l’endpoint MGS déjà protégé par `agency.view`, préserver son journal d’audit. Ne pas enregistrer ou redistribuer l’image. Si le format exact ou le chemin d’authentification n’est pas compatible avec le relais standard, laisser la fonctionnalité bloquée et documenter le prérequis plutôt que contourner l’autorisation.

### Suppression graduelle de Supabase
1. Remplacer le label de fiche par « Données MGS »/un libellé équivalent, sans toucher à la clé wire `supabase` dans cette étape.
2. Remplacer l’usage de `SUPABASE_SERVICE_ROLE_KEY` dans la signature du cookie par `MGS_ACTIVITE_SECRET`; recenser les appels/tests et protéger la compatibilité des sessions avant de supprimer l’ancien fallback.
3. Classer les conversions d’anciennes URLs et les jetons fournisseurs chiffrés; ne pas les supprimer ou réécrire sans plan de données/migration, tests et compatibilité.
4. Laisser Supabase disponible mais sans dépendance de trafic une fois les consommateurs validés. Avant extinction: vérifier builds/configuration distribués, stockage réellement utilisé, copies indépendantes chiffrées et restauration isolée concordante DB+fichiers, puis une période d’observation et un retour arrière sans perte.
5. L’extinction ou suppression du projet Supabase est un chantier ultérieur, exigeant une autorisation séparée et un runbook corrigé; cette tranche ne la réalise pas.

## Contraintes et preuve
- Aucun changement des données métier, migration destructive, arrêt de service ou déploiement sans validation et preuve explicite.
- Les appels admin restent same-origin; pas de secrets côté navigateur. Toute donnée de signature reste derrière les mêmes permissions et traces d’audit.
- S’appuyer sur les composants, styles, types et tests existants; ne pas ajouter de dépendance.
- Vérification finale ciblée puis générale: tests UI ciblés, tests du relais et autorisation/audit, `npm run lint`, `npx tsc --noEmit`, `npm run migrations:verifier`. Aucune vérification live de production n’est prétendue par ces contrôles.

## Décisions confirmées
- Approche A progressive retenue; Vercel reste l’hébergeur des interfaces.
- Inclure l’image de signature dans cette tranche, uniquement derrière `agency.view` et l’audit existant; aucun élargissement de permission.

## Décision reportée
- L’extinction éventuelle de Supabase sera proposée séparément après les preuves VPS; aucune décision d’arrêt n’est incluse ici.
