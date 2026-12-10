import { NextResponse } from "next/server";

import {
  STATUT_FILE_RETIREE,
  corpsFileRetiree,
} from "./file-retiree-payload.ts";

/**
 * Reponse des routes de la file de jobs historiques.
 *
 * Cette file vivait dans Supabase (`jobs`, `backups`, `webhooks_config`) et
 * n'avait plus de consommateur actif : aucune cle API, aucun job en attente,
 * aucun echec. Ses seules executions restantes etaient le cron quotidien
 * (sauvegarde JSON de 17 tables dans une table Supabase, rapport sur des
 * tables vides) et des regles de facturation qui lisaient l'ancienne table
 * `factures`, vide, et une table `agency_subscriptions` absente.
 *
 * Les remplacements sont reels et deja en production :
 *   - sauvegarde : `infra/scripts/backup.sh` sur le VPS, dump verifie ;
 *   - entretien : `GET /api/v1/maintenance` (relais mgs) ;
 *   - renouvellement : `GET /api/v1/billing/renouvellement` (relais mgs) ;
 *   - e-mails applicatifs : file `email` de mgs, sans fournisseur configure
 *     elle refuse explicitement au lieu de faire semblant.
 *
 * On repond donc `410 Gone`, jamais un faux succes : un client qui appelle
 * encore cette file sait exactement qu'elle est arretee et ou la logique a
 * ete portee. Aucune lecture ni ecriture Supabase n'est faite ici.
 */
export function fileDeJobsRetiree(): NextResponse {
  return NextResponse.json(corpsFileRetiree, {
    status: STATUT_FILE_RETIREE,
    headers: { "Cache-Control": "no-store, private" },
  });
}
