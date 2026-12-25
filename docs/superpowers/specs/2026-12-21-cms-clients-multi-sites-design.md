# Design : CMS multi-sites integre au centre MGS

**Statut :** proposition a approuver avant implementation  
**Date :** 2026-12-21

## Intention

Completer le CMS amorce dans la plateforme et son connecteur afin que l'equipe
MGS gere, depuis un seul centre, les contenus et fonctions administrables des
sites clients existants et futurs. Les droits disponibles doivent suivre le
modele de site choisi et le forfait du client, sans melanger les donnees de
plusieurs sites ni casser leurs fonctions existantes.

Les prix initiaux uniques sont **75 000 FCFA** pour la cybersecurite et
**450 000 FCFA** pour les applications. Ils sont des offres MGS, stockees dans
`setup_price_cents`; le champ de prix recurrent `price_cents` reste inchange.
Ces montants ne doivent pas etre copies dans les catalogues des sites clients.

## Etat actuel et contraintes

- Le connecteur connait les types `boutique`, `vitrine`, `custom` et
  `application`; `site-starters.ts` fournit des gabarits de depart, pas un
  stockage de contenu editable.
- Le CMS de la vitrine MGS utilise `agency_site_content` comme enregistrement
  singleton. Il ne porte pas le contenu d'un site client.
- La plateforme peut proposer l'edition de fichiers d'un site via une branche
  et une PR GitHub. Ce flux reste destine au code et au design.
- Royal Shop et FasoMode possedent deja des donnees et ecrans de catalogue
  relies au VPS MGS. Ces donnees doivent rester dans leurs modeles actuels.
- Les forfaits et abonnements gerent aujourd'hui la facturation, les demandes
  ou l'etat du site; ils ne constituent pas encore une matrice de droits CMS.
- **Decision confirmee :** un abonnement/forfait est partage au niveau du
  client (`tenant`), tandis que le contenu, le catalogue et les commandes sont
  isoles par site.
- Les clients historiques peuvent ne pas avoir un modele ou un forfait
  exploitable. Les nouveaux sites sont provisionnes depuis la plateforme.
- La plateforme MGS VPS est la source de verite pour les donnees partagees du
  centre. Aucun acces ni changement de production n'est inclus dans ce design.

## Objectifs

1. Afficher dans la fiche de chaque site un CMS adapte a son modele.
2. Faire calculer les droits et limites cote serveur a partir du modele et du
   forfait actif; masquer une action dans l'interface ne suffit pas a la
   proteger.
3. Garder les contenus, versions, produits, commandes et reglages cloisonnes
   par identifiant de site.
4. Reprendre les integrations existantes au lieu de dupliquer les donnees
   metier dans une seconde base.
5. Rendre les nouveaux sites gerables en exigeant le connecteur standard au
   moment de leur creation.
6. Rattacher les anciens sites au bon modele/forfait sans effacer ni publier
   implicitement leurs donnees.
7. Aligner le catalogue MGS et les pages publiques sur les prix initiaux uniques
   de 75 000 FCFA (cybersecurite) et 450 000 FCFA (applications), sans ajouter
   de tarif mensuel.

## Hors perimetre

- Remplacer les applications clientes ou re-ecrire leurs modeles de donnees.
- Modifier directement le code ou la mise en page depuis un editeur WYSIWYG.
- Deployer ou publier automatiquement une PR de code sans revue.
- Inventer des quotas ou de nouveaux noms de forfait sans validation metier.
- Modifier la production, les prix publics ou les identifiants de sites durant
  la phase de conception.

## Approches examinees

### A. Etendre le centre et le connecteur existants — retenue

Un contrat CMS commun dans le centre expose les capacites d'un site. Des
adaptateurs reutilisent les stockages et routes propres a chaque site. Le
modele choisit les modules possibles; le forfait accorde les modules et leurs
limites. C'est l'approche qui preserve les integrations Royal Shop/FasoMode et
permet d'enregistrer un nouveau site avec les bons droits.

### B. Migrer tous les sites vers un schema de donnees universel

Cela simplifierait le modele de l'editeur, mais imposerait de migrer et de
normaliser les catalogues et fonctions propres a chaque application. Ce risque
et cette duplication ne sont pas justifies.

### C. Utiliser uniquement l'editeur Git/PR

Ce serait plus proche de l'existant pour le code, mais ne donnerait pas un CMS
pratique pour les textes, medias, produits et commandes. Cette voie reste le
workflow des changements de code, pas celui du contenu.

## Direction retenue

La fiche d'un site expose les modules autorises par une resolution serveur :

`capacites_site = modules_compatibles(modele_site) intersect modules_autorises(forfait_tenant)`

- **Le modele** determine les modules applicables : par exemple, les pages et
  le SEO pour une vitrine; les pages et le catalogue pour une boutique; les
  reglages propres a une application; et des capacites explicitement configurees
  pour un site `custom`.
- **Le forfait du tenant** determine les acces et limites associes aux modules
  de chacun de ses sites. Les droits ne sont ni codes en dur dans l'interface ni
  deduits du seul libelle commercial.
- Les contenus, produits, commandes et reglages portent un identifiant de site
  stable. Deux sites d'un meme tenant peuvent avoir des modeles differents et
  ne partagent pas leurs donnees; ils restent soumis au meme forfait client.
- Le serveur verifie ces droits pour chaque lecture/ecriture. Un forfait absent
  ou non reconnu ne doit jamais provoquer une suppression; il est signale dans
  le centre pour resolution explicite.
- Une baisse ou expiration de forfait ne supprime aucun contenu. Les actions
  qui ne sont plus incluses deviennent indisponibles selon l'etat de
  l'abonnement; le comportement public existant du site n'est pas modifie par
  cette couche CMS.

## Interface et flux

Dans **Clients & sites > fiche du site**, l'administrateur ouvre un onglet CMS
compose seulement des modules compatibles. Les edits de contenu suivent un
cycle brouillon, apercu, publication, historique et restauration. Le site
public ne lit que la version publiee. La publication invalide le cache par le
connecteur existant.

Les produits, stocks, commandes et reglages de boutique sont geres via
l'adaptateur du site et leurs routes actuelles du VPS; ils ne sont pas recopies
dans le stockage editorial. Les modifications de code/design continuent de
creer une branche et une PR.

Le contenu editorial est enregistre avec un identifiant de site stable, une
version de schema et des versions de publication. Le singleton
`agency_site_content` reste reserve a la vitrine de l'agence; il ne devient pas
un conteneur partage entre les clients.

Les appels publics de lecture resolvent le site vers son identifiant interne a
partir de son identifiant de connecteur valide cote serveur. La cle et le secret
du site ne sont jamais envoyes au navigateur public. Le site public ne recoit
que le contenu publie de son propre identifiant; le domaine ou le slug seul
n'est pas une autorite d'acces.

## Clients historiques et futurs

- **Historiques :** associer chaque site a son modele et son forfait actuels a
  partir des donnees de la plateforme. Le forfait reste celui du tenant; les
  donnees existantes sont rattachees au site correspondant. Les cas ambigus
  apparaissent comme « a classifier » et requierent une action admin. Aucune
  conversion/destruction silencieuse.
- **Nouveaux :** le formulaire de provisionnement enregistre le modele et le
  forfait sur le site. Le gabarit et son connecteur exposent le contrat CMS
  correspondant avant que le site soit declare gerable.
- **Sites non standard :** `custom` n'active pas automatiquement des modules
  arbitraires; ses capacites doivent etre declarees par son adaptateur.

## Adaptateur des sites statiques

Un site Vite statique ne peut pas appeler directement l'API MGS authentifiee
avec `MGS_SITE_KEY` et `MGS_SITE_SECRET` sans exposer ces secrets au navigateur.
Les sites statiques qui consomment le CMS utilisent donc une fonction serverless
du meme domaine pour lire le contenu publie cote serveur, puis ne renvoient au
navigateur que le snapshot publie. Les secrets restent dans l'environnement
serverless et les reponses sont `private, no-store`.

Le client statique valide la structure de contenu propre au site avant de
l'appliquer aux pages. Le contenu embarque actuel reste le repli explicite si
le proxy ou le VPS est indisponible ou si le snapshot publie est invalide;
l'echec est signale sans journaliser de donnees de contenu ou de credentials.

La publication appelle `POST /api/revalidate` du site. Pour un site statique
sans cache de rendu cote serveur, cet endpoint repond explicitement qu'aucun
cache n'existe a purger; il ne pretend pas invalider un cache et ne recoit ni
ne journalise les credentials MGS. Le contenu publie est relu sans cache.

## Conditions de reussite

1. Un administrateur ne voit et n'utilise que les modules permis par le modele
   et le forfait du site selectionne.
2. Une requete directe a une operation interdite est refusee cote serveur.
3. Une modification sur un site n'affecte jamais le contenu, le catalogue ou
   les donnees d'un autre site du meme tenant; les sites utilisent cependant le
   forfait partage du tenant.
4. Les sites historiques sont visibles et leur contenu existant est conserve
   pendant le rattachement au nouveau contrat.
5. Un site provisionne avec un modele et un forfait dispose des memes modules
   dans la console et le site client.
6. Les brouillons ne sont jamais servis au public; publier/restaurer une version
   met a jour le site via le connecteur.
7. L'edition de code conserve son workflow PR et les secrets du connecteur
   restent cote serveur.
8. Les tests couvrent les combinaisons modele/forfait, les refus serveur,
   l'isolation inter-sites, les clients historiques et le provisionnement futur.
9. Le catalogue et les pages publiques affichent 75 000 FCFA pour la
   cybersecurite et 450 000 FCFA pour les applications; `price_cents` n'est pas
   modifie.
10. Un site statique ne transmet jamais les secrets MGS au navigateur; il ne
    sert que le contenu publie, et sa route de revalidation indique honnetement
    l'absence de cache rendu cote serveur. Ses pages consomment le snapshot
    publie valide et gardent le contenu embarque comme repli hors ligne.

## Decisions laissees a l'implementation

- Reutiliser les noms/types et les adaptateurs existants; ajouter le minimum de
  schema necessaire pour lier capacites et versions a un site stable.
- Aligner les limites CMS sur les forfaits effectivement configures dans MGS;
  ne pas inventer de quotas par forfait.
- Garder la compatibilite des connecteurs existants pendant la migration et
  rendre visibles les sites qui necessitent un adaptateur ou une classification.
- Valider en local contre une base de test isolee. Ne pas utiliser la base de
  production pour les tests d'integration.
