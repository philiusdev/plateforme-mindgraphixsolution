# Plateforme MindGraphixSolution

Back-office central. Les routes `/api/v1/*` exigent `X-Site-Key` et `Authorization: Bearer ...`; le secret de service reste côté serveur.

## Première connexion Supabase

La plateforme doit utiliser un projet Supabase distinct des bases de production FasoMode et Royal Shop. Configurez `.env.local` depuis `.env.example`, appliquez `supabase/migrations/202609280001_platform_schema.sql` au projet réservé à la plateforme, puis créez les identifiants d’un projet client :

```sh
npm run site:credential -- "FasoMode"
npm run site:credential -- "Royal Shop"
```

Chaque commande affiche une clé publique de site et un secret aléatoire une seule fois. La base ne conserve que le hash SHA-256 du secret. Copiez ces identifiants dans les secrets serveur/Edge Functions du projet client correspondant, jamais dans son code navigateur.

Ne liez pas cette migration au projet FasoMode `gprjiaoawnhihtxgdepy` : il contient déjà ses migrations et ses données de production.
