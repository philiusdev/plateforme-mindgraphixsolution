<!--
STATUT : OBSOLÈTE — ce rapport décrit un état antérieur à la suppression des
écrans préparés-jamais-montés (PlateformeAvancee, TelemetrieCockpit), de la
frappe P-04 à la mécanique des étapes. Les références aux fichiers supprimés ci-dessous
ne sont conservées que pour fidélité historique. État courant : voir
docs/ETAT-DU-PROJET.md, sections « Ajout du 2026-11-18 ».
-->

# Audit UX — console d'administration MGS (centre de contrôle)

**Date du document** : 2026-11-18
**Auteur** : agent `audit-ux-admin` (subagent, lecture seule)
**Portée** : `components/admin*`, `components/admin/**`, `components/ui/*` (utilisés par la console), `app/api/admin/**`, `app/globals.css`, `components/ui/tokens.css` — **aucun fichier modifié** (seul ce document est créé). Le dépôt contient déjà une modification non liée (`deno.lock`) que je n'ai pas touchée.
**Commit analysé** : `c0082b0` (`feat(console): Facturation — liste toujours visible des espaces…`), branche courante `master`.
**Conventions** : code sans accents / libellés utilisateur avec accents (règle du dépôt) ; ce document est accentué.

## Préambule — méthode et limites

1. Lecture des composants clés (voir annexe A) et des routes API citées : `/api/admin/notifications`, `/api/admin/resume-executif`, `/api/admin/assistant-personnel`, `/api/admin/sites/deploy`, `/api/admin/sites/readiness` (« sonde »). Aucune exécution, aucun build, aucune mesure : **observations de code uniquement** ; toute affirmation de comportement runtime est marquée « vérifié par lecture ».
2. Notation sévérité : **CRITICAL** = bloque/rend faux un geste de l'opérateur ou mène à un état sans issue ; **MAJOR** = friction ou incohérence sérieuse, contournement possible ; **MINOR** = hygiène, cohérence, confort.
3. **Non vérifié** : le rendu réel dans un navigateur, le comportement des workflows GitHub derrière `BaseDeDonneesProduction`, le contenu réel de `/api/admin/sites/deploy` au-delà de ses schémas Zod, la disponibilité des routes `/api/v1/monitoring/*` pour un cookie de session plateforme (appelées par un écran jamais monté).
4. Les noms de fichiers, variables, classes et routes cités sont les noms réels du dépôt au commit ci-dessus.

---

## 1. Vue d'ensemble de la console (état réel, mesuré par lecture)

- **16 onglets** dans 8 groupes (`contrat.ts:254-269`) : Accueil (Vue d'ensemble, Synthèse) · Clients et sites (Sites, Développement, Boutiques, Accès clients) · Support (Demandes et tickets) · Facturation et abonnements (Facturation) · Agence (Mon agence, Vitrine, Annonces) · Activité et journal (Activité clients, Journal) · Paramètres et accès (Accès API, Accès plateforme) · Aide (Guide). Onglet caché par rôle (`PERMISSION_PAR_ONGLET`) et par état de la facturation (`ongletsVisibles`, `navigation-onglets.tsx:98-107`).
- **Navigation** : colonne latérale repliable sur bureau (`boutonReductionNavigation`, visible ≥ 901 px), **barre basse défilable < 900 px** avec les onglets en `min-width: 108px`, plus un bouton « Toutes les sections » (`boutonSections`) qui ouvre une **feuille** (`role="dialog" aria-modal="true"`, focus trappé, Échap ferme, voile `.voileSections` ferme au clic). Navigation clavier complète : `role="tablist"`, flèches/Origine/Fin (`navigation-onglets.tsx:191-209`), `Alt+1…9` (`clavier.ts`).
- **Contrat ARIA correct** : `role="tab"` + `aria-selected` + `tabIndex` 0/-1 ; panneau `role="tabpanel"` `tabIndex={0}` (`PanneauOnglet`) ; `OngletErrorBoundary` isole un onglet en échec sans emporter la console (`onglet-error-boundary.tsx`).
- **Chargement paresseux** : chaque panneau d’onglet est en `next/dynamic … ssr: false` avec repli discret `ChargementConsole variante="panneau"` (`admin-dashboard.tsx:101-161`). Le premier rendu ne paye que l’accueil.
- **Écritures** : toute mutation (`ecrire()` → `fetchAvecReauthentification`, `admin-dashboard.tsx:1166-1210`) **exige le code personnel de 8 caractères** ; la session est un cookie `httpOnly`, jamais lu par le JS.
- **Cloche** (`CentreNotifications`) : sonde 60 s visible / 120 s en arrière-plan (seulement si notifications de bureau autorisées), `FRAICHEUR_RETOUR_MS = 30_000`, regroupe par « À traiter » / « Déjà lues », préférences par catégorie (`support`, `billing`, `development`) ; les alertes `security` sont toujours signalées et non désactivables (`route.ts` PATCH).

---

## 2. Les deux problèmes critiques évidents dès l'ouverture

### C1 — « Réessayer » du panneau Synthèse ne relit jamais ; squelette infini
`components/admin/panneau-resume-executif.tsx:67-75` rend, en cas d’erreur, un `EtatVide` dont le bouton fait `onClick={() => { setChargement(true); setErreur(null); }}` (ligne 72). Or `useEffect(... )` porte un tableau de dépendances **vide** (`[]`, ligne 56) : aucune relecture n’est déclenchée ; l’écran reste bloqué sur « Chargement de la présence… » + `Squelette lignes={4} colonnes={4}` indéfiniment. Comparaison directe : le même mécanisme est correctement câblé dans `accueil.tsx` via `nouvelEssai` (compteur incrémenté, effet relancé, lignes 176/195/771) et dans `panneau-assistant-proprietaire.tsx` via `signalRafraichissement` (lignes 245-272). **C’est un blocage utilisateur pur : le seul chemin de récupération est de recharger la page — et même ça n’est pas écrit.**

### C2 — Le code personnel de 8 caractères est exigé pour *chaque* écriture, et l’annulation est affichée comme une erreur
`app/api/admin/notifications/route.ts:749` : le `PATCH` (marquer lu **ou** enregistrer les préférences de la cloche) commence par `exigerCodePersonnel(...)`. `app/api/admin/route.ts:1576-1577, 2071-2072, 2474` : c’est le même motif pour chaque mutation, seule l’action critique use `exigerReauthentification`. Conséquences mesurées :

1. **Friction quotidienne** : « Marquer comme lue » ouvre le dialogue de code à chaque clic ; chaque ticket remis « résolu », chaque renommage de site, chaque préférence de cloche coûte 8 caractères — sans fenêtre de grâce (aucun cache, aucun geste « confirmer plusieurs actions »).
2. **L’annulation est une alarme rouge** : `fetchAvecReauthentification` (`reauthentification.tsx:136-177`) renvoie la réponse 428 d’origine quand l’utilisateur ferme le dialogue ; les appelants traduisent alors `!response.ok` en **message d’erreur rouge** — toast « Saisissez votre code personnel (8 caractères). » (via `ecrire()`) ou `notice warning role="alert"` dans la cloche (`centre-notifications.tsx:445`) — pour un simple Échap.
3. **Verrouillage possible pour un geste anodin** : 3 codes faux → RPC `noter_echec_code_securite_admin` → HTTP **423** `COMPTE_ADMIN_VERROUILLE` ; le client fait `window.location.replace("/connexion?erreur=compte-verrouille")` (`reauthentification.tsx:149-152`). Marquer ses notifications comme lues peut donc couper l’accès console d’un compte non propriétaire (le propriétaire `ADMIN_PROPRIETAIRE_EMAIL` est seul exempt du verrou, `admin-step-up-http.ts`).

> C1 est un bug franc ; C2 est une posture de sécurité *volontaire* (« une seule porte pour chaque décision », `requirePlatformPermission` puis `exigerCodePersonnel`) — mais le propriétaire signale justement « un comportement global à revoir ». Le coût UX/sécurité dépasse l’intention pour les actions non destructives (état de lecture, préférences), et l’annulation ne doit jamais se lire comme une erreur.

---

## 3. Registre des risques UX (capture / prescription)

| ID | Risque (constats réels) | Déclencheur | Impact | Proba. | Prescription (1 ligne) |
|----|--------------------------|-------------|--------|--------|------------------------|
| RX-01 | État sans issue après erreur (squelette infini) | panneau-resume-executif, lecture en échec | Perte de la synthèse ; reload obligatoire | Élevée | Rebrancher le bouton sur un compteur d’essai relisant `/api/admin/resume-executif` |
| RX-02 | Verrouillage de compte par geste courant | 8 tentatives de code sur marquer-lu/préférences | Accès plateforme coupé, débloquage par un autre admin | Moyenne | Exempter l’état de lecture des notifications du step-up, ou fenêtre de grâce de session |
| RX-03 | Annulation vécue comme erreur | Échap dans le dialogue de code | Toasts rouges répétés ; confiance érodée | Élevée | Distinguer « dialogue fermé » (428 renvoyé) d’un vrai échec ; ne rien afficher |
| RX-04 | Écrans préparés mais invisibles | `PlateformeAvancee`, `TelemetrieCockpit` jamais montés | « Prévu pour la prod » absent ; code mort dérivante | Certaine | Monter ou supprimer ; `PlateformeAvancee` appelle `/api/v1/monitoring/metrics` en **texte Prometheus** alors qu’il fait `r.json()` |
| RX-05 | Suspension/archivage ambigus | « Suspendre » (espace) vs « Archiver » (site) vs badge « Suspendu » | Opérateur incertain de ce qui coupe l’API vs l’URL publique | Moyenne | Un seul verbe par périmètre + phrase d’impact dans chaque confirmation |
| RX-06 | Compteurs d’alerte partiels | `compteursOnglets` ne couvre que sites/support | Factures impayées, demandes de prestation agence invisibles dans la nav | Moyenne | Étendre `CompteurOnglet` aux factures impayées (déjà mesurées) |
| RX-07 | Incohérences typo | 21 tailles littérales vs `--ui-text-*` ; deux familles d’espacement | Dérive visuelle console vs formulaires agence | Élevée | Un seul jeu de jetons ; lint typo `font-size` hors jetons |
| RX-08 | Annonces sonores non graduées | `emettreSon("info")` pour chaque nouvelle commande | Bruit quotidien si son activé (clients/commandes en info) | Moyenne | Réserver le son aux `attention`/`critique`, ou volume distinct |
| RX-09 | Densité mobile des onglets | 16 onglets × `min-width: 108px`, barre < 900 px | Liste perçue comme complète alors qu’elle défile | Moyenne | Feuille ouverte par défaut hors 4 onglets prioritaires, ou IA « 4 épinglés + feuille » |
| RX-10 | Compteur local de non-lues | `marquerLu` recalcule sur les lignes chargées | « 99+ » réel vs compteur réduit après lecture | Faible | Recalculer côté serveur à chaque PATCH et renvoyer `unread_count` |

---

## 4. Liste prioritaire — 10 problèmes concrets

| # | Sévérité | Problème (fichiers réels) | Recommandation (1 ligne) |
|---|----------|---------------------------|--------------------------|
| P-01 | CRITICAL | **Réessayer inopérant** — `panneau-resume-executif.tsx:72` vs `useEffect(..., [])` ligne 56 ; squelette infini, aucune issue | Relier le bouton à un état d’essai incrémenté → effet dépendant, et `type="button"` |
| P-02 | CRITICAL | **Step-up sans grâce sur chaque écriture** — cloche (`notifications/route.ts:749`), mutations (`route.ts:1576, 2071, 2474`), deploy (`sites/deploy/route.ts:1263`) | Fenêtre de grâce de session (ex. 5 min) ou exemption des mutations non destructives |
| P-03 | CRITICAL | **Échap = toast rouge / notice d’erreur** — `reauthentification.tsx` renvoie le 428 d’origine ; consommé par `ecrire()` (rouge « Saisissez votre code personnel (8 caractères). ») et la cloche (`centre-notifications.tsx:445`) | Traiter `428 + dialogue fermé` comme une annulation silencieuse |
| P-04 | CRITICAL | **Écrans « préparés pour la prod » jamais montés** — `plateforme-avancee.tsx:56` (santé/métriques/jobs/workflows/backup), `telemetrie-cockpit.tsx:25` ; de surcroît `PlateformeAvancee` fait `r.json()` sur `/api/v1/monitoring/metrics` qui répond en Prometheus texte (`app/api/v1/monitoring/metrics/route.ts`) | Monter derrière « Paramètres et accès » ou supprimer ; corriger le parsing Prometheus |
| P-05 | MAJOR | **Verrouillage 423 pour un collège** — 3 mauvais codes → `COMPTE_ADMIN_VERROUILLE` → `window.location.replace("/connexion?erreur=compte-verrouille")` (`reauthentification.tsx:149-152`), au motif d’une lecture de notifications | Compter les échecs seulement sur actions sensibles ; ne pas compter une annulation |
| P-06 | MAJOR | **Vocabulaire suspension/archivage incohérent** — `liste-espaces.tsx:198` « Suspendre » (espace), `tableau-sites.tsx:489-510` « Archiver le site / restaurer », badges « Suspendu » (`affichage.tsx:153,173`), confirmation « Securiser les liens » (`liste-espaces.tsx:114`) | Un verbe par périmètre (espace vs site vs URL publique) + impact explicite en une ligne |
| P-07 | MAJOR | **« Assistant personnel · Philippe » en dur** — `panneau-assistant-proprietaire.tsx:319` ; le propriétaire change, le libellé menti | Dériver du registre (`admin_compte_proprietaire`) ou libellé neutre « Assistant personnel du propriétaire » |
| P-08 | MAJOR | **Notifications ≠ compteur de tâches** — `compteursOnglets` (`navigation-onglets.tsx:125-149`) ignore factures impayées et demandes de prestation (pourtant mesurées côté serveur) | Étendre `compteursOnglets` aux onglets Support/Facturation déjà mesurés |
| P-09 | MINOR | **21 tailles de police littérales** — 156×`12px`, 45×`13px`, 39×`11px`, 23×`12.5px`… (`components/admin|ui`) vs jetons `--ui-text-*` (`tokens.css`) ; double famille `--espace-*` (`globals.css:87-93`) vs `--ui-space-*` (`tokens.css:2-8`) | Migrer par lots + test « pas de font-size littérale hors jetons » |
| P-10 | MINOR | **Raccourcis affichés mac uniquement** — `menu-options.tsx:199` `⌘⇧K`, `:232` `⌘P` alors que l’aide dit « Ctrl/Ctrl Maj K » (`aide-raccourcis.tsx:29-33`) et que le handoff Linux/Windows est la cible | `<kbd>` par OS via `navigator.platform` ou réutiliser `hintRaccourciOnglet` |

Difficulté de la classe MAJOR pour P-05/P-02/P-03 : ce sont des défauts de *flux*, pas de vue ; ils se corrigent dans `reauthentification.tsx` et les routes, jamais dans les panneaux.

---

## 5. Constats concrets (chaque constat → recommandation en 1 ligne)

1. **`panneau-resume-executif.tsx:117`** — note « au dernier sonde » (accord grammatical faux, « la dernière sonde ») → reformuler.
2. **`panneau-resume-executif.tsx:27`** — prop morte `{ boutique: _boutique }` non utilisée → supprimer la prop.
3. **`centre-notifications.tsx:464`** — « Déjà lues » affichées en permanence ; liste potentiellement longue (limite 50) sans « Voir plus » → paginer ou replier par défaut.
4. **`centre-notifications.tsx:152` / `son-alertes.ts:61-68`** — le son « info » joue pour chaque nouvelle alerte si `sonActif` ; une journée de commandes en sonne plusieurs → réserver le son aux `attention`/`critique`.
5. **`centre-notifications.tsx:459`** — après `marquerLu`, `unread_count` local recalcule sur la page chargée seulement → laisser le serveur renvoyer `unread_count` dans la réponse PATCH.
6. **`centre-notifications.tsx:359-379`** — la fermeture au clic extérieur rend le focus au `document.body` (pas de retour à la cloche) → `bouton.current?.focus()`.
7. **`menu-compte.tsx:73`** — `useEffect(..., [ouvert, tentativeCode])` : `tentativeCode` n’y est d’aucune utilité → retirer la dépendance.
8. **`menu-compte.tsx:196`** vs **`admin-dashboard.tsx:1640-1650`** — « Modifier mon code de sécurité » côté menu, « La phrase n’a pas pu être modifiée. » côté toast → unifier sur « code ».
9. **`admin-dashboard.tsx:173-175, 1808`** — la section `billing` de l’accueil est poussée manuellement (`sectionsOnglet`) alors que `SECTIONS_PAR_ONGLET.home = []` → documenter ou déplacer la règle dans `contrat.ts`.
10. **`tableau-sites.tsx:996, 1028, 1040`** — « Projet Vercel … non vérifiés », « Aucun domaine suivi » : trois blocs quasi identiques pour l’état du domaine → un seul bloc « Domaine et projet » avec un statut (`à vérifier` / `enregistré` / `bloqué vérifié`).
11. **`liste-espaces.tsx:187`** — `SelecteurSuivi id={espace.id}` en colonne « État » : le suivi (note libre) double la colonne sans actionner d’état → colonne dédiée ou infobulle.
12. **`notifications` (serveur, GET)** — `unread_count` compte toutes les catégories visibles ; les préférences masquent des alertes sans réduire le compteur de titres de document → cohérent (cloche) mais à ne pas confondre avec « tâches » (cf. P-08).
13. **`admin-dashboard.tsx:603-636`** — tâches « Réessayer » des onglets passent par le même flux d’état que la récupération initiale (`echecOnglet`/`ongletEnEchec`) → documenter que l’échec d’onglet est du ressort du tableau, pas du panneau.
14. **`console.module.css:41,54,72,353,483-518`** — `.surtitre` 10.5px, `.titreBloc h2` 24px, `.panneauTitre h3` 15px, échelles mobiles 24/22px → remplacer par `--ui-text-*` (12/13/14/16/20/24).
15. **`menu-options.tsx:103-107`** — `agir()` rend le focus au bouton Options après *chaque* geste (palette, imprimer, lien) → ne rendre le focus qu’aux gestes sans destination propre.
16. **`accueil.tsx:764-773`** — le « Réessayer » du journal incrémente `nouvelEssai` (pattern correct) → prop `onReessayer` des KPI sans issue équivalente pour les KPI → aligner tous les boutons d’échec sur ce pattern.
17. **`bandeau-expiration.tsx:9-11`** — `FENETRE_ALERTE_MS = 10 min` mais `CADENCE_MS = 30_000` : affichage de « ~ » minutes toutes les 30 s, dérive possible d’une demi-minute → cadence 15 s sous 5 min restantes ou secondes affichées < 2 min.
18. **`app/api/admin/notifications/route.ts:258, 277`** — `severite: "info"` pour « Nouveau client » et « Nouvelle commande » mais le toast d’information s’affiche chez un opérateur qui ne surveille pas la boutique → sévérité filtrable dans les préférences (déjà le cas côté `support` uniquement, pas par sévérité).
19. **`panneau-facturation.tsx:74, 170-179`** — double messaging « données indisponibles » (KPI « — » + `notice`) et « Les factures impayées ne sont pas tronquées » redondant sur 3 lignes → un seul bloc de contexte, plus court.
20. **`registry` (`registre-admins.tsx:312-315`)** — gestion colonne « Gestion » sur mobile déjà traitée via `carteMobile={{ colonnes: ["etat", "gestion"] }}` → vérifier que `TableauDonnees` applique aussi la carte sur les autres onglets (`tableau-sites` n’utilise pas `carteMobile` → colonnes poussées hors cadre sur téléphone).

---

## 6. Constats par écran

### 6.1 En-tête et chrome (`admin-dashboard.tsx`)
- **Positif** : faux centrage évité, `BandeauExpiration` bien conçu (repli caché tant que rien à dire, `role="status" aria-live="polite"`, bouton « Rester connecté » relance une lecture autorisée = prolonge réellement la session). Thème/densité/plein écran/son en `localStorage` bien bornés ; `theme` ne bloque pas le SSR (défaut dark identique serveur/client).
- **Positif** : `h1 visually-hidden` = libellé d’onglet courant ; FilAriane `Centre de contrôle › <onglet>` ; `compteurOnglet` 99+ dans la barre basse et sur le bouton feuille (`totalEnAttente`) — bonne découverte mobile.
- **Négatif** : message rouge sur annulation du code (cf. P-03) ; `erreurInitiale` + `ChargementConsole` plein écran sans squelette structuré ; timer d’auto-relecture visible (« Auto · 43 s ») mais aucun avertissement quand `busy` bloque la cadence (le menu dit pourtant « En pause tant que cet écran n’est pas visible, et pendant une écriture » — bien).
- La **feuille des sections** mobile (`feuilleSections`) est solide : focus trappé, Échap, voile cliquable, `boutonSectionsRef.current?.focus()` au retour, fermeture au flip ≥ 901 px. Seul manque : `aria-expanded` gère bien, mais le bouton affiche `visually-hidden` correctement ; **le compteur de la barre basse n’est lisible que visuellement** — ok car label texte, acceptable.

### 6.2 Vue d’ensemble (`accueil.tsx`)
- KPI conditionnés par rôle (`clients.view`, `sites.view`, `support.view`, `billing.view`) ; `facturationIndisponible` passe par la note (« — ») plutôt qu’un faux 0 — **correct**.
- `rejet Jetons fournisseurs` : l’« anciennete » des jetons GitHub/Vercel avec échéance 90 j — bien placée ici.
- Le bloc « Traitement » (lignes ~281-310) répète les mêmes libellés de mesure que les KPI avec une action par ligne — cohérent ; mais deux boutons « Réessayer » différents pour le même objet (page/journal) : pattern `nouvelEssai` à généraliser (cf. P constats 16).
- Aucune **horodatage de fraîcheur** des KPI mesurés n’est affiché : l’opérateur ne sait pas à quand datent les mesures affichées (le latence est dans le rapport santé, pas sur la page).

### 6.3 Synthèse (`panneau-resume-executif.tsx`) — voir C1
- En sus : `sites_joignables` en `ton="neutre"` sans variation (`X/Y` en neutre même à 0/Y), icône `boutique` réutilisée pour « Sites joignables » alors qu’elle désigne une boutique ; phrase « Clients distincts vus par les journaux d’activité… » correcte mais dense.

### 6.4 Synthèse propriétaire (`panneau-assistant-proprietaire.tsx`)
- 404 → `masque` → `return null` : la vue entière se retire sans laisser d’indice — **par design**, commenté et vérifié (`route.ts:38-39`).
- « Philippe » en dur (P-07). `Mémo privé` en `localStorage` (`mgs.assistant.notes`) : jamais envoyé, jamais partagé — comportement honnête et annoncé (« Stocké uniquement sur ce navigateur »).
- `heureVerrouillage()` n’affiche que l’heure (pas le jour) : un verrouillage « demain 03:00 » se lit « 03:00 » → afficher la date si ≠ aujourd’hui.
- Le signalement des comptes en échec pointe vers « le registre » mais le lien n’existe pas (texte seul) → bouton « Ouvrir le registre » si le rôle le permet.

### 6.5 Sites & tableau-sites (`tableau-sites.tsx`, `fiche-site.tsx`)
- Édition d’adresse (`setEdition({ site, champ: "adresse" … })` ligne 1164-1167, modale `dialogueEdition` globale) : formulaire borné, `input[type=url]`, erreur de `adresseCompatibleAvecProjet` affichée avant écriture — **bon**.
- Suspension complète : `confirmerArchivage` → `inventaireSuspension(site.id)` d’abord, inventaire des URL qui seront bloquées, motif + commentaire requis (`selectMotif`), puis `onChangerArchive` ; le message dit clairement ce qui survit (dépôt, projet, données) et ce qui est vérifié (HTTP réel). **Excellente séquence pour une action irréversible.**
- Liste dense : KPI « Sites correspondants », « En service » (avec % de la page vs de la base — mentionné explicitement), colonnes triables. Sur mobile, aucune `carteMobile` déclarée (contrairement à `registre-admins`) → la colonne « Gestion » et la table principale déborderont latéralement : voir constat §5-20.
- `csv exporter` OK ; `copierIdentifiants` avec feedback `copie` OK.

### 6.6 Facturation (`panneau-facturation.tsx`, `admin-billing.tsx`)
- Le panneau explique **pourquoi** la liste des factures n’est pas dupliquée (factures impayées paginées côté serveur, total base entière annoncé) — usage sain du commentaire. Les KPIs disent « espaces affichés » + « sur toute la base » — l’opérateur sait de quoi il parle.
- « — » pour l’indisponible au lieu de 0 : correct ; mais le ton Orange du KPI « Factures impayées » dépend de `facturesImpayees ?` (0 = neutre) → OK.
- `AdminBillingPanel` `!billing.disponible` → panneau « Facturation indisponible » avec « Réessayer la lecture » — correct ; le bandeau global `billing_configured === false` (`admin-dashboard.tsx:2073`) dupliquerait l’information en texte strict (« Vérifiez la configuration dans l’onglet Facturation » — lequel existe encore, contrairement à mon hypothèse initiale, puisque `lireFacturation` renvoie `disponible:false` et non `null`) → supprimer l’un des deux messages (dédoublonnage).

### 6.7 Mon agence / Vitrine / Annonces (`admin-agency*.tsx`, `admin-vitrine.tsx`)
- Progression des offres (Monter/Descendre) avec position affichée, suppression/masquage par confirmation — gestes non destructifs sans modale : **bon équilibre**.
- Les formulaires (`admin-agency-config.tsx:605-829`) ont des labels réels reliés par `htmlFor`/`id`, switches avec `<label className="switch">` : correct ; `aria-label` sur flèches monter/descendre (lignes 1525/1541) : correct.
- Messages côté agence passent par le drawer centré (`Drawer presentation="centre"`, a99db38) : en desktop OK ; en mobile « plein écran » présumé via CSS — non vérifié visuellement.

### 6.8 Support (`panneau-demandes.tsx`)
- Filtres par file (demandes/tickets), CSV export, suivi de dossiers (`SelecteurSuivi`) — dense mais cohérent ; les deux listes ont leur pagination serveur silence. Compteurs `support` agrégés (tickets + demandes) dans `compteursOnglets` — cf. P-08.

### 6.9 Accès plateforme / code personnel (`menu-compte.tsx`, `reauthentification.tsx`, `registre-admins.tsx`, `code-segmente.tsx`)
- Le flux « code oublié ? Demandez à un autre administrateur » est écrit (`menu-compte.tsx:199`) — bon.
- Le dialogue segmenté est accessible (input unique + cases `aria-hidden`, `aria-label`, `aria-describedby`, focus trap, Échap ferme, focus restitué au déclencheur) — **très bon**.
- C2 : le dialogue se déclenche trop souvent ; et `DialoguePhraseSecurite ownerAccount` change le texte (« protège les actions sensibles de votre compte » vs « … sensibles ») — nuance correcte.
- `registre-admins.tsx` : `carteMobile={{ titre, colonnes: ["etat","gestion"] }}` : bon pour Accès ; à répliquer ailleurs.

### 6.10 Notifications / cloche — voir C2, P-05, RX-02, RX-08, P constats 3-6
- Structure saine (à traiter/déjà lues, `sources_indisponibles` nommées en clair : « Liste incomplète : les sources … ne répondent pas », fonction `cible` typée et **validée** (`lireCibleAlerte`), pings 30 s/120 s).
- Le PATCH pour « marquer lu » exigeant le code est **le** défaut de ce bloc.

### 6.11 Journal, activité, sécurité
- `AdminJournal` : filtres serveur, mono/export CSV — côté console dense mais complet ; `AdminSecurite` : matrice de permissions explicite par rôle (absence d’implication « lecture < admin » assume) ; la page transparence des variables n’affiche jamais les valeurs. Cohérence trouvée partout.

### 6.12 Écrans jamais montés (« préparés pour la prod »)
- `telemetrie-cockpit.tsx:25` (`TelemetrieCockpit`) : exporte un composant de télémétrie ; **aucun import** dans le dépôt (vérifié). Le test `tests/admin-shell-reference.test.mjs` en interdit même la présence dans le tableau de bord.
- `plateforme-avancee.tsx:56` (`PlateformeAvancee`) : rendu complet (santé, métriques, alertes, jobs, workflows, sauvegardes) ; **jamais monté** ; `fetch` en `Promise.all` sur six routes ; le **catch n’avale pas les 6 erreurs séparément**, mais `/api/v1/monitoring/metrics` répond du **texte Prometheus** (`content-type` text) → `r.json()` lève → `erreur` globale → panneau « Erreur de chargement ». Un écran « prod » qui ne peut pas marcher, et qu’on ne voit pas : **P-04**.
- En parallèle, `BaseDeDonneesProduction` est montée (Développement, ligne 575) et **documentée** : « Base de donnees de production, pilotee depuis le centre de controle… Le franchissement du portillon est reserve au proprietaire (permission `production.deploy`), sous code personnel, et journalise. » — c’est le pattern à imiter pour les deux autres.

### 6.13 Mobile (< 900 px, « gate mobile » de la barre basse)
- La barre basse montre les onglets défilables + le bouton « Toutes les sections » avec le total d’« en attente » (sites injoignables + support). C’est une vraie découverte des tâches, mais : (a) **16 onglets × 108 px** défilables masquent la structure réelle en groupes ; la feuille est le seul endroit où les groupes (`Accueil`, `Clients et sites`…) sont lisibles ; (b) `boutonReductionNavigation` (repli bureau) est caché < 901 px, cohérent ; (c) `topbarRecherche` passe en ordre 3 < 640 px, `accountActions` compacté < 560 px : correct ; (d) target `--cible-tactile: 44px` respecté sur les boutons d’icône clés ; (e) **tables sans carteMobile** (tableau-sites, pannel-facturation, panneau-demandes) déborderont : scroll latéral serveur ou dégradation par cartes à prévoir. **Verdict : la vue mobile est utilisable mais en dessous de la barre bureau, et aucune décision unique n’est prise pour les tableaux.**

---

## 7. Typographie, espacement, hiérarchie — écarts mesurés

| Domaine | État mesuré | Écart |
|---|---|---|
| Tailles littérales | 156×12px, 45×13px, 39×11px, 27×10px, 23×12.5px, 11×11.5px, 10×10.5px, 6×9px, 6×13.5px, … (**21 valeurs distinctes**, dont 9,5/8/17/23/28px uniques) | `--ui-text-*` (12, 13, 14, 16, 20, 24) couvrent presque tout ; les demi-pixels (12.5, 11.5, 10.5) ne figurent nulle part |
| Espacement | `--espace-*` (globals.css:87-93) **et** `--ui-space-*` (tokens.css:2-8) : mêmes valeurs, deux noms ; `liste-espaces.tsx` mélange `var(--ui-space-3)` et la console `var(--espace-3)` | Un seul préfixe (suggestion : alias `.ui-*`), ou lint interdisant l’un des deux |
| Titres | `EnTeteConsole` h2 24px ; `.panneauTitre h3` 15px ; `accueil` panneau `h3` ; `console.module.css:483-518` trame 24/22px mobile | Hiérarchie h1 visually-hidden → h2 onglet → h3 panneau cohérente, mais superficielle (voir « au dernier sonde », notes 12-15px non alignées) |
| Graisse | `font-weight: 550` (fil-ariane `aria-current` via tokens.css `.ui-breadcrumb [aria-current="page"]`) vs 500/600/700 ailleurs | Graisses non contraintes par jetons |
| Mono | `var(--font-mono)` pour valeurs techniques — cohérent partout | — |
| Radius | `--rayon: 8px` / `--ui-radius` / `tokens` — alignés | — |
| Couleur | `--muted #a0a5ad` sur `#111315` ≈ 7:1 ; sur `--surface-3 #212429` ≈ 6:1 — conforme aux tests `design-contraste-muted` | — |

**Hiérarchie informationnelle** : la console est exemplaire sur « ce qui demande un geste d’abord » (À traiter, compteurs nav, KPI orange/rouge). Le point faible est la **cohérence d’échelle**, pas la structure.

## 8. Accessibilité — labels accessibles et tooltips

- **Labels** : tous les contrôles de filtre portent un label relié (`BarreEspaces` : `ChampRecherche libelle=` + `label htmlFor={etat-espaces-${suffixe}}`) ; préférences cloche en `<label className="optionPreference">` englobant l’input ; formulaires agence en `htmlFor/id` — bien.
- **Tooltips (`title`)** : presenter les gestes (`title="Marquer comme lue"` + `aria-label` ; `title="Cadence d'actualisation automatique"` sans aria-label — le select a `aria-label` en parallèle, double mais pas contradictoire) — cohérent globalement. **Incohérence résiduelle** : `menu-options.tsx:199,232` `<kbd>⌘…` affichés sur Linux/Windows (cf. P-10) ; `boutonReductionNavigation` : `aria-label="Navigation compacte"` + `title="Étendre/Réduire la navigation"` corrects.
- **Focus visibles** : gardés partout (`outline: 2px solid var(--focus)`, `.editionSite input:focus-visible`, `panneau:focus-visible`) ; exceptions : `components/admin/console-ui.tsx` `role="group"` sans focus, ok.
- **Annonces** : toasts `role` via `useToast` ; bandeaux expiration/hors-ligne en `role="status"/"alert"` ; erreurs onglet en `role="alert"` ; accueil journal en `role="alert"` ; KPIs muets (pas d’annonce — acceptable, chiffres décoratifs).
- **Focus perdu** : fermeture de la cloche au clic extérieur → focus au body (constat 6) ; fermeture de la feuille → focus rendu à `boutonSectionsRef` (correct) ; fermeture du dialogue de code → focus restitué au déclencheur (`restituerFocusDeclencheur`) — exemplaire.
- **`title` qui ment** : `navigation-onglets.tsx:236-240` affiche `title` avec `hintRaccourciOnglet` = « Alt + n » selon la *position visible* — correct et testé, à ne pas casser en ajoutant des onglets.

## 9. Composants absents, mal libellés, alertes manquantes, doubles contrôles

**Absents** :
- Barres de fraîcheur (« relevé à HH:MM ») sur Vue d’ensemble / Synthèse (seules `panneau-assistant-proprietaire.tsx:492` et `resume-executif` affichent une note, jamais l’heure).
- Lien explicite « Ouvrir le registre » / « Ouvrir les préférences de livraison » dans l’assistant propriétaire (texte sans lien).
- Compteur par onglet pour **factures impayées** et **demandes de prestation « nouvelle »** (cf. P-08).
- CarteMobile systématique pour tableaux console (cf. constat §5-20).

**Mal libellés** :
- « Suspendre » / « Archiver » / « Sécuriser les liens » / « Suspendu » / « Archivé » (5 termes pour 3 périmètres, cf. P-06) ;
- « Modifier mon code de sécurité » (menu) vs « La phrase n’a pas pu être modifiée. » (toast) vs route `/api/admin/security-phrase` vs header `x-admin-security-phrase` (cf. constat 8) ;
- « Un dernier sonde » (constat 1), « Boutique » comme icône pour « Sites joignables » (constat 6.3) ;
- Menu Options affiche `⌘⇧K` / `⌘P` universellement (P-10) ;
- Assistant affiche « Assistant personnel · Philippe » (P-07).

**Alertes manquantes** :
- Aucune alerte si toutes les sources de la cloche sont muettes **et** qu’aucune préférence n’est la cause (`sources_indisponibles` est affiché — bien — mais pas quand il n’y a pas d’alerte à afficher ? En fait si : `!erreur && sourcesIndisponibles.length > 0` s’affiche toujours — c’est bien) ;
- **Aucune alerte distincte quand la session est sur le point d’expirer** au-delà du bandeau — le bandeau lui-même suffit ; mais `BandeauExpiration` n’apparaît que si `derniereActiviteMs !== null` et une fenêtre de 10 min : sur une console inactive 59 min, rien n’avertit avant les 10 dernières minutes — acceptable, à documenter ;
- Pas d’alerte « certificat domaine expiré < 30 j » dans la nav (mesuré nulle part ; `domain_expires_at` existe dans le tableau-sites avec édition — la sonde cloche ignore les domaines).

**Doubles contrôles** :
- `Actualiser` (bouton) + `R` (raccourci) — assumé, documenté, ok ;
- `Actualiser` (bouton) + bascule `Auto` + select cadence — un seul groupe, bien conçu ;
- Son : menu Options + `M` + palette (`action-son`) — trois portes vers la même préférence, cohérentes ;
- **Piège réel** : `Actualisation auto` dit « relit l’onglet ouvert », alors que `rafraichir()` relit toujours `metrics` + sections de l’onglet — conforme, mais le libellé du bouton sur Focus annonce « (R) » alors que `R` n’est pas `aria-keyshortcuts` (il est sur un autre bouton — vérifié `admin-dashboard.tsx` `title="Relire les mesures et cet onglet (R)"` avec `aria-keyshortcuts="r"` — correct).

---

## 10. « Écrans préparés pour la prod » — état réel

| Écran | Montage | Fonction | Verdict |
|---|---|---|---|
| `BaseDeDonneesProduction` | Montée, Développement | Workflows GitHub migrations/sauvegarde, statut des runs, code personnel + `production.deploy` | **Correctement câblée** — seul exemple complet de « portillon prod » |
| `PlateformeAvancee` | **Jamais monté** | Santé/métriques/alertes/jobs/workflows/sauvegardes | **Mort + cassé** (P-04) |
| `TelemetrieCockpit` | **Jamais monté** (interdit de l’importer par test) | Télémétrie cockpit | **Mort** |
| `OngletsPlateforme` (« Accès plateforme » + « Paramètres plateforme ») | Monté, `onglet="registre"` | `AdminRegistre` + `ConfigurationPublication` (comptes fournisseurs) | Monté mais **l’onglet nav ne s’appelle « Accès plateforme » que via `TABS.label`** — son second sous-onglet « Paramètres plateforme » n’apparaît nulle part ailleurs : découvrable par accident |
| `virtual` « écran de chargement prod » | `ChargementConsole` | — | OK |

---

## 11. Ce qui est déjà très bon (à ne pas casser)

1. Granularité des frontières d’erreur par onglet (`OngletErrorBoundary`) + états d’échec d’onglet dédiés (`echecOnglet`, `ongletEnEchec`).
2. Segmentation du step-up (`CodeSegmente` accessible) ; focus restitué au déclencheur ; rôle propriétaire exempté du verrou de manière explicite.
3. `CentreNotifications` : logique de dédup par clé, générations anti-course, lecture en arrière-plan conditionnelle aux notifications de bureau, « Liste incomplète : la source X ne répond pas » — à garder.
4. Sélecteurs d’espaces unifiés (`BarreEspaces` une implémentation pour 4 onglets) — fin des doublons signalés dans le docblock.
5. États vides nommés (`EtatVide` avec titre = ce qui manque) ; pagination serveur partout ; aucun calcul navigateur de montants.
6. Mesures et compteurs de nav tirés de la même lecture que le bandeau, filtrées par rôle — pas de seconde source.
7. Édition d’URL de site : blocage préventif (`adresseCompatibleAvecProjet`) + confirmation avec inventaire des URL avant suspension complète.
8. Feuille mobile (focus trap, Échap, fermeture ≥ 901 px).

---

## 12. La suite complète à vérifier (plan de revue follow-up)

**Bloquants à confirmer avant mise en prod** :
1. Exécuter/démontrer le chemin d’erreur de `/api/admin/resume-executif` (503) et vérifier que **P-01** est bien reproductible (1 clic = squelette infini) — test manuel + test `.test.mjs` dédié.
2. Compter combien d’appels `fetchAvecReauthentification` déclenchent aujourd’hui un 428 en production (journaliser les codes sur une semaine) — mesurer P-02/P-03 au réel.
3. Vérifier que `/api/admin/sites/deploy` et `/api/admin/sites/readiness` exigent bien le step-up (502/428) côté serveur, et que la **sonde** de readiness n’est pas appelée sans rôle `development.view`.
4. Confirmer en navigateur mobile 390×844 la barre basse + feuille, sur les 3 rôles (`lecture`, `admin`, `superadmin`).

**À auditer en profondeur ensuite** :
5. `admin-agency-config.tsx` (1 621 lignes) et `admin-agency-requests.tsx` (1 972 lignes) — formulaires agence : validation, i18n, erreurs, switches accessibles.
6. `admin-billing.tsx` (1 446 lignes) — cycle complet facture : émission, `billing_action` (marquer payée), rejeu, reçus : step-up sur **chaque** action de facture (coût ×10 par clôture mensuelle).
7. `provisionner-site.tsx`, `operations-site.tsx`, `inventaire-fournisseurs.tsx` — console développeur : mêmes patterns step-up ?
8. `editeur-code.tsx` (3 300 lignes) — CodeMirror vs moyen : clavier, `Escape`, step-up avant commit/PR.
9. `admin-vitrine.tsx` — éditeur vitrine + publication (step-up ? confirmation ? aperçu avant publication).
10. `tests/` — ajouter : « pas de font-size littérale », « tableau console → carteMobile », « annulation dialogue ≠ toast rouge », « Réessayer Synthèse relit », « pas d’écran jamais monté ».
11. Accessibilité : passer la cloche, la feuille mobile et le dialogue de code à un lecteur d’écran (NVDA/VoiceOver) — vérifier `role="dialog" aria-label` et annonce du compteur.
12. Performance : mesurer le bundle de la coquille (dynamic imports) et la sonde 60 s/120 s avec 10 onglets ouverts dans 10 onglets de navigateur.
13. Sécurité : la route `security-phrase` GET permet à tout admin (`dashboard.view`) de lire **l’existence du code maître propriétaire** (`emails = [adresse, ADMIN_PROPRIETAIRE_EMAIL]`, `codeMaitreDisponible`) — confirmer que c’est voulu.
14. UX rédaction : revue des libellés contre la règle « utilisateur ou technique ? » (ex. « Suivi de domaine », « Jetons GitHub », « sonde ») — vocabulaire mystérieux pour un propriétaire non technique.

**Mesures à prendre** :
15. Étendre `compteursOnglets` (factures impayées, prestations `nouvelle`) — P-08.
16. Migrer les tailles de police/espacement vers les jetons — P-09.
17. Décision produit sur `PlateformeAvancee` (monter ou supprimer) — P-04.
18. Fenêtre de grâce de session pour le step-up (ex. 5 min) ou exemption lecture — P-02/P-03.

---

## 13. Annexes

### A. Fichiers lus (extraits ou en entier)
`components/admin-dashboard.tsx` (2 577 l — sections 1-400, 455-500, 770-830, 860-1135, 1560-1700, 1700-1982, 1980-2330), `components/admin-dashboard.module.css` (sections @media 640/700/760/900/1180), `components/admin/{centre-notifications, menu-compte, menu-options, liste-espaces, panneau-facturation, panneau-resume-executif, panneau-assistant-proprietaire, bandeau-expiration, son-alertes, onglet-error-boundary, onglets-plateforme, navigation-onglets, aide-raccourcis, reauthentification, clavier, etat-vue, vues, console-ui, base-de-donnees-production, plateforme-avancee, onglets-plateforme, contrat, accueil}.{tsx,ts,module.css}`, `components/{admin-billing, admin-agency, admin-agency-config}.tsx` (extraits), `components/ui/{etat-vide, alerte, tokens.css}`, `app/api/admin/{route, notifications/route, resume-executif/route, assistant-personnel/route, security-phrase/route, sites/deploy/route, sites/readiness/route, v1/monitoring/metrics}.ts`, `lib/{admin-step-up-http, admin-step-up-partage}.ts`, `app/globals.css` (jetons). Tests consultés : `tests/admin-mobile-toolbar.test.mjs`, `tests/admin-shell-reference.test.mjs`.

### B. Routes citées
- `/api/admin/notifications` GET+PATCH — cloche (P-02/P-03 : PATCH ligne 749).
- `/api/admin/resume-executif` GET — synthèse (C1).
- `/api/admin/assistant-personnel` GET — propriétaire (P-07).
- `/api/admin/sites/deploy` POST — provisionnement + step-up (l. 1263).
- `/api/admin/sites/readiness` GET — sonde de joignabilité (nommée dans l’énoncé).
- `/api/admin` (racine) — toutes les sections + mutations (l. 1576, 2071, 2474).
- `/api/v1/monitoring/metrics` — Prometheus text, incompatible avec `PlateformeAvancee`.

### C. Limites de cet audit
Aucune exécution ; la « reprise cosmétique » de la hiérarchie typo n’est pas chiffrée en occurrences par fichier ; le résultat sur un navigateur réel (controles, contrastes) n’a pas été vérifié ; les traductions en anglais pour les clients internationaux sont hors périmètre (console FR only, confirmé par les libellés).
