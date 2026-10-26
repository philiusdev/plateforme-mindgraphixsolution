import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import "./globals.css";
import { ToastProvider } from "@/components/ui";
import "@/components/ui/tokens.css";

/*
  UNE SEULE FAMILLE DE TRAVAIL, CELLE DE LA CONSOLE.

  `Geist` porte l'interface entiere — titres, tableaux, formulaires — et
  `Geist Mono` les valeurs techniques. Les anciennes familles d'affichage
  n'ont plus d'office ici : la console est un outil, pas une page de marque.
*/
const geist = Geist({
  subsets: ["latin", "latin-ext"],
  variable: "--police-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--police-mono",
  display: "swap",
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
  colorScheme: "light dark",
};

export const metadata: Metadata = {
  title: "MindGraphixSolution · Centre de contrôle",
  description:
    "Gestion des sites, des clients, des demandes, de la facturation et des déploiements de l'agence.",
  // LE CENTRE DE CONTROLE N'EST PAS UN SITE PUBLIC.
  // Il n'a pas d'adresse a indexer : il n'est accessible qu'apres authentification,
  // et les pages qu'il protege (clients, factures, tickets) n'ont rien a faire
  // dans un moteur de recherche. Le site public, c'est la vitrine.
  robots: { index: false, follow: false, nocache: true },
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="fr"
      className={`${geist.variable} ${geistMono.variable}`}
      suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('mgs:theme');if(!t){t=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}document.documentElement.dataset.theme=t;var d=localStorage.getItem('mgs:densite');if(d==='compact'||d==='confort'){document.documentElement.dataset.densite=d;}else{document.documentElement.dataset.densite='confort';}}catch(e){document.documentElement.dataset.theme='dark';document.documentElement.dataset.densite='confort';}})();`,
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
