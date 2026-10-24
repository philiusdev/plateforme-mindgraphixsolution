import type { Metadata } from "next";
import { Archivo, Bodoni_Moda, Instrument_Serif } from "next/font/google";

import "./globals.css";
import { ToastProvider } from "@/components/ui";
import "@/components/ui/tokens.css";

/*
  LES MEMES TROIS FAMILLES QUE LA VITRINE.

  Le centre de controle et le site vitrine sont un seul produit : ils doivent
  se reconnaitre au premier ecran. Les deux utilisent donc les memes familles,
  chargees par `next/font` (telechargees a la compilation, servies depuis le
  propre domaine, avec `swap` pour ne jamais peindre de page blanche) :

    - `Archivo` est la sans de labeur : elle porte les libelles, les tableaux
      et tous les textes de travail de la console ;
    - `Bodoni Moda` est le titre : la console ne l'emploie que sur les deux
      moments de marque — le titre de l'ecran de connexion et celui de la
      console — et jamais dans un tableau ou un formulaire ;
    - `Instrument Serif` est le mot d'accent en italique.

  Les variables sont posees sur `<html>`, donc disponibles partout ; le nom de
  chacune dit son office, et non son origine.
*/
const archivo = Archivo({
  subsets: ["latin", "latin-ext"],
  variable: "--police-sans",
  display: "swap",
});

const bodoniModa = Bodoni_Moda({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--police-display",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin", "latin-ext"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--police-serif",
  display: "swap",
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#14161c",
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
      className={`${archivo.variable} ${bodoniModa.variable} ${instrumentSerif.variable}`}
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
