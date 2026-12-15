"use client";

import { useState } from "react";

import { Tabs } from "@/components/ui";

import { AdminRegistre } from "../admin-registre";
import { EnTeteConsole } from "./console-ui";
import { libelleOnglet, surtitreOnglet } from "./contrat";
import { ConfigurationPublication } from "./comptes-fournisseurs";

type VuePlateforme = "acces" | "parametres";

export function OngletsPlateforme({
  relecture = 0,
}: {
  /** Compteur du bouton « Actualiser » global, transmis aux deux sections a route propre. */
  relecture?: number;
} = {}) {
  const [vue, setVue] = useState<VuePlateforme>("acces");

  return (
    <>
    <EnTeteConsole
      surtitre={surtitreOnglet("registre")}
      titre={libelleOnglet("registre")}
      description="Les comptes qui peuvent administrer Mind Graphix Solution. Le registre donne un accès immédiat : aucune inscription n’attend de validation."
    />
    <Tabs
      label="Sections de l’administration de la plateforme"
      selectedId={vue}
      onChange={(id) => {
        if (id === "acces" || id === "parametres") setVue(id);
      }}
      keepMounted
      items={[
        {
          id: "acces",
          label: "Accès plateforme",
          content: <AdminRegistre relecture={relecture} />,
        },
        {
          id: "parametres",
          label: "Paramètres plateforme",
          content: <ConfigurationPublication relecture={relecture} />,
        },
      ]}
    />
    </>
  );
}
