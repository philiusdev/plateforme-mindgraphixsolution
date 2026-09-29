# Plateforme MindGraphixSolution

Back-office central. Les routes `/api/v1/*` exigent `X-Site-Key` et `Authorization: Bearer ...`; le secret de service reste côté serveur.

## Première connexion Supabase

Le backend commun est le projet Supabase `cfzkeffycmwcigznmjgj` (« MindGraphix - Backend commun »), situé dans l’organisation `mindgraphix`. Le schéma de gestion MGS, le registre RLS des tenants et les schémas isolés `royal_shop` et `faso_mode` sont appliqués et exposés au Data API.

La migration Royal Shop contient 26 villes, 155 quartiers, 5 catégories et 3 réglages. Elle ne contient aucun profil, produit, transporteur, commande, compte Auth ni fichier Storage provenant de l’ancien projet.

Le schéma Faso Mode reprend les 16 tables, 33 politiques RLS, fonctions et publications Realtime de la base active. Le snapshot importé contient 10 comptes Auth et leurs identités, 10 profils, 6 produits, 4 commandes, 6 articles de commande, 32 paniers, 52 messages, 15 notifications, 10 écritures comptables, 9 lignes de stock, 16 mouvements de stock et 1 réglage de boutique. Les 39 fichiers Storage ont été copiés dans les buckets préfixés `faso-*`; les liens d’images et les six liens privés de preuve/chat ont été réécrits.

Les mots de passe hachés, jetons de confirmation/récupération et sessions Auth n’ont pas été copiés. Les clients devront se reconnecter par le parcours OTP; les identifiants et UUID utilisateur sont conservés. Les comptes Auth issus de Google gardent leur identité, mais l’application Faso Mode utilise actuellement la connexion OTP email/WhatsApp. Google OAuth est toujours désactivé dans le backend commun : la vérification de `/auth/v1/settings` indique que le fournisseur Google n’est pas activé. L’API Supabase source ne fournit qu’une empreinte, pas le vrai secret client réutilisable. Le callback à autoriser dans Google Cloud est `https://cfzkeffycmwcigznmjgj.supabase.co/auth/v1/callback`.

Les dépôts de la plateforme et du site vitrine sont privés sur `philiusdev`. La plateforme (`https://plateforme-mindgraphixsolution.vercel.app`) et le site vitrine (`https://site-vitrine-mindgraphixsolution.vercel.app`) sont déployés sur Vercel et reliés à GitHub. Les demandes de devis du site vitrine sont transmises à la plateforme. Le connecteur MGS de Faso Mode est déployé sur son projet Supabase source et les API de facturation, d’annonces et de présence répondent pour les deux sites.

Le tableau de bord `/` est réservé à l’adresse définie par `MGS_ADMIN_EMAIL`, avec authentification email Supabase. Il permet de consulter l’état des sites et l’activité des boutiques, suspendre/réactiver un tenant, renommer un site, gérer les devis et tickets, et publier/supprimer des annonces. Les abonnements et factures ne sont pas encore modélisés; les commandes et produits restent administrés dans les tableaux de bord dédiés des boutiques. Ajouter `https://plateforme-mindgraphixsolution.vercel.app` aux URL de redirection autorisées de Supabase Auth pour recevoir les liens de connexion sur le tableau de bord.

Le cutover des boutiques vers le backend commun est distinct du déploiement de MGS. Faso Mode continue d’utiliser son projet source actif; Royal Shop reste en pause sur son projet source. Ne basculez pas les variables Vercel ni les versions mobiles tant que la synchronisation finale des données, l’authentification OTP, les fonctions Edge requises et les parcours Storage/RLS n’ont pas été validés.

Depuis la migration `202609290012`, l’état en ligne d’une boutique n’est plus stocké : il se dérive de `public.sites.last_seen_at`, que `lib/site-auth.ts` rafraîchit à chaque requête boutique authentifiée, quelle que soit la route. Une requête acceptée prouve que la boutique répond. La fenêtre de 90 minutes est écrite une seule fois, dans `lib/site-presence.ts`, et partagée par le tableau de bord et la sonde `/api/health` : les deux ne peuvent plus se contredire. La route `/api/v1/heartbeat` est conservée pour la compatibilité avec les clients existants, mais n’est plus nécessaire à la présence et ne sert plus qu’à déclarer `template_version`.

Les migrations versionnées dans `supabase/migrations` décrivent le socle MGS, les deux tenants, le schéma Royal Shop, les droits `service_role` de Royal et le baseline Faso Mode. Configurez `.env.local` depuis `.env.example` avec les identifiants du backend commun avant d’exécuter les commandes locales.

La préparation locale des clients ne constitue pas encore une bascule de production. Royal Shop reste configuré pour l’ancien projet et son projet source est en pause; Faso Mode reste configuré pour son projet d’origine, qui est toujours actif. Ne changez pas leurs URL, clés, schémas ou secrets Edge avant les vérifications d’accès inter-tenant, d’Auth, de Storage, de Realtime et du connecteur MGS.

Les identifiants MGS de Faso Mode et Royal Shop ont déjà été créés. Le script ci-dessous sert à les renouveler volontairement : il révoque les anciens secrets après rotation.

```sh
npm run site:credential -- "Faso Mode"
npm run site:credential -- "Royal Shop"
```

Chaque commande affiche une clé publique de site et un secret aléatoire une seule fois. La base ne conserve que le hash SHA-256 du secret. Copiez ces identifiants dans les secrets serveur/Edge Functions du projet client correspondant, jamais dans son code navigateur.

Ne liez pas les migrations du backend commun aux projets source `gprjiaoawnhihtxgdepy` (Faso Mode) ou `dowjkoowwocwvmqiowrm` (Royal Shop). Les migrations `202609280003_royal_shop_schema.sql`, `202609280004_royal_shop_service_role_privileges.sql` et `202609280005_faso_mode_schema.sql` sont destinées uniquement au backend commun `cfzkeffycmwcigznmjgj`.
