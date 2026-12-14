import type { Metadata } from "next";
import { Montserrat } from "next/font/google";
import { headers } from "next/headers";

import "./globals.css";
// Import direct, pas le barrel `components/ui` : depuis le layout racine,
// le barrel embarquerait toutes les briques UI (drawer, tableau, popover, etc.)
// dans le chunk de chaque page, y compris la connexion anonyme.
import { ToastProvider } from "@/components/ui/toast-provider";
import "@/components/ui/tokens.css";
import "./cockpit-design.css";

/*
  MONTSERRAT PARTOUT, COMME LA VITRINE.

  Meme variable --police-modele que le site public : les jetons --font-*
  de globals.css la lisent pour le corps et les titres de la console.
  `next/font` telecharge la famille a la compilation et la sert depuis
  l'origine de la console (`font-src 'self'` de la CSP reste satisfait),
  avec un `swap` : le texte se peint d'abord en police systeme, puis
  bascule, sans page blanche pendant le chargement.
*/
const montserrat = Montserrat({
  subsets: ["latin", "latin-ext"],
  style: ["normal", "italic"],
  variable: "--police-modele",
  display: "swap",
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fbf6ef",
  colorScheme: "light dark",
};

export const metadata: Metadata = {
  title: "Mind Graphix Solution · Centre de contrôle",
  description:
    "Gestion des sites, des clients, des demandes, de la facturation et des déploiements de l'agence.",
  // LE CENTRE DE CONTROLE N'EST PAS UN SITE PUBLIC.
  // Il n'a pas d'adresse a indexer : il n'est accessible qu'apres authentification,
  // et les pages qu'il protege (clients, factures, tickets) n'ont rien a faire
  // dans un moteur de recherche. Le site public, c'est la vitrine.
  robots: { index: false, follow: false, nocache: true },
};

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Le nonce est pose par `proxy.ts` sur la requete. Next.js le reprend pour ses
  // propres scripts, mais pas pour celui du theme ci-dessous : un script ecrit
  // a la main doit le recevoir explicitement, sinon la CSP le bloque et la
  // console s'affiche dans le mauvais theme au premier rendu.
  //
  // Lire `headers()` rend les pages dynamiques. C'est la contrepartie exigee
  // par une CSP a nonce : une page pregeneree n'a pas de requete, donc pas de
  // nonce a donner a ses scripts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="fr" className={montserrat.variable} suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('mgs:theme');if(!t){t=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}document.documentElement.dataset.theme=t;var d=localStorage.getItem('mgs:densite');if(d==='compact'||d==='confort'){document.documentElement.dataset.densite=d;}else{document.documentElement.dataset.densite='confort';}}catch(e){document.documentElement.dataset.theme='light';document.documentElement.dataset.densite='confort';}})();`,
          }}
        />
      </head>
      <body>
        {/*

          Sans lui, un operateur qui navigue au clavier doit traverser toute la
          barre de navigation avant d'atteindre le contenu : sur un panneau
          dense, c'est une dozens de tabulations a chaque changement d'onglet.
          Il est invisible tant qu'il n'a pas le focus, et visible des qu'il
          l'a — sur l'accent, en encre de la marque.
        */}
        <a className="saut-contenu" href="#contenu">Aller au contenu principal</a>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
