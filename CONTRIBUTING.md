# Contribuer

Merci de garder la plateforme propre. Ce document décrit comment le dépôt
évolue. `AGENTS.md` documente les conventions de code (langue, accents, noms).

## Mise en route

```sh
npm ci
cp .env.example .env.local   # identifiants du backend commun, jamais commités
npm run migrations:verifier  # constant serveur vs fichiers livrés
npm run test:admin           # 1028 pass / 1 skip, Node 22 (--experimental-strip-types)
```

Node **22.x**. `npx tsc --noEmit` doit rester propre : c'est le garde-fou
principal avant tout push.

## Branche, PR, merge

- Branche `feat/*`, `fix/*`, `docs/*`, `chore/*` depuis `origin/master`.
- **Jamais de commit direct sur `master`.** Toute évolution passe par une PR,
  branche + PR + CI `valider` vert + merge GitHub. Le mainteneur peut
  forcer-pousser uniquement pour résoudre un conflit de merge, jamais pour
  sauter les tests.
- Un commit = une intention. Messages en français, format libre
  conventionnel léger : `feat(scope): …`, `fix(scope): …`, `docs: …`, `chore: …`.

## Tests et CI

- La suite de tests **assert des sous-chaînes exactes** des sources : les
  renommages, reformatages et réordonnancements cassent des tests par
  construction. **Ne pas formatter les sources.** Les mises en forme
  automatiques (Prettier) sont autorisées uniquement hors sources.
- Ajouter un test pour tout correctif de bug ou toute politique de sécurité.
- CI : workflow `ci.yml` (job `valider`) — Node, `tsc`, suite complète, audit
  de production `npm audit --omit=dev`. Une PR rouge ne se merge pas.
- Migrations : une PR avec fichier `supabase/migrations/2026XXXXXXXXXXXX_*.sql`
  applique le workflow `base-de-donnees.yml` (`DATABASE-URL` secret) ; la
  constante `DERNIERE_MIGRATION_ATTENDUE` suit dans la même PR.

## Qualité et sécurité

- Toute requête `service_role` reste **serveur** ; tout composant client passe
  par `/api/admin/*` ou `/api/v1/*`.
- Mot de passe oublié ≠ passeport : pour une action sensible, l'application
  exige un second facteur (code personnel / TOTP). Ne pas "simplifier" ce flux.
- Aucun secret, aucune clé, aucun token dans le dépôt ni dans les logs.
  `git-crypt`, `.env.local`, `.gitignore` et le hook de CI audit sont les
  garde-fous ; les emails de test n'écrivent jamais de données client.
- Dépendances : bumps automatisés Dependabot, merge quand CI vert ; toute
  nouvelle dépendance se justifie dans la PR.

## Style rouge

- Scoped diffs, pas de réécriture globale ; un fichier un sujet autant que
  possible ; commentaires en français **sans accents** dans le code, accentués
  dans les docs.
- UI : variables CSS existantes, pas de nouveau framework ; les composants
  conservent leurs classes exactes (les tests les vérifient).

## Revue

Demandez la revue **dès que la PR est verte** — pas quand elle est "presque
prête". Les PR sont vérifiées par diff ; les gros refactors sont découpés en
PR successives.
