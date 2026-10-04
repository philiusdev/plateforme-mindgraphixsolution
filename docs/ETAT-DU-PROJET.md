# Où en est le projet

Référence pour savoir ce qui est en place, ce qui ne l'est pas, et où aller
ensuite. Les secrets ne sont pas ici : ils sont dans les secrets GitHub et dans
`.env.local`, jamais dans ce dépôt.

## Ce qui est déployé

| Système | Où | État |
|---|---|---|
| Plateforme MGS | Supabase `cfzkeffycmwcigznmjgj` et Vercel | Migration `202610070010` appliquée et testée ; le déploiement attend cette version et `/api/health` répond `ok`. |
| Site public MGS | `mindgraphixsolution.vercel.app` | Nom demandé; l'alias Vercel doit encore être rattaché au projet. L'ancien hôte `site-vitrine-mindgraphixsolution.vercel.app` reste le domaine actif pendant la transition. |
| Royal Shop | `friperie-app.vercel.app` | Déployé après ajout de la messagerie agence ↔ client ; `/api/health` répond `ok`. |
| MGS Account (Système B) | même projet | tables, RLS, déclencheurs appliqués et testés |
| Espace client | site vitrine, `/espace-client` | **fonctionnel en développement et en production** (SMTP Gmail en place) |
| Connecteur agence (Système A) | dépôt à part | installé dans le template et Royal Shop, contrat à recopier (voir plus bas) |
| Agence commune | même projet, onglet « Mon agence » | identité, bouton flottant, prestations et offres administrables depuis le tableau de bord |
| Design streetwear | site vitrine + cerveau | poussé |
| Console d'administration | onglets « Centre de contrôle » | **refaite pour l'échelle** : tri et pagination sur toutes les listes, recherche globale, journal d'administration, registre des comptes, écritures transactionnelles. Le découpage est dans `components/admin/` et `components/ui/` |

### Migrations, dans l'ordre d'application

| Version | Nom | Rôle |
|---|---|---|
| `202609280001` | `platform_schema` | socle de la plateforme |
| `202609280002` | `shared_tenant_foundation` | ténancy partagée entre boutiques |
| `202609280003` | `royal_shop_schema` | métier Royal Shop |
| `202609280004` | `royal_shop_service_role_privileges` | droits backend Royal Shop |
| `202609280005` | `faso_mode_schema` | métier Faso Mode |
| `202609280006` | `agency_catalog` | catalogue de l'offre agence : `agency_settings`, `agency_offers` |
| `202609290001` | `tenant_scoped_signup` | aiguillage des inscriptions par boutique |
| `202609290002` | `mgs_account_core` | `mgs_profiles`, `mgs_account_stores`, RLS |
| `202609290003` | `mgs_account_stores` | rattachement des commandes |
| `202609290004` | `mgs_account_automatic` | création du compte au moment de la commande |
| `202609290005` | `leads_phone` | téléphone des prospects |
| `202609290006` | `performance_indexes` | index de performance |
| `202609290007` | `platform_admins` | registre des administrateurs de la plateforme |
| `202609290008` | `site_admins` | administrateurs par boutique |
| `202609290010` | `billing` | abonnements et factures |
| `202609290011` | `sonde_et_journaux` | sonde de santé et purge des journaux |
| `202609290012` | `presence_des_sites` | présence dérivée de `last_seen_at` |
| `202609290013` | `disponibilite_des_sites` | fenêtre d'activité partagée |
| `202609290014` | `offre_active` | offres actives |
| `202609290015` | `demandes_prestations_agence` | demandes de prestations |
| `202609290016` | `securiser_tickets` | durcissement des tickets |
| `202609290017` | `agence_commune_et_bouton_flottant` | catalogue commun par tenant, bouton flottant |
| `202610020001` | `admin_entreprise_et_passage_a_l_echelle` | journaux, pagination et mesures de console |
| `202610020002` | `ecritures_atomiques_de_la_console` | création transactionnelle des factures et offres |
| `202610030001` | `renouvellement_des_abonnements` | moteur périodique et route cron |
| `202610030002` | `portail_des_abonnements` | démarrage idempotent d'un forfait et activation après règlement |
| `202610070005` | `clore_demande_apres_refus_devis` | une demande refusée reste clôturée |
| `202610070006` | `offres_abonnement_fcfa_accessibles` | forfaits accessibles à 2 500 et 5 000 F CFA |
| `202610070007` | `tarifer_offres_agence` | tarif et mode de facturation des services mis en avant |
| `202610070008` | `messagerie_agence_atomique` | message et événement enregistrés dans une même transaction |
| `202610070009` | `agence_messages_historique` | autorise les événements de messagerie dans l'historique |
| `202610070010` | `formation_initiale_apres_creation_payee` | une création de site payée ouvre un droit unique de formation initiale sur ce site |

**`202609290009` n'existe pas.** Aucun fichier ne porte ce numéro, et rien dans
l'historique ne dit s'il a été annulé avant livraison ou s'il manque. Il n'a
pas été inventé pour faire disparaître le message : un trou de numération se
commente, il ne se comble pas.

Ce qui est sur le disque se vérifie sans base :

```bash
npm run migrations:verifier
```

Le script échoue si `DERNIERE_MIGRATION_ATTENDUE`, dans
`app/api/health/route.ts`, ne correspond pas à la dernière migration livrée.
Elle vaut maintenant `202610070010`. La migration est appliquée en production
et `/api/health` confirme son alignement après le déploiement.

Ce qui est réellement enregistré dans la base demande la base, et n'a pas été
vérifié ici :

```bash
# depuis le dossier du projet
for f in supabase/migrations/2*.sql; do
  v=$(basename "$f" | cut -d_ -f1)
  printf '%s ' "$v"
  psql "$SUPABASE_DB_URL" -tAc \
    "select count(*) from supabase_migrations.schema_migrations where version='$v'"
done
```

## Ce qui bloque encore

### 1. Aucun domaine n'existe

`mindgraphix.bf` et `mindgraphixsolution.com` renvoient NXDOMAIN. Ce n'est plus
bloquant pour l'espace client, qui tourne désormais sur le SMTP Gmail du
projet, mais cela bloque la sortie propre :

- Resend ne peut pas vérifier le domaine, donc le fournisseur de production
  reste inactif ;
- le site vitrine n'est par ailleurs joignable sur aucun domaine ;
- l'échelle d'envoi reste celle d'un compte Gmail, pas celle d'un service
  d'authentification (voir « Les limites de Gmail » plus bas).

Vérifier après enregistrement du domaine :

```bash
bash scripts/verifier-dns-resend.sh mindgraphix.bf
node scripts/configurer-resend.mjs
```

#### L'envoi d'emails fonctionne, et la cause de l'échec est corrigée

Le SMTP du projet `cfzkeffycmwcigznmjgj` est configuré et il distribue :

| Réglage | Valeur |
|---|---|
| `smtp_host` | `smtp.gmail.com` |
| `smtp_port` | `587` |
| `smtp_user` | `philippefaizsanon@gmail.com` |
| `smtp_admin_email` | `philippefaizsanon@gmail.com` |
| `smtp_sender_name` | `MindGraphix Solution` |
| mot de passe | mot de passe d'application Google, dans les secrets |

**La panne venait de la configuration, pas du code.** Le projet conservait les
paramètres SMTP d'un ancien compte, `fasomodeofficiel@gmail.com`, avec des
identifiants invalides : l'envoi échouait à la source. Le compte courant
utilise un **mot de passe d'application** Google, qui fonctionne.

Deux conséquences à retenir pour que le problème ne revienne pas :

- la valeur du mot de passe d'application n'est **pas reconsultable** depuis
  l'API de gestion du projet. La perdre oblige à en regénérer un chez Google,
  puis à le reprendre dans les secrets ;
- elle ne doit surtout pas être écrite dans un dépôt, ni dans une variable
  versionnée, ni dans un document.

Si l'envoi se remet à échouer un jour, c'est là qu'il faut regarder en premier :
un mot de passe d'application révoqué chez Google casse l'authentification du
projet entier, sans qu'une seule ligne de code ait changé.

Vérifications faites depuis cette configuration :

| Vérification | Résultat |
|---|---|
| `POST /auth/v1/signup` vers une adresse livrable | `200`, compte créé, aucune erreur |
| `POST /auth/v1/otp` (lien magique) | `200`, aucune erreur |
| `POST /auth/v1/recover` (réinitialisation) | `200`, aucune erreur |
| `POST /api/inscription` du site, **sans** mode développement et **sans** `SUPABASE_SERVICE_ROLE_KEY` | `distribue = true`, aucun lien affiché, aucune erreur |

L'espace client MGS Account **fonctionne donc en développement comme en
production**, sans mode de développement et sans clé `service_role`.

#### La remise directe des liens n'est plus une nécessité

Le mode « remise directe des liens » reste armé dans le code, mais il n'est plus
nécessaire au quotidien. Il est devenu un **filet de sécurité** : le jour où
l'envoi échoue pour une raison quelconque — quota atteint, SMTP interrompu,
adresse non livrable — le lien est affiché dans l'interface plutôt que de
laisser le visiteur devant un écran d'erreur.

Le mécanisme, lui, n'a pas changé. Quand l'envoi par email échoue, le serveur
appelle l'API d'administration Supabase `POST /auth/v1/admin/generate_link`,
récupère exactement le lien que Supabase aurait mis dans l'email, et l'affiche
sous forme de bouton cliquable.

Supabase Auth reste seul à fabriquer, hasher et invalider les jetons. Le lien
reste à usage unique, haché côté base, il expire, il transite par
`/auth/v1/verify` et subit les mêmes règles. La validation d'adresse email reste
obligatoire avant la première connexion : `mailer_autoconfirm = false`,
`mailer_allow_unverified_email_sign_ins = false`, `disable_signup = false`, et
aucun SQL n'a été exécuté pour changer cela.

Trois verrous protègent ce chemin, tous indispensables parce qu'il octroie une
session :

1. jamais si `NODE_ENV=production` ;
2. seulement si `MGS_EMAIL_LINKS_DIRECTS=1` ;
3. seulement si la requête vient de `localhost`, `127.0.0.1`, `::1` ou
   `*.localhost`. Sans hôte connu, la fonction refuse.

Il demande `SUPABASE_SERVICE_ROLE_KEY` côté serveur uniquement, jamais dans une
variable `NEXT_PUBLIC_*`. C'est désormais la seule chose à laquelle cette clé
sert : ni l'inscription, ni la connexion, ni la réinitialisation n'en ont plus
besoin. Le détail du parcours est dans le `README.md` du site vitrine, et les
variables dans son `.env.example`.

#### Un bug corrigé au passage : le double envoi à l'inscription

`signUp` envoie déjà l'email de validation. Le fournisseur d'emails relançait
aussitôt un `resend`, que Supabase refuse : le projet impose soixante secondes
entre deux messages pour la même adresse. Le visiteur lisait donc une erreur
alors que son email venait de partir.

Le fournisseur porte maintenant un drapeau `dejaEnvoye` : quand `signUp` n'a pas
renvoyé d'erreur, aucun second envoi n'est tenté. Le drapeau est déclaré dans
`lib/email/types.ts`, respecté dans `lib/email/supabase-email-provider.ts`, et
alimenté dans `app/api/inscription/route.ts` (fichiers côté site vitrine).

#### Les limites de Gmail, à ne pas perdre de vue

Ce réglage est un **pis-aller, pas une cible de production** :

- **environ 500 envois par jour.** Un projet qui fait inscription, lien magique
  et réinitialisation atteint ce plafond très vite ;
- **risque de blocage du compte par Google** pour activité inhabituelle. Le
  compte est une boîte mail personnelle : s'il est bloqué, les mots de passe
  d'application cessent de fonctionner et **toutes les authentifications du
  projet tombent d'un coup** ;
- les réponses des clients arrivent dans une boîte mail personnelle, sans
  domaine d'envoi propre, sans DMARC, sans réputation gérée ;
- le mot de passe d'application reste stocké durablement dans la configuration du
  projet, ce qui est une surface d'attaque de plus.

La sortie propre reste **un domaine enregistré et vérifié, plus Resend**. C'est
déjà prévu dans le code : `lib/email/resend-email-provider.ts` est prêt et
inactif, la bascule se fait par `MGS_EMAIL_PROVIDER`. Ce qu'il reste à faire
est entièrement côté nom de domaine : enregistrer `mindgraphix.bf` ou
`mindgraphixsolution.com`, faire vérifier le domaine par Resend, puis faire
pointer le SMTP du projet sur `smtp.resend.com`. Aucun domaine n'est enregistré
à ce jour.

### 2. Royal Shop n'a jamais été exercé

Zéro commande, zéro client en base. Le rattachement automatique y est installé
mais n'a pas tourné une seule fois. Les commandes de la base sont toutes à
Faso Mode.

### 3. Connexion par e-mail

Le modèle de connexion MGS est livré dans
`supabase/templates/magic_link.html`, avec son sujet dans `supabase/config.toml`.
Il est publié sur le projet commun `cfzkeffycmwcigznmjgj` et contient le lien à
usage unique ainsi que le code OTP. La réception d'un vrai courriel reste à
confirmer. Faso Mode utilise aussi ce backend commun : Supabase Auth n'a qu'un
modèle Magic Link par projet, donc son modèle Faso Mode ne peut pas être activé
indépendamment sans un mécanisme d'envoi dédié ou un projet Auth séparé.

Faso Mode utilise maintenant l'e-mail uniquement : le client reçoit le code OTP
et le lien de connexion dans le même message, sans parcours de connexion par
téléphone ou WhatsApp. `shouldCreateUser: false` interdit la création d'un
compte au moment de la connexion.

La console MGS accepte uniquement le lien par e-mail, et l'adresse doit d'abord
être inscrite dans `public.platform_admins`. Toute adresse absente du registre
est refusée ; une panne du registre échoue fermée, sans compte de secours par
variable d'environnement.

### 4. Le contrat partagé est recopié, mais toujours à la main

**Ce point n'est plus bloquant.** La copie a été refaite, et l'écart est nul.

`lib/agency-shared-contract.ts` est bien la source unique du vocabulaire entre
la plateforme, les sites et le connecteur MGS. Elle est recopiée **verbatim**
dans les trois dépôts clients, à `lib/agency/contrat-partage.ts` : un bandeau de
21 lignes, puis l'original au caractère près. Le bandeau lui-même donne la
procédure (`sed -n '1,21p'` puis concaténation de l'original).

Vérifié sur les quatre fichiers, ce jour :

| Fichier | Lignes | Écart avec l'original |
|---|---|---|
| `mgs-agency-connector/lib/agency/contrat-partage.ts` | 2011 | **0** |
| `template-boutique-mgs/lib/agency/contrat-partage.ts` | 2011 | **0** |
| `site-vitrine-mindgraphixsolution/lib/agency/contrat-partage.ts` | 2011 | **0** |
| `lib/agency-shared-contract.ts` (l'original) | 1990 | — |

```bash
# depuis la racine d'un dépôt client
diff <(tail -n +22 lib/agency/contrat-partage.ts) \
  ../plateforme-mindgraphixsolution/lib/agency-shared-contract.ts
```

Les quatre points de la consolidation sont bien présents dans l'original, donc
aussi dans les trois copies : statuts de demande (`STATUTS_DEMANDE`,
l.141) ; colonnes lues et statut inconnu signalé (`DemandeAffiche`,
l.655-665) ; libellés de prix (`LIBELLE_PRIX_INCLUS`, l.88) ; règle de
couverture d'abonnement, formule contre formule et jamais « un abonnement
actif couvre tout » (`LIBELLE_PRESTATION_COUVERTE`, l.109, et l'en-tête
l.27-31).

Ce qui reste vrai, et qui ne s'arrangera pas tout seul : la recopie est
manuelle. Rien ne la déclenche, et le `README.md:47` le dit. Toute
modification de l'original doit donc être suivie de la recopie dans les trois
dépôts, sinon la plateforme et les sites répondront sur deux contrats
différents. Le `diff` ci-dessus est le seul contrôle ; il n'est pas dans la CI.

### 5. L'écran de configuration de l'agence est trop gros pour être sûr

`components/admin-agency-config.tsx` fait plus de 1400 lignes : identité,
bouton flottant, aperçu, catalogue des prestations, brouillon, suppression
protégée. Il fonctionne et il est vérifié par le typage et le lint, mais chaque
correctif impose de relire 1400 lignes pour être sûr de ne rien casser. Le
découpage en sous-composants — identité, bouton, catalogue — n'a pas été fait
volontairement, par prudence : à l'aveugle, une refonte de cette taille fait plus de
dégâts qu'elle n'en corrige.

## L'agence commune, où elle en est

L'agence est désormais une entité unique partagée par tous les sites, et non
une configuration par boutique. Ce qui est en place :

| Élément | État |
|---|---|
| `agency_settings`, une ligne `id = true` | administration unique via `/api/admin/agency/config` |
| Bouton flottant | texte, position, mise en avant et activation gérés au même endroit que l'identité |
| `agency_services` | création, modification, activation, ordre, suppression depuis le même écran |
| `agency_offers` | gérée par `/api/admin`, seul lecteur et seul écrivain de cette table |
| `/api/v1/agency` | lecture seule pour les sites, filtre par `tenant_id` fait dans la requête |
| `/api/v1/agency/requests` | enregistrement et suivi des demandes, couverture d'abonnement vérifiée |

Deux corrections valent d'être notées parce qu'elles portaient sur de l'argent
ou sur ce que le client voyait :

- **le bouton flottant était masqué à tort.** La route publique lui passait un
  contexte vide, donc le contrat concluait « aucun numéro, aucune prestation »
  sur une boutique qui en avait. Le contexte est maintenant transmis.
- **une demande pouvait être enregistrée comme couverte à tort.** La règle
  testait « cette prestation a une formule *et* l'espace est abonné » au lieu
  de « la formule souscrite est bien celle qui porte la prestation ». Un abonné
  d'une formule d'entrée pouvait demander une prestation premium, voir
  « Inclus dans votre abonnement » et faire encaisser 0. La règle est celle du
  contrat, appliquée à l'enregistrement **et** à la relecture.

Restent en suspens, sans être des pannes :

- `agency_offers` vit encore dans `/api/admin` alors que le reste de la
  configuration vit dans `/api/admin/agency/config`. Une table, un lecteur, un
  écrivain : c'est respecté aujourd'hui, mais l'onglet administer deux
  panneaux d'écriture. Les fusionner est un choix, pas une urgence.
- La forme des réponses publiques `/api/v1/agency/**` n'a pas changé. Les
  valeurs, si : visibilité du bouton, mention « Inclus dans votre
  abonnement », libellé d'un devis en attente côté administration. C'est
  volontaire, et c'est ce que les sites doivent voir.

## Règles tenues

- Aucun secret dans un dépôt. Vérifiable : les six dépôts sont propres, les
  secrets sont dans les secrets GitHub et `.env.local`.
- Une migration qui n'a pas été testée sur le schéma réel ne compte pas. La
  résolution par téléphone n'a été découverte cassée qu'en branchant sur la
  vraie base, les tests sur base jetuelle passaient.
- Réappliquer une migration dans le désordre peut annuler une correction :
  c'est arrivé, 003 réappliqué après 004 a remis l'ancienne fonction en base.
  Toujours dans l'ordre.
- Tout test d'écriture se fait dans une transaction annulée, sur la vraie base.

## Fournisseurs

| Service | Rôle | Clé |
|---|---|---|
| Supabase | base commune, auth | `SUPABASE_ACCESS_TOKEN` |
| Gmail | envoi d'email **en cours**, via le SMTP du projet | mot de passe d'application, dans les secrets |
| Resend | envoi d'email **cible**, en attente d'un domaine vérifié | `RESEND_API_KEY` |
| Vercel | hébergement | lié par projet, pas de secret ici |

## TODO — demandes du 2 octobre 2026

Les cases cochées correspondent aux changements implémentés. Les points non
cochés restent des travaux à réaliser ; la messagerie est déployée sur la
plateforme MGS, la vitrine et Royal Shop, mais son échange complet avec des
comptes réels reste à vérifier.

### Authentification

- [x] Faso Mode : connexion et récupération par e-mail, OTP ou lien, sans
  méthode de connexion par téléphone/WhatsApp ; refuser les comptes inconnus.
- [x] MGS : connexion administrateur uniquement par lien e-mail et refus des
  adresses absentes du registre, sans création implicite.
- [x] Traiter le retour PKCE du lien MGS côté serveur et afficher les erreurs
  de retour au lieu de laisser une page de connexion sans explication.
- [ ] Valider un vrai lien MGS avec une adresse autorisée en production ; un
  changement de callback ne confirme pas à lui seul que le lien reçu fonctionne.
- [x] Déployer `auth-email-start` et les réponses HTTP 410 des anciennes routes
  de connexion Faso Mode. Le refus d’une adresse non inscrite et les réponses
  410 ont été vérifiés sur Supabase.
- [ ] Confirmer la réception d’un OTP/lien avec une adresse Faso Mode inscrite ;
  le contrôle de production n’a pas envoyé de courriel réel.
- [x] Créer des modèles de connexion dédiés et personnalisés pour Faso Mode,
  Royal Shop et la Plateforme MGS ; ils restent à appliquer manuellement dans
  les réglages Supabase de chaque projet.
- [ ] Diagnostiquer les URLs de redirection Supabase Auth et la configuration
  Expo de Faso Mode sur web et mobile ; vérifier le retour OTP/lien en production.
- [x] Corriger le retour de lien Faso Mode : l'Edge Function utilise un client
  serveur sans stockage PKCE partagé ; le callback accepte maintenant les jetons
  de session du fragment comme les retours PKCE.
- [ ] Confirmer avec un nouveau lien Faso Mode sur web et mobile après le
  déploiement. Les anciens liens déjà ouverts peuvent rester invalides.

### Espace client et offres

- [x] Corriger l'état d'authentification de l'espace client : une personne déjà
  connectée ne doit pas être renvoyée vers « créer un compte » ou « se connecter ».
- [x] Ajouter au catalogue les forfaits mensuels Lancement (2 500 F CFA) et
  Croissance (5 000 F CFA). Le centre de contrôle permet de les modifier, et
  l'espace client lit les forfaits actifs depuis le même catalogue.
- [x] Appliquer les migrations `202610070006` et `202610070007` sur la base distante ;
  `/api/health` confirme leur alignement et l'état opérationnel de la plateforme.
- [x] Ajouter des règles de tarif administrables aux services mis en avant :
  sur devis, prix fixe, ou formation initiale incluse avec renouvellement payant.
  Les tarifs s'affichent dynamiquement dans « Mon agence » sur les boutiques.
- [x] Rattacher la formation initiale au paiement d'une prestation configurée
  comme création de site ; une seule demande incluse est accordée par site,
  les renouvellements gardent le tarif payant configuré.
- [x] Appliquer et tester la migration `202610070010`.
- [ ] Créer ou marquer dans « Mon agence » les prestations de création et de
  formation ; le catalogue `agency_services` est encore vide en production,
  donc aucun client n'a encore de droit automatique.
- [ ] Harmoniser le catalogue marketing et les demandes de prestations
  `agency_services` : ils restent deux catalogues distincts.

### Agence, console et cohérence

- [ ] Faire pointer le bouton flottant « Nous contacter » des espaces
  administrateur/agent vers l'Agence MGS et y présenter les options de contact
  et les services disponibles.
- [x] Déployer le libellé « Mon agence » dans les espaces administrateur de
  la vitrine MGS et de Royal Shop. Le template porte aussi le changement, mais
  n'a pas de projet Vercel à déployer.
- [x] Ajouter la migration `202610070005` : le refus d'un devis clôt désormais
  la demande en `refusee`, au lieu de la remettre dans la file `nouvelle`.
- [x] Appliquer la migration `202610070005` sur la base distante ; le refus
  d'un devis clôt la demande en `refusee`.
- [x] Aligner la version attendue par `/api/health` sur la dernière migration
  (`202610070010`) et vérifier la sonde après déploiement.
- [ ] Améliorer le centre de contrôle : cohérence des données, navigation,
  états de chargement/erreur et gestion de bout en bout des offres/services.
- [x] Ajouter et déployer la conversation agence ↔ client dans la file des
  demandes du centre de contrôle et dans les sites connectés. Les routes
  vérifient la portée, les messages sont validés et leur écriture est atomique
  avec l'événement de suivi.
- [x] Appliquer les migrations de messagerie atomique et d'historique ; le test
  transactionnel distant vérifie la portée et la cohérence avec le suivi.
- [ ] Vérifier un échange complet avec une session réelle de site et un agent.
- [x] Redéployer la plateforme et les sites connectés pour activer en production
  le droit de formation.
