import type { NextConfig } from "next";

// Les en-tetes de securite verifiees ici sont ceux qui ne cassent rien :
// chacun peut etre ajoute sans etre sur dans le comportement applicatif.
//
// Deux en-tetes absences sont deliberes.
//
//   - `Content-Security-Policy` n'est pas ici : la politique exige un nonce par
//     requete, que `next.config.ts` ne peut pas produire. Elle vit dans
//     `lib/csp.ts` et est posee par `proxy.ts` ; `app/layout.tsx` transmet le
//     nonce au script inline du theme. Les en-tetes ci-dessous restent fixes et
//     ne dependent donc pas de la requete.
//   - `Cross-Origin-Opener-Policy` : `same-origin` isole la fenetre mais
//     casse toute ouverture de fenetre fille -- typiquement un flux OAuth.
//     `same-origin-allow-popups` est sans apport ici.
//
// `poweredByHeader: false` coupe l'en-tete `X-Powered-By: Next.js`, qui
// annonce la pile au monde entier et ne sert a rien.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    return [
      {
        // Les routes API ne rendent jamais de document : CSP fermee, comme
        // l'API mgs-vps (Caddy). La CSP a nonce du proxy ne couvre que les
        // pages ; sans ceci, /api/* repondait sans aucune CSP.
        source: "/api/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; frame-ancestors 'none'",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          // Empeche le navigateur de deviner un type MIME different de celui
          // annonce : sans cela, un fichierupload ou une route mal servie
          // peut etre reinterprete en script.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Interdit le cadrage dans une iframe. `SAMEORIGIN` plutot que
          // `DENY` parce que la plateforme gere plusieurs sites et pourrait
          // avoir besoin d'un apercu cadre ; passer a `DENY` si cet usage
          // n'existe pas.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Ne transmet ni le chemin ni la query string vers un site tiers :
          // les URLs de cette plateforme contiennent des identifiants de site
          // et de client.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Verrouille les API puissantes que le navigateur expose :
          // geolocalisation, camera, micro, capteurs (gyroscope,
          // accelerometre, magnetometre), paiement et USB. La plateforme
          // n'en utilise aucune : chaque jet est dans la valeur ci-dessous,
          // le commentaire ne doit jamais promettre un verrou absent.
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), gyroscope=(), accelerometer=(), magnetometer=(), payment=(), usb=()",
          },
          // Force le HTTPS pendant deux ans, sous peine de retrait pour les
          // navigateurs qui respectent `includeSubDomains`. Sans effet en
          // local : le navigateur ignore l'en-tete sur une origine en clair.
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
          // Laisse le navigateur choisir son ordre de resolution DNS.
          { key: "X-DNS-Prefetch-Control", value: "on" },
          // Interdit l'indexation : la plateforme est un back-office, et ses
          // pages de detail ne doivent pas apparaitre dans un moteur.
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          // Refuse les fichiers de politique inter-domaine (Flash/Acrobat,
          // historique mais sans le moindre effet de bord ici).
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
        ],
      },
      {
        // LES REPONSES DE LA CONSOLE NE SE METTENT JAMAIS EN CACHE.
        //
        // Un GET /api/admin rend des clients, des factures et des demandes. Sans
        // cet en-tete, un navigateur ou un proxy intermediaire peut conserver la
        // reponse apres la deconnexion, et la rendre au prochain utilisateur du
        // meme poste. `next.config.ts` pose la regle une seule fois pour toutes
        // les routes : une route ajoutee demain n'a pas a s'en souvenir.
        //
        // Les routes qui ecrivent deja `Cache-Control` dans leur propre reponse
        // gardent le leur ; celui-ci est le plancher commun.
        source: "/api/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, private, max-age=0" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
          // Une reponse de console ne doit pas etre lue par un autre site via
          // une balise `<script>` ou un `fetch` sans CORS.
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        ],
      },
      {
        // Les pages de connexion contiennent l'etat du parcours (adresse en
        // cours, code a saisir) : elles ne doivent pas revenir depuis le cache
        // du navigateur apres une deconnexion.
        source: "/connexion/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, private, max-age=0" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
    ];
  },
};

export default nextConfig;
