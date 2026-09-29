-- Presence des sites : une seule source de verite.
--
-- Le tableau de bord et la sonde /api/health calculent deja l'etat en ligne a
-- partir de `public.sites.last_seen_at`. Ce qui manquait etait l'ecriture :
-- `last_seen_at` n'etait rafraichi que par le heartbeat, que les boutiques
-- n'appellent pas. La base voyait pourtant des appels recents dans
-- `api_request_log`, et les deux sites etaient affiches hors ligne.
--
-- L'ecriture est desormais faite par `lib/site-auth.ts` (route.ts :
-- `authenticateSite`), c'est-a-dire par toute requete site authentifiee : une
-- requete reussie prouve que la boutique repond. Cette migration ne touche
-- qu'a la lecture, pour supprimer l'etat duplique.

-- ----------------------------------------------------------------------------
-- Etat duplique
--
-- `health_status` ne pouvait que mentir. Elle valait 'en_ligne' en permanence,
-- alors que le tableau de bord affichait a cote un `online` calcule a false :
-- deux verites opposees pour la meme boutique, dont une forcement fausse. Elle
-- n'etait pas non plus maintenue par le code qui calcule l'etat, seulement
-- par le heartbeat.
--
-- On la supprime plutot que de la transformer en colonne generee : une colonne
-- generee devrait figer la duree de fraicheur dans le schema, alors que cette
-- duree doit rester une decision applicative partagee (fenetre unique dans
-- `lib/site-presence.ts`). La stocker recreerait une deuxieme source a
-- maintenir. L'etat se derive, a chaque lecture, de la seule donnee qui
-- compte.
-- ----------------------------------------------------------------------------
alter table public.sites drop column if exists health_status;

comment on column public.sites.last_seen_at is
  'Dernier appel boutique authentifie avec succes. Rafraichi par lib/site-auth.ts sur toutes les routes /api/v1/*. L''etat en ligne se derive de cette colonne avec la fenetre de lib/site-presence.ts : aucune colonne d''etat ne doit etre reintroduite, elle contredirait ce calcul.';

-- ----------------------------------------------------------------------------
-- Fermeture des tables de presence
--
-- `sites`, `site_credentials` et `api_request_log` ont ete creees avant la
-- correction des privileges par defaut du schema `public` (migration
-- 202609290010), qui ne s'applique qu'aux objets crees ensuite : elles
-- conservaient un droit complet pour `anon` et `authenticated`. Seules les
-- politiques RLS les protegeaient, et aucune n'existe sur ces trois tables.
--
-- On retire explicitement ces droits plutot que de compter sur une RLS sans
-- politique. Aucune donnee n'est supprimee : toutes les lectures et ecritures
-- passent par les routes API, qui utilisent la cle `service_role`.
-- ----------------------------------------------------------------------------
alter table public.sites enable row level security;
alter table public.site_credentials enable row level security;
alter table public.api_request_log enable row level security;

revoke all on public.sites from anon, authenticated;
revoke all on public.site_credentials from anon, authenticated;
revoke all on public.api_request_log from anon, authenticated;
