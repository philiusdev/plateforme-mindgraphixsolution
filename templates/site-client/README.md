# Secours suspension site client (MGS)

Ce dossier contient le middleware de secours à ajouter au **modèle des sites clients** (ex. `template-boutique-mgs`, templates Next.js).

## Fichier

- `middleware.ts` : à copier à la racine du projet client Next.js.

## Variables d’environnement (projet client / Vercel)

- `SITE_SUSPENDED=true` : active la suspension (toutes les routes renvoient **503** avec une page propre, sans contenu du site).
- `SITE_SUSPENDED=false` ou variable absente : désactive le secours.
- `NEXT_PUBLIC_COMPANY_NAME` (optionnel) : nom affiché dans « Veuillez contacter … ».

## Procédure

1. **Suspendre (secours)** : définir `SITE_SUSPENDED=true` sur le projet Vercel du site client, puis **redéployer**.
2. **Vérifier** : tester le domaine personnalisé, l’URL `.vercel.app` et une preview (réponse 503 attendue).
3. **Réactiver** : retirer la variable ou la mettre à `false`, puis **redéployer** et vérifier l’accès.

> Méthode principale recommandée : suspension via la console plateforme (pause Vercel + vérification). Le secours sert si la pause n’est pas disponible ou échoue.
