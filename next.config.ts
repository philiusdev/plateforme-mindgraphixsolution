import type { NextConfig } from "next";

// Les en-tetes de securite verifiees ici sont ceux qui ne cassent rien :
// chacun peut etre ajoute sans etre sur dans le comportement applicatif.
//
// Deux en-tetes absences sont deliberes.
//
//   - `Content-Security-Policy` : Next.js injecte les donnees de vol dans des
//     `<script>` inline, donc une CSP bloquant `unsafe-inline` casse le
//     routage et l'hydratation ; une CSP l'acceptant n'apporte plus rien
//     contre une injection. La vraie correction est un nonce par requete,
//     que `next.config.ts` ne peut pas produire : il faut un `middleware.ts`
//     qui le genere et le passe a `nonce()` et aux scripts de Next.js.
//     Elle reste donc a poser, avec le middleware, et a valider sur un
//     parcours reel de connexion.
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
          // geolocalisation, camera, micro, gyroscope. La plateforme n'en
          // utilise aucune.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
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
        ],
      },
    ];
  },
};

export default nextConfig;
