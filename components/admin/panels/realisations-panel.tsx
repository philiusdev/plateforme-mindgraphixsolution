"use client";

import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { KpiGrid, KpiCard } from "@/components/admin/kpi-grid";
import { EmptyState } from "@/components/admin/empty-state";
import { Bouton } from "@/components/ui/v2/bouton";
import { IconeEtoile, IconeActualiser, IconePlus } from "@/components/admin/console-ui";

interface RealisationsPanelProps {
  relecture?: number;
  charge?: boolean;
  rafraichir?: () => void;
}

export function RealisationsPanel({ charge = false, rafraichir }: RealisationsPanelProps) {
  const handleActualiser = () => rafraichir?.();

  return (
    <>
      <SectionHeader
        categorie="Vitrine"
        titre="Réalisations"
        description="Projets vitrine présents sur le site public"
        actions={
          <>
            <Bouton onClick={handleActualiser} desactive={charge} chargement={charge} icone={<IconeActualiser aria-hidden="true" />}>
              Actualiser
            </Bouton>
            <Bouton icone={<IconePlus aria-hidden="true" />}>Nouvelle réalisation</Bouton>
          </>
        }
      />
      <Panel>
        <EmptyState
          variant="default"
          titre="Aucune réalisation"
          description="Les projets vitrine apparaîtront ici. Créez votre première réalisation pour la présenter sur le site public."
          taille="lg"
          actionPrincipale={{ label: "Créer une réalisation", onClick: () => {}, icone: <IconePlus /> }}
        />
      </Panel>
    </>
  );
}