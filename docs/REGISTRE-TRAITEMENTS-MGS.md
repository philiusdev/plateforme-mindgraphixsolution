# Registre de préparation CIL — Mind Graphix Solution

Document interne de travail, établi le 5 octobre 2026 à partir du code des
dépôts `site-vitrine-mindgraphixsolution` et `plateforme-mindgraphixsolution`
et des informations communiquées par l’exploitant. Ce registre prépare une
consultation et les formalités auprès de la CIL; il ne vaut ni déclaration,
ni autorisation, ni avis juridique.

## Responsable et périmètre connus

- Exploitant individuel déclaré : Sanon Philippe Faïz, sous le nom commercial
  Mind Graphix Solution; activité non immatriculée selon sa déclaration.
- Adresse communiquée : secteur 17, rue 14, Sarfalao, Bobo-Dioulasso, Burkina Faso.
- Contact des personnes concernées : `mindgraphixsolution@gmail.com`.
- Périmètre demandé : vitrine MGS et plateforme d’administration MGS.
- FasoMode, Royal Shop et les sites exploités par des clients sont exclus : il
  faut analyser séparément qui décide des finalités et des moyens de leurs
  traitements, et publier les informations de leur propre responsable.

## Traitements observés dans le code

| Traitement                                          | Données observées                                                                                                           | Finalité                                                                                   | Destinataires techniques connus                                                                                          | Conservation configurée dans le code                                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demandes de contact/devis MGS                       | Nom, e-mail, téléphone facultatif, message, site et espace auxquels la demande est rattachée                                | Répondre à la demande et assurer le suivi commercial                                       | Vercel (site vitrine); API de la plateforme MGS hébergée sur Vercel; Supabase (base)                                     | Demandes actives conservées jusqu'à leur clôture; demandes clôturées sans contrat supprimées après 24 mois sans suivi enregistré; demandes converties en contrat exclues de cette purge |
| Formulaire public anti-abus                         | Adresse IP transformée en empreinte SHA-256, date, résultat du contrôle, endpoint                                           | Limiter les envois abusifs                                                                 | Vercel; Supabase                                                                                                         | La route de maintenance demande une purge au-delà de 30 jours; son état réel doit rester surveillé                                                                                      |
| Comptes et accès client                             | E-mail, identifiant Auth, nom facultatif à l’inscription, appartenance aux espaces, rôle, confirmation du compte et session | Créer et fournir les espaces client MGS                                                    | Vercel; Supabase Auth et base; SMTP de Supabase, puis transport Gmail SMTP si le Send Email Hook est activé et configuré | Pas de durée maximale ni de purge générale vérifiée                                                                                                                                     |
| Administration et traçabilité                       | E-mail de l’administrateur, opération, cible, valeurs avant/après et détails de mutation                                    | Sécuriser et retracer les actions d’administration                                         | Vercel; Supabase                                                                                                         | Le journal d’audit n’a pas de purge automatique actuellement                                                                                                                            |
| Sauvegarde logique complète (snapshot à la demande) | Dump complet de la base, incluant comptes, demandes, journaux et données d’administration                                   | Restauration en cas de perte ou d’erreur lors d’opérations majeures (migrations, bascules) | Artifact GitHub Actions (dépôt privé `plateforme-mindgraphixsolution`)                                                   | Artifact conservé 30 jours puis supprimé automatiquement; téléchargeable uniquement par les personnes avec accès en lecture au dépôt                                                    |

Les opérations réelles en base, les champs des schémas clients et les journaux
des fournisseurs doivent être rapprochés de cet inventaire avant dépôt à la CIL.
Une empreinte d’adresse IP demeure une donnée à examiner comme donnée
personnelle; elle n’est pas présentée comme anonyme.

La date de référence des demandes présentes avant l'activation du suivi est
initialisée à la date de migration, faute d'historique fiable; cela leur accorde
un délai de 24 mois avant toute purge. La purge traite uniquement les demandes
MGS clôturées et rattachées au site MGS, par lots de 1 000. Les lignes sans
`site_id` ne sont pas effacées automatiquement.

## Hébergement et transferts à vérifier

- Le formulaire du site vitrine relaie les données vers la plateforme MGS.
- Le relais serveur du formulaire authentifie désormais le site par ses
  identifiants MGS pour rattacher la demande au bon `site_id`. La purge de 24
  mois vise uniquement ce site; elle ne touche pas les demandes des sites
  clients. Les demandes historiques sans `site_id` restent intactes, car leur
  provenance ne peut pas être déduite de façon fiable.
- Vercel documente une région par défaut de fonctions à Washington, D.C. et une
  diffusion mondiale des contenus statiques; vérifier les réglages effectifs et
  les autres traitements (journaux, assistance, sauvegardes) du projet.
- La région principale du projet Supabase commun n’a pas été confirmée par
  l’exploitant. Supabase indique que le choix de région détermine le stockage
  primaire; vérifier le projet, les sous-traitants, sauvegardes et accès.
- Le fournisseur d’e-mail réellement actif (SMTP Auth natif ou hook Gmail SMTP)
  ainsi que les modalités Google, la région de traitement, ses sous-traitants et
  les journaux de livraison doivent être confirmés avant activation.
- Le contrat, les clauses de confidentialité, la restitution/suppression des
  données en fin de service, les mesures de sécurité et le mécanisme de transfert
  doivent être vérifiés pour chaque prestataire.

Ne pas déduire qu’un stockage dans une région étrangère est autorisé du seul
fait qu’un contrat fournisseur existe. La CIL explique que les conditions
d’hébergement à l’étranger passent par une demande qu’elle examine selon les
garanties du pays de destination.

## Décisions et preuves encore requises

1. Demander à la CIL de classifier chaque traitement et préciser la formalité
   préalable applicable (déclaration normale/simplifiée, demande d’avis ou
   autorisation); obtenir et conserver le récépissé ou la décision.
2. Faire déterminer par la CIL l’autorisation préalable et les clauses requises
   pour chaque traitement ou transfert hors du Burkina Faso, après vérification
   des régions et contrats réels.
3. La règle de 24 mois pour les demandes MGS clôturées sans contrat est
   implémentée par lots et journalisée. Les demandes actives sont conservées
   jusqu'à leur clôture; les demandes converties et les dossiers contractuels
   suivent un traitement distinct. Les demandes historiques sans rattachement
   vérifié ne sont pas purgées. Définir encore les durées pour les comptes
   inactifs, le journal d'audit et les données des espaces clôturés; relier ces
   durées aux règles comptables/contractuelles applicables.
4. Mettre en place une procédure opérationnelle pour retrouver, corriger,
   exporter ou supprimer les données d’une personne auprès de chaque prestataire
   et répondre dans le délai légal.
5. Si une communication promotionnelle est ajoutée, recueillir séparément et
   conserver la preuve d’un consentement préalable; une demande de devis ne vaut
   pas inscription à la prospection.
6. Confirmer avec un conseil local les obligations de l’exploitant non
   immatriculé, de l’éditeur et les conditions de vente/contrat avant d’accepter
   une commande ou un paiement en ligne.

## Sources institutionnelles consultées

- [Loi n° 001-2021/AN du 30 mars 2021 — texte hébergé par la CIL](https://cil.bf/wp-content/uploads/2026/09/loi-n%C2%B0001.pdf) :
  formalités préalables (arts. 26–33), information des personnes (art. 16),
  droits (arts. 17–22), sous-traitance (art. 11) et transferts (arts. 31,
  42–44).
- [CIL — droits des personnes, notamment le droit d’opposition](https://cil.bf/?page_id=977).
- [CIL — hébergement des données à l’étranger et demande examinée par la CIL](https://cil.bf/?p=1138).
- [CIL — formalités de déclaration](https://cil.bf/?page_id=982).
- [CIL — consentement](https://cil.bf/?page_id=986).
