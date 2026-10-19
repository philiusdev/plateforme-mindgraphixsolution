-- Les briefs envoyes depuis la vitrine (dialogue en trois etapes, envoi
-- WhatsApp) n'ont pas d'e-mail : le parcours ne le demande pas, le telephone
-- et WhatsApp suffisent a repondre. L'e-mail devient donc facultatif a
-- l'entree du systeme :
--
--   * `public.leads` est la table d'arrivee des demandes du formulaire ;
--   * `public.agency_requests.requester_email` recoit la recopie faite par
--     `transferer_lead_vers_agence` (migration 202610170001), qui insere
--     `lower(btrim(v_lead.email))` — NULL desormais possible.
--
-- Les checks de forme sont conservees : une regex evaluee sur NULL vaut NULL,
-- et un CHECK ne rejette que les valeurs false. Un e-mail fourni reste valide
-- s'il est bien forme ; un e-mail absent reste accepte.
--
-- L'admin des demandes et l'agence affichent deja « email non indique » quand
-- la valeur est vide (components/admin-agency-requests.tsx) : aucun ecran ne
-- suppose une adresse presente.

alter table public.leads alter column email drop not null;
alter table public.agency_requests alter column requester_email drop not null;
