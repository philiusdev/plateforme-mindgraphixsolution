# Test de charge leger — LOCAL uniquement

`charge-leger.mjs` sonde une URL **localhost** (50 GET par defaut, concurrence
5) et rapporte le TTFB (min / moyenne / p50 / p95 / max), le temps total et les
codes de statut. Il n'ecrit rien dans le depot.

## Garde-fous (non negociables)

- **Toute URL non-localhost est refusee** : le script sort en code 2 avant la
  moindre requete. Sont acceptes `localhost`, `127.0.0.1`, `::1`, `[::1]` et
  `*.localhost`. La production et la preproduction ne peuvent donc pas etre
  chargees par megarde ; la charge en production est NON PROUVEE a ce jour,
  et il n'est pas prevu de la mesurer sans accord explicite.
- **30 s par requete** maximum (`AbortSignal.timeout`).
- Node >= 22 requis (le fetch global est celui d'undici, avec keep-alive par
  defaut entre requetes de la meme origine).

## Lancer (contre un build local)

```bash
npm run build && npm start          # sert http://localhost:3000
node tests/charge/charge-leger.mjs --chemin=/connexion
node tests/charge/charge-leger.mjs --chemin=/api/health --n=50 --concurrency=5
node tests/charge/charge-leger.mjs --chemin=/connexion --base=http://localhost:3100 --csv=/tmp/charge-connexion.csv
```

- `--n` (defaut 50), `--concurrency` (defaut 5), `--base` (defaut
  `http://localhost:3000`), `--chemin` (obligatoire), `--csv=<fichier>`
  (optionnel — visez `/tmp`, pas le depot), `--codes=200,503` (codes tenus
  pour un succes ; defaut `200-399` — a poser pour `/api/health` sur un build
  sans Supabase, ou la 503 est la bonne reponse).
- `--sans-secours` desactive la requete d'echauffement (une requete hors
  mesures qui reveille un serveur en developpement).
- Le script affiche un resume console et une ligne synthetique
  `charge,chemin,n,concurrency,ttfb_moyen,ttfb_p95,ttfb_max,succes,erreurs` a
  capter pour un tableau ; avec `--csv`, une ligne par requete est ecrite.
- Code de sortie : 0 si toutes les requetes rendent un code attendu, 1 sinon,
  2 pour une invocation invalide (URL non-localhost comprise).

## Mesure de reference en local (novembre 2026)

Les chiffres de la derniere mesure sont consignes dans `docs/e2e-smoke.md`
(section « Charge legere locale »). Le CSV d'une mesure reste dans /tmp et
n'entre jamais dans le depot.
