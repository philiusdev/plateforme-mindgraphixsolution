import type { MetadataRoute } from "next";

/**
 * La console est privee : aucun robot ne doit la parcourir.
 *
 * Les en-tetes `X-Robots-Tag` et la meta `robots` de `app/layout.tsx`
 * restent poses par ailleurs ; ce fichier sert le cas du robot qui lit
 * `/robots.txt` avant toute page, et qui recevait sinon la page 404 de
 * l'application. Aucun sitemap : il n'y a rien a indexer.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: "/",
    },
  };
}
