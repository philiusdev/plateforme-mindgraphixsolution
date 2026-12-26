import { Badge } from "@/components/ui";

import { decrireFacturation, type ResumeFacturation } from "@/lib/facturation-ligne";

/**
 * Resume de facturation d'une ligne (site ou espace) : statut d'abonnement,
 * factures impayees, formule et echeance. Ne rend rien quand l'API n'a pas
 * fourni le resume (permission absente ou ancien backend).
 */
export function ResumeFacturationBadge({
  resume,
  afficherAbsent = false,
  className,
}: {
  resume: ResumeFacturation | null | undefined;
  afficherAbsent?: boolean;
  className?: string;
}) {
  const ligne = decrireFacturation(resume);
  if (!ligne) return afficherAbsent ? <small className={className}>Non renseigné</small> : null;
  const details = [ligne.plan, ligne.echeance ? `Échéance ${ligne.echeance}` : null].filter(Boolean).join(" · ");
  return (
    <span
      className={className}
      style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "var(--ui-space-2, 6px)", minWidth: 0 }}>
      <Badge ton={ligne.ton}>{ligne.libelle}</Badge>
      {ligne.impayes ? <Badge ton="rouge">{ligne.impayes.libelle}</Badge> : null}
      {details ? <small>{details}</small> : null}
    </span>
  );
}
