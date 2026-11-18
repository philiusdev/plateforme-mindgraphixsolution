## Quoi / Pourquoi

<!-- Le problème réel, en une phrase. « Pourquoi » prime sur « quoi ». -->

## Comment vérifier

- [ ] `npx tsc --noEmit` propre
- [ ] Suite verte : `node --experimental-strip-types --test tests/*.test.mjs "services/*.test.mjs" "services/site-runner/*.test.mjs"` (962 attendus + les nouveaux)
- [ ] Migration(s) : numérotation `2026XXXXXXXXXXXX_description.sql`, `DERNIERE_MIGRATION_ATTENDUE` mis à jour dans la même PR, workflow `base-de-donnees.yml` vert
- [ ] La doc nécessaire est à jour (`docs/` ou le README concerné)
- [ ] Aucun secret, aucun reformatage de sources ; aucun client case sensible touchée sans note ici

## Risques

<!-- Ce qui peut casser, ce qui n'est pas testé, rollback = revert de la PR + sonde. -->

## Captures (si UI)

<!-- Avant / après si un onglet, un composant ou un thème change. -->
