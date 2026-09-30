-- L'agence est commune, le catalogue ne l'est plus.
--
-- Pourquoi ce fichier existe
-- -------------------------
-- L'etat constate par requete SQL avant ce fichier :
--
--   * public.agency_settings : SINGULON global, une seule ligne, une seule
--     agence pour tous les sites. Aucune colonne de tenant_id.
--   * public.agency_offers   : GLOBAL, aucune colonne de tenant_id.
--   * public.billing_plans   : GLOBAL, aucune colonne de tenant_id.
--   * public.agency_services : tenant_id NOT NULL REFERENCES tenants.
--   * public.agency_requests : tenant_id NOT NULL REFERENCES tenants.
--
-- Une seule table cloisonnait donc l'ensemble de l'offre. C'est exactement
-- l'inverse du modele voulu : l'agence est une seule structure qui vend a
-- toutes les boutiques, et c'est le catalogue des prestations qui doit
-- pouvoir dire « celle-ci est reservee a ce client-la ». Concretement, il
-- fallait aujourd'hui dupliquer une prestation pour chaque espace, les
-- listes divergeaient, et rien n'empechait deux agents de creer la meme
-- prestation pour deux boutiques -- donc de la facturer deux fois.
--
-- Ce que fait cette migration, dans l'ordre :
--
--   1. public.agency_services.tenant_id devient NULLABLE. NULL = prestation
--      proposee a tous les espaces. Renseignee = prestation reservee a un
--      espace precis. C'est la bascule qui rend l'agence commune sans
--      interdire le cas particulier.
--   2. L'unicite sur (tenant_id, code) est completee par un index unique
--      PARTIEL, parce que Postgres ne considere pas deux NULL comme egaux :
--      sans lui, deux prestations communes pourraient porter le meme code.
--   3. public.agency_services.billing_plan_id relie une prestation payante a
--      l'abonnement qui la couvre.
--   4. public.agency_requests.recopie le libelle et le code de la prestation
--      au moment de la demande, par trigger, parce que service_id est en
--      ON DELETE SET NULL.
--   5. public.agency_settings recoit la configuration du bouton flottant.
--
-- Ce que ce fichier ne fait pas, deliberement :
--
--   * public.agency_requests.tenant_id reste NOT NULL. Une demande appartient
--     a l'espace qui l'a faite, c'est correct et c'est le seul cloisonnement
--     qui doit rester.
--   * Aucune donnee n'est modifiee, aucune ligne n'est inseree, aucune ligne
--     n'est supprimee.
--   * Aucune politique RLS n'est creee ni modifiee, aucun privilege d'une
--     autre table n'est touche.

-- ----------------------------------------------------------------------------
-- 1. Les prestations sont communes par defaut
-- ----------------------------------------------------------------------------
-- `agency_services.tenant_id` passe de NOT NULL a nullable. La colonne et la
-- cle etrangere sont conservees telles quelles : seule la contrainte de
-- nullite saute.
--
-- Le ON DELETE CASCADE de la cle etrangere est garde tel quel, et il garde
-- le bon sens dans les deux sens : supprimer un espace supprime les
-- prestations qui lui etaient reservees (elles n'existaient que pour lui),
-- et ne touche pas aux prestations communes, qui appartiennent a l'agence.
--
-- Pourquoi nullable plutot qu'une colonne `portee` en plus (`commune` /
-- `espace`) : un booleen en plus n'aurait pas empeche de laisser
-- `tenant_id` renseignee sur une prestation « commune », donc de la
-- supprimer avec le mauvais espace. Une seule colonne ne peut pas mentir.
alter table public.agency_services
  alter column tenant_id drop not null;

comment on column public.agency_services.tenant_id is
  'Espace reserve, NULL si la prestation est proposee a TOUS les espaces. NULL est le cas general, pas une exception : une prestation renseignee est une reserve faite pour un client precis, et le catalogue de l''agence se lit comme « les communes, plus celles de mon espace ». La colonne reste NOT NULL dans public.agency_requests : une demande, elle, appartient toujours a l''espace qui l''a faite.';

-- ----------------------------------------------------------------------------
-- 2. Unicite du code : le piege des NULL
--
-- La contrainte existante `agency_service_code_unique UNIQUE (tenant_id, code)`
-- devient silencieusement inutile pour les prestations communes. En SQL, la
-- comparaison `NULL = NULL` vaut NULL, pas vrai : l'index n'enregistre pas ces
-- paires comme egales et les considere comme distinctes. Concretement, avec
-- `tenant_id` nullable et sans rien de plus, l'agent peut creer cent fois
-- `flyers-essentiels` en prestation commune, et le catalogue en affiche cent.
--
-- C'est un piege reel, pas theorique : aucune erreur n'est levee, et rien dans
-- les ecrans ne signale la duplication.
--
-- L'index unique partiel ci-dessous ferme la porte. Il ne porte que sur les
-- lignes `tenant_id is null`, donc il ne touche pas au comportement des
-- prestations reservees, et il ne peut pas interdire a un espace de creer sa
-- propre version d'un code deja pris par une prestation commune : c'est
-- volontaire, une reserve a un client peut rebaptiser ce que l'agence propose
-- par defaut. En revanche, deux prestations communes ne peuvent pas porter le
-- meme code, parce que le code est ce par quoi on les designe dans l'API et
-- dans les URL : un code ambigu n'est plus adressable.
-- ----------------------------------------------------------------------------
create unique index if not exists agency_services_code_commun_unique
  on public.agency_services (code)
  where tenant_id is null;

comment on index public.agency_services_code_commun_unique is
  'Unicite des codes pour les prestations communes (tenant_id is null). Necessaire parce que la contrainte UNIQUE (tenant_id, code) ne voit pas les NULL comme egaux : sans cet index partiel, deux prestations communes pourraient partager le meme code, sans la moindre erreur. Partiel sur tenant_id is null : les codes des prestations reservees a un espace restent geres par agency_service_code_unique.';

-- ----------------------------------------------------------------------------
-- 3. La prestation payante et l'abonnement qui la couvre
--
-- Renseignee, la prestation est incluse dans l'abonnement : le client actif de
-- ce plan l'a sans la payer en plus. Non renseignee, elle se facture seule.
--
-- ON DELETE SET NULL, et non CASCADE : retirer une offre du catalogue ne doit
-- pas supprimer une prestation, ni rompre les demandes qui y renvoient. La
-- prestation redevient simplement une prestation payante ordinaire, ce qui
-- est un etat coherent et comprehensible, alors qu'une suppression en cascade
-- ferait disparaitre silencieusement du catalogue une prestation demandee.
-- ----------------------------------------------------------------------------
alter table public.agency_services
  add column if not exists billing_plan_id uuid
    references public.billing_plans (id) on delete set null;

comment on column public.agency_services.billing_plan_id is
  'Abonnement qui couvre cette prestation : si elle est renseignee, le client actif de ce plan la recoit sans facturation separee. NULL = prestation facturable seule. ON DELETE SET NULL : retirer une offre du catalogue laisse la prestation en place, elle cesse seulement d''etre couverte.';

-- Regle de coherence : seules les prestations payantes peuvent etre couvertes
-- par un abonnement.
--
-- Pourquoi : « performance incluse dans l'offre Essentiel » n'a de sens que si
-- la prestation a un prix. Marquer une prestation gratuite comme couverte
-- rendrait la colonne sans effet -- elle est deja gratuite pour tout le monde,
-- abonne ou non -- et surtout ambigue a la lecture : deux codes d'acces
-- differents pour un seul etat de fait. Le risque n'est pas financier, il est
-- documentary : on ne sait plus, en relisant la base dans un an, si la
-- gratuite vient de la prestation ou de l'abonnement.
--
-- Cette regle ne remplace pas agency_service_prix_coherent, qui traite
-- l'autre face (le prix d'une prestation). Les deux sont independantes et
-- doivent passer ensemble.
alter table public.agency_services
  add constraint agency_service_plan_payant
  check (billing_plan_id is null or not is_free);

comment on constraint agency_service_plan_payant on public.agency_services is
  'Seule une prestation payante peut etre couverte par un abonnement. Sans cette regle, une prestation gratuite pourrait porter un billing_plan_id : la colonne deviendrait sans effet (elle est deja gratuite pour tous) et double avec le gratuit la cause reelle de la gratuite. Contournement : la distinction gratuit-par-nature / gratuit-par-abonnement disparait, et aucun rapport ne peut plus dire pourquoi une prestation ne se facture pas.';

-- PostgreSQL ne cree aucun index sur une colonne referencee par une cle
-- etrangere, et celle-ci est justement lue a chaque affichage du catalogue
-- (« inclus dans votre abonnement »).
create index if not exists agency_services_billing_plan_id_idx
  on public.agency_services (billing_plan_id);

comment on index public.agency_services_billing_plan_id_idx is
  'Jointure catalogue -> abonnement, faite sur chaque ligne affichee. Sans elle, chaque liste de prestations balaierait toute la table pour aller chercher le nom de l''offre.';

-- ----------------------------------------------------------------------------
-- 4. La demande retient le libelle de la prestation, au moment de la demande
--
-- `agency_requests.service_id` est en ON DELETE SET NULL (migration
-- 202609290015, choix assume : une demande est une piece comptable, elle
-- survit a la sortie de sa prestation du catalogue). Ce choix a une
-- consequence qu'il faut corriger ici, sinon il devient un trou visible par le
-- client : quand l'agent retire une prestation du catalogue, toutes les
-- demandes passees perdent leur service_id, et l'historique affiche «
-- prestation inconnue » pour des demandes que le client a bien fait passer.
--
-- Un historique qui perd son libelle n'est plus un historique : on ne peut
-- plus repondre a la question a laquelle il sert, « qu'a demande ce client
-- le 12 mars ».
--
-- Ces deux colonnes sont donc la recopie, figee, du libelle et du code au
-- moment de la demande. Elles ne sont pas denormalisees pour gagner du temps :
-- elles portent une information que la ligne d'origine n'a plus.
-- ----------------------------------------------------------------------------
alter table public.agency_requests
  add column if not exists service_libelle text;

alter table public.agency_requests
  add column if not exists service_code text;

comment on column public.agency_requests.service_libelle is
  'Libelle de la prestation, recopie au moment de la demande par le trigger agency_demandes_recopie_service. C''est cette colonne qui alimente l''affichage, et non le lien vers public.agency_services : ce lien est en ON DELETE SET NULL, donc une prestation retiree du catalogue laisserait l''historique sans libelle. Valeur figee : elle dit ce que le client a demande ce jour-la, pas ce que la prestation est devenue depuis.';

comment on column public.agency_requests.service_code is
  'Code de la prestation, recopie au meme moment et pour la meme raison que service_libelle. Sert aux rapprochements et a la recherche, y compris sur les demandes orphelines de leur service_id.';

-- Garde-fou sur la recopie.
--
-- Le trigger garantit un libelle correct a l'INSERT, mais rien n'interdit un
-- UPDATE ulterieur qui mettrait service_libelle a blanc ou service_code a
-- n'importe quoi : on retrouverait exactement le trou qu'on vient de combler,
-- obtenu par un autre chemin. Les bornes reprennent celles de la source
-- (agency_services.title : 3 a 160 caracteres, agency_service_code_format :
-- minuscules, chiffres, tiret et souligne, commencant par un alphanumerique).
--
-- NULL reste admis partout : une demande sans service_id n'a pas de libelle a
-- recopier, et c'est un etat normal (demande libre, ou arrivee avant que la
-- prestation ne soit choisie).
alter table public.agency_requests
  add constraint agency_demande_libelle_service
  check (
    (service_libelle is null or char_length(btrim(service_libelle)) between 3 and 160)
    and (service_code is null or service_code ~ '^[a-z0-9][a-z0-9_-]*$')
  );

comment on constraint agency_demande_libelle_service on public.agency_requests is
  'La recopie ne peut pas etre vide ni hors format. Le trigger la remplit correctement a l''insertion, mais un UPDATE posterieur pourrait la vider sans que rien ne le signale, et l''historique reperait le trou qu''elle vient de combler. Contournement : « prestation inconnue » de retour, cette fois par un UPDATE et non par une suppression.';

-- ----------------------------------------------------------------------------
-- 5. La recopie, par trigger et non a la charge de l'appelant
--
-- L'appelant cree la demande, il ne fournit pas le libelle. Confier cela au
-- code appelant serait une faute qui ne se voit pas : la colonne reste
-- silencieusement NULL, la demande s'affiche, le suivi s'ecrit, et personne
-- ne remarque que l'historique a perdu son libelle. Le defaut d'un oubli
-- silencieux est qu'il ne se rattrape pas tout seul.
--
-- Le trigger est BEFORE INSERT : la recopie fait partie de la ligne des sa
-- creation, donc `returning *` la renvoie deja renseignee et tout ce qui
-- touche la ligne ensuite la voit.
--
-- Le trigger est imperatif et non conditionnel : si service_id est renseigne,
-- la recopie vient du catalogue, meme si l'appelant a passe autre chose ; si
-- service_id est NULL, la recopie est vide. Un libelle saisi a la main pour
-- une demande sans prestation n'aurait aucun fait auquel se rapporter, et il
-- deviendrait la seule trace de ce que le client a cru demander.
--
-- SECURITY DEFINER et search_path vide, comme le trigger d'ouverture du suivi
-- pose en 202609290015 : la fonction lit une table de catalogue sans que
-- l'appelant ait besoin d'aucun droit dessus, et son nom de schema n'est pas
-- resolu par le search_path de l'appelant.
-- ----------------------------------------------------------------------------
create or replace function public.agency_demande_recopie_service()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_libelle text;
  v_code text;
begin
  if new.service_id is not null then
    select s.title, s.code
      into v_libelle, v_code
      from public.agency_services s
     where s.id = new.service_id;

    new.service_libelle := v_libelle;
    new.service_code := v_code;
  else
    new.service_libelle := null;
    new.service_code := null;
  end if;

  return new;
end;
$$;

comment on function public.agency_demande_recopie_service() is
  'Recopie le libelle et le code de la prestation dans la demande, au moment de l''insertion. Volontairement non conditionnel : la recopie vient du catalogue quand service_id est renseigne, et elle est vide sinon. On ne fait pas confiance a l''appelant pour une donnee dont l''absence se verrait seulement a l''affichage, dans un historique, des mois plus tard.';

revoke all on function public.agency_demande_recopie_service() from public, anon, authenticated;

drop trigger if exists agency_demandes_recopie_service on public.agency_requests;
create trigger agency_demandes_recopie_service
  before insert on public.agency_requests
  for each row execute function public.agency_demande_recopie_service();

comment on trigger agency_demandes_recopie_service on public.agency_requests is
  'Remplit service_libelle et service_code a chaque creation de demande. Aucune ecriture ulterieure ne les touche : la recopie est une photo, pas un reflet du catalogue.';

-- ----------------------------------------------------------------------------
-- 6. Le bouton flottant, reglage de l'agence
--
-- Le bouton flottant est unique pour toute l'agence, comme son nom l'indique :
-- il est regle dans agency_settings, qui est le SINGULON global, et non dans
-- une table par espace. Deuxboutons sur un ecran de boutique ne sont pas
-- « deux personnalisations », c'est un bug.
--
-- Les colonnes sont ajoutees avant les contraintes, volontairement : la ligne
-- de parametrage existe deja, et une contrainte ajoutee dans le meme ordre
-- que les colonnes serait validee contre elle. D'ou la valeur par defaut du
-- libelle, qui n'est pas une question de gout mais une necessite de
-- fonctionnement -- sans elle, la ligne existante violerait la regle
-- « libelle non vide quand le bouton est actif » et la migration echouerait.
-- ----------------------------------------------------------------------------
alter table public.agency_settings
  add column if not exists bouton_flottant_actif boolean not null default true;

alter table public.agency_settings
  add column if not exists bouton_flottant_libelle text default 'Nous contacter';

alter table public.agency_settings
  add column if not exists bouton_flottant_message text;

alter table public.agency_settings
  add column if not exists bouton_flottant_position text not null default 'bas_droite';

alter table public.agency_settings
  add column if not exists bouton_flottant_urgence text not null default 'neutre';

comment on column public.agency_settings.bouton_flottant_actif is
  'Bouton flottant visible sur les sites clients. Global : il appartient a l''agence, pas a un espace. Desactive, les quatre autres colonnes restent en base et n''ont plus d''effet, pour que le reglage soit reversible sans le ressaisir.';

comment on column public.agency_settings.bouton_flottant_libelle is
  'Texte du bouton. Non vide des que le bouton est actif (voir agency_settings_bouton_flottant_libelle) : c''est le seul texte que le lecteur d''ecran restitue, un bouton sans nom est un bouton que personne ne peut atteindre. Valeur par defaut « Nous contacter » : la ligne de parametrage existe deja a la creation de la colonne, et une valeur vide la ferait echouer sur sa propre contrainte.';

comment on column public.agency_settings.bouton_flottant_message is
  'Message affiche dans la bulle de premier contact, avant toute saisie. Facultatif : le libelle du bouton suffit a ouvrir la conversation.';

comment on column public.agency_settings.bouton_flottant_position is
  'Coin de l''ecran ou se pose le bouton. Deux positions seulement, parce que les autres coins recouvrent la navigation mobile et les formularaires, et que ce sont les seules que l''interface sait placer.';

comment on column public.agency_settings.bouton_flottant_urgence is
  'Traitement visuel du bouton. « neutre » pour un contact ordinaire, « marque » pour ce qui doit se voir avant tout le reste de la page. Deux valeurs : au-dela, ce n''est plus un bouton flottant mais une banniere, qui releve d''autre chose.';

-- Libelle obligatoire des que le bouton est actif.
--
-- `nullif(btrim(...), '')` traite les deux cas d'un coup : la chaine vide et
-- la chaine de spaces. NULL est refuse lui aussi, volontairement : un libelle
-- NULL est exactement « un bouton sans nom », la situation que la regle
-- interdit. Le `not bouton_flottant_actif or ...` rend la regle dormante quand
-- le bouton est desactive, pour qu'on puisse couper l'affichage sans avoir a
-- effacer son texte.
--
-- Cout du contournement : un bouton flottant sans nom, ni au doigt ni au
-- lecteur d'ecran. Visuellement, une pastille sans texte ; pour un internaute
-- au clavier ou au vocal, un element inatteignable et muet, que rien dans la
-- base ne signale. Le client ne voit pas ce que l'agent a cru configurer.
alter table public.agency_settings
  add constraint agency_settings_bouton_flottant_libelle
  check (
    not bouton_flottant_actif
    or nullif(btrim(bouton_flottant_libelle), '') is not null
  );

comment on constraint agency_settings_bouton_flottant_libelle on public.agency_settings is
  'Un bouton flottant actif porte toujours un libelle non vide, NULL compris. Un libelle vide ou fait de spaces produirait un element sans nom, invisible a l''oeil et inatteignable au lecteur d''ecran. Contournement : la panne est invisible du cote client, elle ne se voit que du cote accessibilite, et encore seulement si quelqu''une la cherche.';

alter table public.agency_settings
  add constraint agency_settings_bouton_flottant_position
  check (bouton_flottant_position in ('bas_droite', 'bas_gauche'));

comment on constraint agency_settings_bouton_flottant_position on public.agency_settings is
  'Vocabulaire ferme des positions de bouton, en snake_case comme le reste des colonnes reglees de ce projet. Sans liste fermee, une faute de frappe (« bas-droite », « BAS_DROITE ») ne se verrait pas : l''ecran appliquerait un placement par defaut, silencieusement different de celui demande, et l''agent croirait avoir regle autre chose. Contournement : un placement affiche n''est jamais celui demande, et rien ne signale l''ecart.';

alter table public.agency_settings
  add constraint agency_settings_bouton_flottant_urgence
  check (bouton_flottant_urgence in ('neutre', 'marque'));

comment on constraint agency_settings_bouton_flottant_urgence on public.agency_settings is
  'Meme raison que la position : deux niveaux d''urgence, pas une palette libre. « marque » doit rester rare et signifier quelque chose ; un vocabulaire ouvert le rendrait indifferent, et l''option d''urgence disparaitrait de fait. Contournement : tous les boutons finissent par se ressembler, et l''urgence cesse d''informer.';

-- Bornes de longueur, hors de la regle metier.
--
-- Un libelle qui deborde et un message de plusieurs pages sont acceptables
-- pour la base -- c'est l'interface qui tronque -- mais ils rendent un ecran
-- illisible et, pour le message, un copier-coller du pave entier dans une
-- messagerie. 60 caracteres suffisent a un bouton, 1000 a une bulle de
-- premier contact.
alter table public.agency_settings
  add constraint agency_settings_bouton_flottant_tailles
  check (
    (bouton_flottant_libelle is null or char_length(bouton_flottant_libelle) <= 60)
    and (bouton_flottant_message is null or char_length(bouton_flottant_message) <= 1000)
  );

comment on constraint agency_settings_bouton_flottant_tailles on public.agency_settings is
  'Longueur maximale du libelle (60) et du message (1000). Ce n''est pas une regle de fond mais une garde de saisie : au-dela, le bouton deborde de son conteneur et la bulle pousse le contenu de la page. Contournement : un ecran dechire par un reglage, et un message trop long colle dans une messagerie.';

-- ----------------------------------------------------------------------------
-- 7. agency_settings reste un SINGULON
--
-- Verifie sur la base, pas presume : la table porte
--
--   PRIMARY KEY (id)          sur une colonne boolean
--   CHECK (id)                impose id = true
--
-- Ces deux la-dessous ensemble ferment la porte a une deuxieme ligne : le
-- CHECK refuse id = false, et la cle primaire refuse un second id = true. Il
-- ne peut donc y avoir qu'une seule ligne, et cette garantie ne depend d'aucune
-- des colonnes ajoutees par cette migration. Elle existe deja, on ne pose donc
-- pas de contrainte identique : un deuxieme mecanisme sur une table d'une
-- ligne n'ajouterait que de la confusion sur ce qui garantit quoi.
--
-- Ce que la garantie ne couvre pas, et qu'il faut savoir : elle porte sur « au
-- plus une ligne », pas sur « exactement une ligne ». Une suppression de la
-- ligne de parametrage laisserait l'affichage sans nom d'agence, sans
-- coordonnees, et les valeurs par defaut de ce fichier s'appliqueraient
-- silencieusement. Une contrainte ne peut pas empecher une suppression ; seul
-- un trigger le pourrait, et ce serait une autre politique que celle du
-- projet, ou les lignes de reglage se remplacent par INSERT ... ON CONFLICT
-- plutot que par verrouillage.
-- ----------------------------------------------------------------------------
comment on table public.agency_settings is
  'Parametrage unique de l''agence, pour tous les espaces clients : une seule agence, donc une seule ligne. Le SINGULON est structurel -- colonne boolean, PRIMARY KEY (id) et CHECK (id) -- et survit a toutes les colonnes ajoutees par la suite. Les coordonnees comme le bouton flottant sont globaux, ce n''est pas une exception : c''est l''offre de l''agence elle-meme.';

-- ----------------------------------------------------------------------------
-- 8. Fermeture de l'acces direct aux tables touchees
--
-- Revoques explicites, sans heritage et sans s'appuyer sur la RLS. Les trois
-- tables touchees ici (agency_services, agency_requests, agency_settings)
-- sont deja en RLS, verifie sur la base, et aucune politique n'est ni ajoutee
-- ni modifiee : les seules entrees possibles restent les routes API, qui
-- utilisent la cle service_role.
--
-- `agency_request_events` n'est pas touche par cette migration et conserve
-- ses droits d'origine.
-- ----------------------------------------------------------------------------
revoke all on public.agency_services from anon, authenticated;
revoke all on public.agency_requests from anon, authenticated;
revoke all on public.agency_settings from anon, authenticated;

grant select, insert, update, delete on public.agency_services to service_role;
grant select, insert, update, delete on public.agency_requests to service_role;
-- Sur le SINGULON, INSERT reste utile : c'est par INSERT ... ON CONFLICT que
-- la ligne se (re)cree, comme la ligne de depart de 202609280006.
grant select, insert, update, delete on public.agency_settings to service_role;
