# Vérification design mesurée — centre de contrôle MGS

Audit et corrections ciblées de la surface de design partagée (§10.8 / §10.10).
Branche : `agents/design-proofs` · Date : 2026-11-16 · Portée : primitives UI
(`components/ui/`), bandeau console partagé (`components/admin/`), `app/globals.css`,
`app/cockpit-design.css`.

**Aucune refonte visuelle n'a été faite.** Les corrections sont de trois ordres :
agrandissement de cibles tactiles sous 44 × 44 px sur des boutons icônes partagés,
normalisation de couleurs de texte accentué (`var(--primary)` → `var(--primary-texte)`),
et ajout de tests de preuve. Aucun jeton existant n'a été retouché dans sa valeur.

Méthode des contrastes : calcul WCAG 2.1 sur les valeurs hex extraites de
`app/globals.css` (luminance relative, ratio (L₁ + 0,05) / (L₂ + 0,05)).
Ce ne sont **pas** des mesures en navigateur ; voir « Non prouvé » en §9.

Seuils retenus : texte normal AA = 4,5 · texte large AA = 3,0 (≥ 18,66 px ou gras ≥ 14 pt) ·
non-texte (icônes, focus, aplats) = 3,0.

---

## 1. Tableau des contrastes mesurés (les deux thèmes)

### Thème sombre (`:root`) — surfaces `#0b0c0e` / `#111315` / `#181a1d` / `#212429`

| Paire                                            | Ratio    | Seuil           | Verdict                                                              |
| ------------------------------------------------ | -------- | --------------- | -------------------------------------------------------------------- |
| ink `#f3f4f6` / fond                             | 17,78    | 4,5             | ✔ AA                                                                 |
| ink / surface                                    | 16,92    | 4,5             | ✔ AA                                                                 |
| ink-doux `#c6c9ce` / surface                     | 11,21    | 4,5             | ✔ AA                                                                 |
| muted `#a0a5ad` / fond                           | 7,90     | 4,5             | ✔ AA                                                                 |
| **muted / surface**                              | **7,52** | **4,5**         | **✔ AA** (vérifié aussi par `tests/design-contraste-muted.test.mjs`) |
| muted / surface-2                                | 7,04     | 4,5             | ✔ AA                                                                 |
| info `#60a5fa` / surface                         | 7,32     | 4,5             | ✔ AA                                                                 |
| success `#4ade80` / surface                      | 10,69    | 4,5             | ✔ AA                                                                 |
| warning `#d9a64e` / surface                      | 8,44     | 4,5             | ✔ AA                                                                 |
| danger `#f87171` / surface                       | 6,73     | 4,5             | ✔ AA                                                                 |
| primary-texte `#e3a181` / surface                | 8,58     | 4,5             | ✔ AA                                                                 |
| primary `#a85f3e` / surface (remplissage)        | 3,88     | 3,0 (non-texte) | ✔ 1.4.11                                                             |
| sur-accent `#ffffff` / primary (bouton primaire) | 4,80     | 4,5             | ✔ AA                                                                 |
| sur-accent / primary-vif `#945236` (survol)      | 5,97     | 4,5             | ✔ AA                                                                 |
| sur-succes `#0b0c0e` / success                   | 11,23    | 4,5             | ✔ AA                                                                 |
| sur-danger `#0b0c0e` / danger                    | 7,07     | 4,5             | ✔ AA                                                                 |

### Thème clair (`[data-theme="light"]`) — surfaces `#f6f7f9` / `#ffffff` / `#f3f4f6`

| Paire                                            | Ratio    | Seuil   | Verdict                                                              |
| ------------------------------------------------ | -------- | ------- | -------------------------------------------------------------------- |
| ink `#1a1d21` / fond                             | 15,78    | 4,5     | ✔ AA                                                                 |
| ink / surface                                    | 16,91    | 4,5     | ✔ AA                                                                 |
| ink-doux `#444b54` / surface                     | 8,82     | 4,5     | ✔ AA                                                                 |
| muted `#616973` / fond                           | 5,19     | 4,5     | ✔ AA                                                                 |
| **muted / surface**                              | **5,56** | **4,5** | **✔ AA** (vérifié aussi par `tests/design-contraste-muted.test.mjs`) |
| muted / surface-2                                | 5,05     | 4,5     | ✔ AA                                                                 |
| info `#1d4ed8` / surface                         | 6,70     | 4,5     | ✔ AA                                                                 |
| success `#15803d` / surface                      | 5,02     | 4,5     | ✔ AA                                                                 |
| warning `#8d5d16` / surface                      | 5,66     | 4,5     | ✔ AA                                                                 |
| danger `#dc2626` / surface                       | 4,83     | 4,5     | ✔ AA                                                                 |
| primary-texte `#87482f` / surface (= primary)    | 7,00     | 4,5     | ✔ AA                                                                 |
| primary `#87482f` / surface                      | 7,00     | 4,5     | ✔ AA                                                                 |
| sur-accent `#ffffff` / primary (bouton primaire) | 7,00     | 4,5     | ✔ AA                                                                 |
| sur-succes `#ffffff` / success                   | 5,02     | 4,5     | ✔ AA                                                                 |
| sur-danger `#ffffff` / danger                    | 4,83     | 4,5     | ✔ AA                                                                 |

### Focus vs surface (interface de mise au point)

`--focus: var(--primary)` dans les deux thèmes (`app/globals.css:63` sombre, `:138` clair).

| Paire                      | Ratio | Seuil        | Verdict                       |
| -------------------------- | ----- | ------------ | ----------------------------- |
| focus / surface (sombre)   | 3,88  | 3,0 (1.4.11) | ✔ indicateur de mise au point |
| focus / surface-2 (sombre) | 3,63  | 3,0          | ✔                             |
| focus / fond (sombre)      | 4,07  | 3,0          | ✔                             |
| focus / surface (clair)    | 7,00  | 3,0          | ✔                             |
| focus / surface-2 (clair)  | 6,36  | 3,0          | ✔                             |

Le focus reste un anneau de 2–3 px + `outline-offset: 2px` : il est non-textuel,
le seuil applicable est 1.4.11 (3,0), pas 4,5. En sombre 3,88 ✔ ; en clair 7,00 ✔.

**Correction d'une mesure antérieure** : la note d'orchestration listait « danger 7,32/4,83 ».
Mesuré ici : danger sombre 6,73 (`#f87171` sur `#111315`) ; 4,83 est le ratio du **clair**
(`#dc2626` sur blanc). 7,32 correspond à info sombre. Aucune de ces paires n'échouait.

Complément d'audit : `danger-foncé #fca5a5` sur `danger #f87171` = 1,46 — c'est la
border de survol du bouton danger, un contour décoratif sur aplat (non-texte,
pas de seuil WCAG applicable). Signalé pour mémoire, non modifié.

---

## 2. Confirmation et Drawer : focus trap + Échap (re-vérifié)

| Assertion                                                               | Preuve                                                                                                                                                                                                              |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Piège de focus (Tab / Maj+Tab bouclent, focus ramené dans la boîte)     | `components/ui/confirmation.tsx:113-132` (`piegerFocus`, listener `keydown` sur la boîte)                                                                                                                           |
| Échap annule la confirmation (sauf écriture en cours `enCours`)         | `confirmation.tsx:133-150`                                                                                                                                                                                          |
| Focus rendu au déclencheur à la fermeture                               | `confirmation.tsx:99-106`                                                                                                                                                                                           |
| `role="dialog"` + `aria-modal="true"` + `aria-labelledby`/`describedby` | `confirmation.tsx:155-162`                                                                                                                                                                                          |
| Trap + Échap + restauration de focus du Drawer                          | `components/ui/drawer.tsx:6` (`FOCUSABLE`), `:54-76` (`handleKeyDown`), `:37` (capture), `:79-83` (restauration), `:88-92` (voile)                                                                                  |
| `prefers-reduced-motion` dans les deux feuilles globales                | `app/globals.css:159` (global, `animation-duration: 0.01ms !important`), `:1509`, `:1691` ; `app/cockpit-design.css:1806`, `:2044`, `:2600` ; `components/ui/tokens.css:262` ; hook `hooks/use-mouvement-reduit.ts` |

Re-vérifié : présent et cohérent. Test dédié ajouté (§6) : `tests/design-mouvement-reduit.test.mjs`.

---

## 3. Vérification grep `color: var(--primary)` en texte

### Avant cette branche (état `origin/master` 1e0a08a)

```
grep -rn "color: var(--primary)"  →  32 déclarations de couleur de texte/icône (propriété `color:`, hors border/accent/fond)
grep -rn "color: var(--primary-vif)" → 12 déclarations de couleur de texte
```

En thème sombre, `--primary: #a85f3e` sur `--surface: #111315` = **3,88 — échec AA texte**
(seuil 4,5). En clair, `#87482f` sur blanc = 7,00 (conforme). `--primary-vif: #945236`
sur surface sombre = 3,12 (échec également). Le token `--primary-texte`
(`#e3a181` sombre / `#87482f` clair) existe précisément pour le texte accentué
et donne 8,58 / 7,00 — conforme dans les deux thèmes.

### Après (cette branche)

```
grep -rEn "(^|[^-])color:\s*var\(--primary(-vif|-profond)?\)" --exclude-dir=node_modules -r .
→ aucune sortie (code 1)
```

Les 44 déclarations listées en annexe A sont passées à `color: var(--primary-texte)` —
changement mécanique de nom de jeton, **zéro retrait de règle, zéro changement de taille/police**.
En clair la substitution est visuellement nulle (`--primary-texte` ≡ `--primary` = `#87482f`).
Le bouton primaire garde `color: var(--sur-accent)` sur aplat primaire (4,80 sombre / 7,00 clair) : non touché.
`accent-color`, `border-*`, `outline`, `box-shadow` en `--primary` : hors sujet (non textuels), non touchés.

Deux catégories conservées en `--primary` n'existent plus du tout : les 44 sont toutes en
`--primary-texte`, y compris les 10 icônes `currentColor` (iconeOnglet, raccourcis…) qui, elles,
satisfaisaient déjà 1.4.11 (3,88 ≥ 3,0) mais sont harmonisées avec le reste — changement inerte
(8,58 ≥ 3,0).

**Verdict grep demandé : 0 usage de `color: var(--primary)` / `var(--primary-vif)` en texte.** ✔ PROUVÉ

### Annexe A — les 44 déclarations modifiées (fichier:ligne avant → après)

| Fichier (avant)                                          | Ligne(s)                      | Sélecteur                                                                                                                                   |
| -------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/cockpit-design.css`                                 | 1944, 1955                    | `.ui-chargement--mini .ui-chargement-titre`, `.ui-chargement-detail`                                                                        |
| `components/admin-dashboard.module.css`                  | 304, 1529, 1912               | `.iconeOnglet` (onglet actif), `.assistantProposition summary`, `.boutonSections[aria-expanded="true"]`                                     |
| `components/admin-journal.module.css`                    | 168                           | `.boutonDetail:hover`                                                                                                                       |
| `components/admin-recherche.module.css`                  | 119, 129                      | `.plus` (bordure pointillée, texte), `.plus:hover`                                                                                          |
| `components/admin-vitrine.module.css`                    | 233, 254, 340                 | `.apercuAccent`, `.apercuLien`, `.apercuSeo strong`                                                                                         |
| `components/admin/accueil.module.css`                    | 387, 421                      | `.raccourci:hover .iconeRaccourci`, `.chevronRaccourci`                                                                                     |
| `components/admin/base-de-donnees-production.module.css` | 66                            | `.run a`                                                                                                                                    |
| `components/admin/centre-notifications.module.css`       | 139, 146, 480, 527            | `.lienAction`, `.lienAction:hover`, `.ligne:hover .titre`, `.lienExterne`                                                                   |
| `components/admin/comptes-fournisseurs.module.css`       | 84                            | `.lienJeton`                                                                                                                                |
| `components/admin/editeur-code.module.css`               | 70, 201, 541, 678, 808        | `.actionsEntete a`, `.erreurPhrase button`, `.actionsCarte a/button`, `.iconeDossier`, `.indicateurModifie`                                 |
| `components/admin/fiche-site.module.css`                 | 88, 148, 324, 351, 394        | `.logoSite`, lien étroit, `.lienIntegration`, `.detailIntegration a:hover`, `.integrationListe a:hover`                                     |
| `components/admin/guide-centre-controle.module.css`      | 105, 414                      | `.scenario h3 span`, `.quizNumero`                                                                                                          |
| `components/admin/inventaire-fournisseurs.module.css`    | 44                            | `.actions a`                                                                                                                                |
| `components/admin/panneau-developpement.module.css`      | 230, 285                      | `.detailEntete a`, `.detailListe a:hover`                                                                                                   |
| `components/admin/panneau-sites.module.css`              | 188, 542, 578, 696, 874, 1104 | `.kpiIconeBleu`, `.flecheTri`, `.avatar[data-type="boutique"]`, `.lienSite`, `.boutonMenuActions:hover/[aria-expanded]`, `.banniereLiens a` |
| `components/admin/sante-plateforme.module.css`           | 261, 284, 304                 | `.lienSite`, `.actionSite:hover`, `.mesures strong`                                                                                         |
| `components/admin/vues.module.css`                       | 62                            | `.lien`                                                                                                                                     |

Notes de classification (pour honnêteté d'inventaire) :

- `.mesures strong` (texte large 20 px gras) et `.apercuAccent` (titre héros ≥ 25,6 px) passaient déjà AA « large » (3,88 ≥ 3,0) ; normalisés aussi.
- Icônes `currentColor` (onglet actif, dossier, flèche de tri, raccourcis, kpi) : non-texte, passaient 1.4.11 ; normalisés aussi.
- `.lienAction:hover` était le seul hover à se distinguer par couleur seule : il garde le soulignement, seule teinte changée (`--primary-vif` → `--primary-texte`).

---

## 4. Audit tactile — boutons icônes partagés < 44 × 44 px

Périmètre : boutons **icônes seules** (cible cliquable = l'icône, pas de libellé visible),
partagés par la console entière. La cible retenue est `var(--cible-tactile)` = 44 px
(`app/globals.css:81`). La grille de mise en page n'a pas été modifiée (aucun
`grid-template-*` touché ; `.alerte` conserve ses colonnes).

### Corrigé (11 cibles)

| Fichier                                                                   | Élément                                                               | Avant                                                 | Après                                                                                                                                                                    |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `components/ui/bouton.tsx:67,71` + `app/globals.css:1118-1124`            | Bouton icône sans libellé (mode icône, lien ou `<button>`)            | `.ui-bouton` : `min-height: 36px`, pas de `min-width` | classe `ui-bouton--icone` : `min-width/height: var(--cible-tactile)`, `padding: 0` ; règle placée après les deux blocs `.ui-bouton` pour gagner l'égalité de spécificité |
| `app/globals.css:1163` + `components/ui/pagination.tsx`                   | Flèches « page précédente / suivante » (glyphe `‹` `›`, `aria-label`) | `.ui-pagination-btn` : 34 × 34                        | nouvelle classe `--fleche` : 44 × 44 ; les 10 numéros restent textuels, 34 × 34 inchangés                                                                                |
| `app/globals.css:1200-1209`                                               | `.ui-recherche-effacer` (croix d'effacement du champ de recherche)    | 28 × 28, `right: 6px`                                 | 44 × 44, `right: 4px` ; `padding-right` du champ 36 px → 54 px pour que le texte ne passe jamais sous la cible                                                           |
| `app/globals.css:1747`                                                    | `.ui-bandeau-fermer` (× des bandeaux/toasts)                          | 24 × 24                                               | 44 × 44                                                                                                                                                                  |
| `components/admin/menu-options.module.css:5-12`                           | Bouton « Options de la console » (bandeau)                            | 32 × 32 (mobile déjà 44)                              | 44 × 44 partout ; media query 760 px devenue redondante supprimée                                                                                                        |
| `components/admin/menu-compte.module.css:5-12` (+ media 760 px simplifié) | Bouton avatar/compte (bandeau)                                        | 32 × 32                                               | 44 × 44 ; avatar 26 px centré, inchangé                                                                                                                                  |
| `components/admin/vues.module.css:5-12, 135-150`                          | Bouton « Vues enregistrées » + `×` de suppression de vue              | 32 × 32 ; `×` ~16 × 19 (padding 0 8 px)               | 44 × 44 tous les deux                                                                                                                                                    |
| `components/admin/centre-notifications.module.css:5-18`                   | Cloche de notifications                                               | 32 × 32                                               | 44 × 44                                                                                                                                                                  |
| `…/centre-notifications.module.css:157-168`                               | `.boutonIcone` (préférences du panneau)                               | 32 × 32                                               | 44 × 44                                                                                                                                                                  |
| `…/centre-notifications.module.css:504-512`                               | `.boutonLu` (cocher « marquer comme lue »)                            | 32 × 32                                               | 44 × 44 (groupe flex `.actionsAlerte`, pas de colonne de grille touchée)                                                                                                 |
| Tokens/contrôle                                                           | Bouton secondaire / texte ≥ 44 ?                                      | hors périmètre (texte)                                | inchangé                                                                                                                                                                 |

Conséquences visuelles à signaler honnêtement : la file de toasts et le bandeau
s'épaississent (bouton de fermeture 24→44) ; c'est le prix exigé par la cible de 44 px,
aucune mise en page en grille n'est affectée.

### Conforme sans changement (vérifié)

- **Sélecteur de thème** : pas de bouton icône dédié — il vit dans Options → « Thème »,
  rangée pleine largeur, `min-height: var(--ui-target)` = 44 px (`menu-options.module.css` `.action`). ✔
- **« Actualiser » / « Auto » / recherche** : boutons texte ≥ 36 px ; au-delà de 24 px (AA 2.5.8). ✔
- **Boutons texte globaux** (`.ui-bouton`, `.ui-bouton-fantome`…) : hors périmètre « icône ». ✔
- **DoDrawer / Confirmation « Fermer »** : boutons texte. ✔
- Cibles des menus kebab du tableau des sites (`.boutonMenuActions`, `.boutonFiche`) : boutons **avec libellé** (« Options », « Fiche »), pas des icônes seules. ✔

### Trouvés, NON corrigés (justification)

| Fichier                                                                                                    | Cible                                                                                       | Raison                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `components/admin/tableau-sites.tsx:1081` / `components/admin/panneau-sites.module.css:828-843, 1390-1416` | `.boutonIcone` lien « Visiter le site » (36 × 36 desktop, 44 × 44 ≤ 620 px via media query) | Bouton icône mais **hors du périmètre console-partagé** (tableau des sites). Le desktop à 36 px est épinglé par `tests/admin-site-menu.test.mjs:43-46` (`min-height: 36px` + media queries 44 px). La densité du tableau est un arbitrage §10 ; l'élargir modifie le rapport d'aire par ligne. Recommandation : arbitrer avec le design lead avant toute modification. AA 2.5.8 (24 px) satisfait. |
| `components/admin/editeur-code.module.css:78-94, 796-805`                                                  | `.fermer` (30 × 30) et `.fermerOnglet` (28 × ~17)                                           | Éditeur de code, non partagé par la console ; en-tête dense d'onglets. Même arbitrage requis. AA 2.5.8 satisfait (28 ≥ 24).                                                                                                                                                                                                                                                                        |
| Quota `.ui-bouton--small` (30 px)                                                                          | boutons texte petits                                                                        | Texte, pas icône ; obligatoire à 44 px en mode icône depuis cette branche (classe `ui-bouton--icone`).                                                                                                                                                                                                                                                                                             |
| `.ui-tabs-list button` (36 px)                                                                             | onglets texte                                                                               | Texte ; AA 2.5.8 satisfait ; grille des onglets volontairement compacte.                                                                                                                                                                                                                                                                                                                           |

---

## 5. Focus trap / Échap / reduced-motion — statut

Voir §2. Build : `prefers-reduced-motion` est en outre appliqué au niveau global
(`app/globals.css:159`) et composant par composant (drawer, modales, squelettes,
spinner, navigation). Le test `tests/design-mouvement-reduit.test.mjs` verrouille la présence.

---

## 6. Tests automatisés ajoutés (Node, `node --test`)

| Fichier                                  | Ce qu'il prouve                                                                                                                                                                                                                                                                                                                                                                                                                                       | Résultat |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `tests/design-cible-icone.test.mjs`      | (a) `Bouton` émet `ui-bouton--icone` uniquement en mode icône sans libellé (rendu SSR via transpile TS, comme `admin-button.test.mjs`) ; (b) `globals.css` déclare `.ui-bouton--icone` avec `min-width/min-height: var(--cible-tactile)` et `--cible-tactile: 44px` ; (c) les boutons icônes partagés (cloche, préférences, cocher lu, options, compte, vues, fermer bandeau, effacer recherche, flèches pagination) utilisent `var(--cible-tactile)` | ✔ 4/4    |
| `tests/design-mouvement-reduit.test.mjs` | `@media (prefers-reduced-motion: reduce)` présent dans `app/globals.css` (avec neutralisation `animation/transition-duration: 0.01ms !important`) et dans `app/cockpit-design.css`                                                                                                                                                                                                                                                                    | ✔ 2/2    |
| `tests/design-contraste-muted.test.mjs`  | `--muted`/`--surface` **extraits de la source** pour les deux thèmes : ratio ≥ 4,5 (mesuré : 7,52 sombre / 5,56 clair) ; plus ink/surface AA dans les deux thèmes                                                                                                                                                                                                                                                                                     | ✔ 4/4    |

Commandes et sorties :

```
npx tsc --noEmit                                  → (aucune sortie, code 0)
npm run lint                                      → (aucune sortie, code 0)
node --experimental-strip-types --test tests/*.test.mjs "services/*.test.mjs" "services/site-runner/*.test.mjs"
→ ℹ tests 941 · pass 940 · fail 0 · skipped 1
```

---

## 7. Build et captures (mobile / tablette / ordinateur)

**Build** : `npm run build` (Turbopack) **échoue** dans ce worktree — cause : `node_modules` est un
lien symbolique vers le dépôt principal (instruction d'orchestration : lien en lecture seule) et
Turbopack refuse de résoudre hors racine (« Could not find the Next.js package (next/package.json) »).
En repli, `npx next build --webpack` **aboutit** : `.next/BUILD_ID = EB8lApmlfb84OmSCtOIyl`,
table des routes complète, 0 erreur de compilation. Aucune source n'a été modifiée pour ce résultat.

**Captures** (Playwright chromium 1255, `next start` sur `:3100`, `/connexion`, pleine page,
dPR 2 ; fichiers **non commités**, conservés sous `/tmp/opencode/captures/`) :

| Viewport                      | scrollWidth == clientWidth | Rendu                                                                                                                                     |
| ----------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| mobile 390 × 844 (tactile)    | 390 == 390 ✔               | carte « MGS CENTER », champ e-mail avec anneau de focus visible, bouton « Recevoir mon lien de connexion » ; aucun débordement horizontal |
| tablette 834 × 1194 (tactile) | 834 == 834 ✔               | idem, carte centrée                                                                                                                       |
| ordinateur 1440 × 900         | 1440 == 1440 ✔             | idem                                                                                                                                      |

**Non capturé et pourquoi** : les écrans authentifiés de la console (bandeau, cloche,
Options, Compte) n'ont **pas** été capturés — aucune session administrateur n'est
disponible dans cet environnement (Supabase non joignable, aucun secret, et la génération
d'un lien magique émettrait un e-mail réel). Les cibles tactiles sont donc **prouvées
statiquement** (source + tests §6) et par la build — **pas mesurées au pointeur** dans un
navigateur. Le build Turbopack par défaut n'étant pas abouti (voir ci-dessus), seule la
variante webpack a été mesurée.

---

## 8. Synthèse PROUVÉ / NON PROUVÉ

| #   | Assertion                                                                                                              | Statut                                         | Preuve                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | `muted`/`surface` ≥ 4,5 dans les deux thèmes, valeurs extraites de la source                                           | **PROUVÉ**                                     | calcul §1 + `tests/design-contraste-muted.test.mjs` (4/4)                                    |
| 2   | Toutes les paires texte de §1 ≥ AA ; texte large ≥ 3,0 ; sur-accent sur aplat primaire ≥ 4,5                           | **PROUVÉ** (par calcul)                        | §1 ; aucune mesure navigateur (voir §9)                                                      |
| 3   | 0 usage de `color: var(--primary)` / `--primary-vif` en texte après branche (32 + 12 déclarations → `--primary-texte`) | **PROUVÉ**                                     | grep §3 (code 1) ; diff `git diff -U0` = 44 lignes                                           |
| 4   | Boutons icônes partagés ≥ 44 × 44 px                                                                                   | **PROUVÉ** (statique)                          | §4 ; `tests/design-cible-icone.test.mjs` (4/4) ; étendu à `.supprimer` après premier passage |
| 5   | Confirmation + Drawer : focus trap + Échap + restauration du focus                                                     | **PROUVÉ** (lecture de code)                   | §2 ; non exercé en navigateur (§9)                                                           |
| 6   | `prefers-reduced-motion` présent dans `globals.css` et `cockpit-design.css`                                            | **PROUVÉ**                                     | §2 ; `tests/design-mouvement-reduit.test.mjs` (2/2)                                          |
| 7   | `npx tsc --noEmit` / `npm run lint` sans erreur                                                                        | **PROUVÉ**                                     | §6 sorties vides                                                                             |
| 8   | Suite Node complète : 940 pass / 941, 0 fail, 1 skip                                                                   | **PROUVÉ**                                     | §6                                                                                           |
| 9   | Application compile en production (webpack)                                                                            | **PROUVÉ**                                     | `.next/BUILD_ID=EB8lApmlfb84OmSCtOIyl`                                                       |
| 10  | Application compile avec `npm run build` (Turbopack par défaut) dans ce worktree                                       | **NON PROUVÉ / ÉCHEC ENVIRONNEMENT**           | erreur Turbopack + `node_modules` symlinke (§7)                                              |
| 11  | `/connexion` mobile/tablette/desktop sans débordement horizontal                                                       | **PROUVÉ**                                     | §7 (captures dPR 2, scrollWidth==clientWidth)                                                |
| 12  | Cibles tactiles mesurées en navigateur (CDP `getBoundingClientRect`) sur la console authentifiée                       | **NON PROUVÉ**                                 | aucune session admin possible ici (§7/§9)                                                    |
| 13  | Contraste mesuré au pixel (axe-core / couleurs de compositing réel)                                                    | **NON PROUVÉ**                                 | ratios par calcul sur jetons ; compositing navigateur non exercé (§9)                        |
| 14  | `.boutonIcone` du tableau des sites et boutons d'onglets de l'éditeur (28–36 px) ≥ 44 px                               | **NON FAIT volontairement**                    | §4 « Trouvés, NON corrigés »                                                                 |
| 15  | Focus visible au clavier sur toutes les surfaces (anneau ≥ 3,0)                                                        | **PROUVÉ** (statique, `--focus` ≥ 3,0 partout) | §1 « Focus vs surface » ; non exercé au clavier (§9)                                         |

---

## 9. Non prouvé — raisons environnementales et limites assumées

1. **Build Turbopack impossible ici** (`node_modules` symlinke, racine Turbopack). Le repli webpack est prouvé ; à re-jouer en CI où `node_modules` est réel (`npm ci`).
2. **Aucun accès à la console authentifiée** : les cibles tactiles des composants de bandeau
   (cloche, Options, Compte, vues, préférences) sont prouvées par la source et les tests, pas
   par `getBoundingClientRect`. Une session admin manuelle (ou un stockage Supabase de test)
   permettrait de le lever en ~10 lignes de Playwright.
3. **Contrastes par calcul, pas par mesure** : les ratios supposent une compositing opaque
   (surface sur fond). Les surfaces translucides (voiles, halos `color-mix` décoratifs) n'ont
   pas été auditées pixel par pixel ; elles ne portent pas de texte.
4. **`.ui-bandeau-fermer` à 44 px** modifie la hauteur des toasts : c'est voulu (cible 44 px),
   à valider en revue design.
5. **`.supprimer` des vues** était le plus petit bouton trouvé (~16 × 19 px) : corrigé à 44 px
   dans cette branche après le premier passage de l'audit.
6. **`danger-foncé` sur `danger` = 1,46** (border de survol, non-texte) : signalé, non corrigé.
7. Focus sombre 3,88 (≥ 1.4.11 mais sous le confort AA texte) : inhérent à la teinte primaire
   en aplat sombre ; non modifié (hors périmètre token, décision design requise).

---

## 10. Commandes de rejouage

```bash
cd /home/philiusdev/Projects/mgs-agents/design-proofs   # worktree de cette branche
npx tsc --noEmit
npm run lint
node --experimental-strip-types --test tests/design-*.test.mjs
node --experimental-strip-types --test tests/*.test.mjs "services/*.test.mjs" "services/site-runner/*.test.mjs"
npm run build            # échoue en worktree symlinke (§7/§9.1)
npx next build --webpack  # variante prouvée
```

Graphes utiles :

```bash
grep -rEn "(^|[^-])color:\s*var\(--primary(-vif|-profond)?\)" --exclude-dir=node_modules -r .   # → vide
grep -n "prefers-reduced-motion" app/globals.css app/cockpit-design.css
```
