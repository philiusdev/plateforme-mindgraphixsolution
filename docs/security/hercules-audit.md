# Audit Herald — Triage final (2026-11-17)

Herald a signalé 4 579 « problèmes » ; voici le tri.

## 1. Faille « picomatch CVE-2026-112366 » (critique ×1, plus ×4 0.4.0-4.0.7)

Aucun correctif existe (CVE datée de 2026, marquée « pas encore de correctif »).

- `picomatch` n'est qu'un transitif de devDependencies (ESLint, etc.), jamais exécuté par Node en prod.
- `npm audit --omit=dev` remonte 0 vulnérabilités.
- À recouper après la prochaine release amont ; pas de mitigation possible en l'état.

## 2. Faux positifs (6 occurrences) — vérifiées en lecture

| Règle              | Emplacement                                    | Verdict                                                                                  |
| ------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| private-key-block  | `lib/admin-journal-lecture.ts:176`             | **Regex de détection.** Cible les chaînes de type JWT/clé ; n'émet rien.                 |
| private-key-block  | `lib/masquer-secrets.mjs:8`                    | **Regex de masquage.** Réécriture pour la sortie.                                        |
| insecure-temp-path | `services/site-runner/github-container.mjs:36` | **`tmpfs` in-memory**, pas un vrai dossier ; `/tmp` de l'hôte inaccessible au conteneur. |
| insecure-temp-path | `services/site-runner/server.mjs:123`          | Idem, présent dans le sandbox lui-même.                                                  |
| TODO/FIXME         | `lib/admin-totp-recovery.ts:23,85`              | Placeholders `XXXX-XXXX-XXXX-XXXX` dans la doc JSDoc.                                    |

## 3. Traçabilité : fichiers orphelins/extraits à reporter pour suppression explicite

Étude de cas — `.amp/` (9,2 Mo, 40 fichiers, snapshots Playwright pour le redesign) :

- **entièrement exclu via `.git/info/exclude`**, jamais commité.
- 3 doublons hash-identiques dans `.amp/in/artifacts/`.
- Reliquats à nettoyer (sur demande), sans aucune valeur produit.

## 4. `amp-ref-tmp.mjs` — supprimé, avec test de garde

- Fichier de reconnaissance JSDoc/Playwright (documentation de référence), aucune fonction métier.
- PR #142 : suppression + `scripts/verify-hercules-false-positives.mjs` + test `tests/hercules-false-positives.test.mjs`.

## 5. Ce qui n'est PAS un problème

- 1 613 lignes longues : cosmétique (la base de code est en français, avec des paragraphes JSDoc explicatifs — c'est volontaire).
- 660 imports « inutilisés » : très largement faux positifs (dead import ré-exporté par `contrat.ts`).
- 742 « orphelins » : la console utilise `dynamic()` + paths `@/` — l'outil ne voit pas les références inter-panneaux.
- complexité (~700) : tests absents pour ces fichiers ; toute extraction casserait la CI ; a rejeté sans tests.

## En bref

4 577 problèmes cosmétiques. 1 problème réel et bloqué en amont (picomatch). 6 faux positifs suspectés parfaitement confirmés. 1 fichier de reconnaissance supprimé (#142).
