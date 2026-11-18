# ADR 0001 — Pas de reformatage des sources : la suite assert des chaînes exactes

**Date** : 2026-11-18 · **Statut** : accepté

## Contexte

La suite (962+ tests, `tests/*.test.mjs` + `services/**`) **assert des sous-chaînes
exactes** de fichiers source (`assert.match(source, /…/)`). C'est voulu : les
invariants de sécurité (garde d'inactivité, permissions, verrous) sont auditables
dans la suite sans surcoût à l'écriture des tests.

Conséquence mécanique : Prettier/ESLint --fix sur les sources casse ces
assertions en masse (300+ rouges), et personne n'avait budgété leur réécriture
ni l'audit des remplacements.

## Décision

- **Aucun reformatage des sources**, aucune réécriture « cosmétique ».
- Formatage automatique autorisé **uniquement hors sources** : `.md`, `.json`,
  `.css`, `.yml` (livre en PR #148, 35 fichiers).
- Tout réformatage futur se fait **test par test** : on réécrit d'abord
  l'assertion, puis le code, jamais l'inverse.

## Conséquences

- Les « lignes trop longues » (rapport Herald) ne se corrigent pas en lot.
- Les conventions de style (indentation, largeur) s'appliquent aux **nouveaux**
  fichiers seulement.

## Vérification

`tests/*.test.mjs` verts à chaque merge ; PR #148 a reformatté hors sources en
/ maintenant 962/962.
