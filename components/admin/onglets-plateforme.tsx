"use client";

import { useState } from "react";

import { Tabs } from "@/components/ui";

import { AdminRegistre } from "../admin-registre";
import { EnTeteConsole } from "./console-ui";
import { libelleOnglet, surtitreOnglet } from "./contrat";
import { ConfigurationPublication } from "./comptes-fournisseurs";

type VuePlateforme = "acces" | "parametres";

export function OngletsPlateforme() {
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
          content: <AdminRegistre />,
        },
        {
          id: "parametres",
          label: "Paramètres plateforme",
          content: <ConfigurationPublication />,
        },
      ]}
    />
    </>
  );
}
