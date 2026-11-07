import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import {
  ErreurDossierLocal,
  TAILLE_FICHIER_LOCAL_MAX,
  ecrireFichierLocal,
  lireFichierLocal,
  listerDossierLocal,
  listerProjetsLocaux,
  racineDossiersLocaux,
  statutGitLocal,
} from "@/lib/dossiers-locaux";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Edition des projets dans les dossiers locaux existants (voir
 * `lib/dossiers-locaux.ts`).
 *
 *   GET                        projets locaux et leur etat Git
 *   GET ?projet=&chemin=       contenu d'un dossier
 *   GET ?projet=&fichier=      contenu d'un fichier et son empreinte
 *   GET ?projet=&statut=1      fichiers modifies (git status)
 *   PUT { projet, chemin, contenu, version }  ecriture si la version disque
 *                              est toujours celle qui a ete lue
 *
 * Lecture : development.view + github.view. Ecriture : development.edit +
 * github.manage + code de securite personnel, comme l'editeur des sites.
 */

const ENTETES = { "Cache-Control": "no-store, private" };

const lectureSchema = z.object({
  projet: z.string().max(100).optional(),
  chemin: z.string().max(1_500).optional(),
  fichier: z.string().max(1_500).optional(),
  statut: z.literal("1").optional(),
});

const ecritureSchema = z.object({
  projet: z.string().min(1).max(100),
  chemin: z.string().min(1).max(1_500),
  contenu: z.string().max(TAILLE_FICHIER_LOCAL_MAX),
  version: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
}).strict();

function reponseErreur(error: unknown) {
  if (error instanceof ErreurDossierLocal) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: ENTETES });
  }
  console.error("[mgs-dossiers-locaux] Operation impossible.", error);
  return NextResponse.json({ error: "Le dossier local est momentanément indisponible." }, { status: 503, headers: ENTETES });
}

function modeDesactive() {
  return NextResponse.json({
    active: false,
    error: "L’édition locale est désactivée : définissez MGS_DOSSIERS_LOCAUX_RACINE sur le poste qui exécute le Centre (jamais sur Vercel).",
  }, { status: 404, headers: ENTETES });
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de lire le code source." }, { status: 403, headers: ENTETES });
  }
  const racine = racineDossiersLocaux();
  if (!racine) return modeDesactive();

  const parsed = lectureSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Paramètres invalides." }, { status: 400, headers: ENTETES });
  const { projet, chemin, fichier, statut } = parsed.data;

  try {
    if (!projet) {
      return NextResponse.json({
        active: true,
        racine,
        peut_modifier: roleAutorisePermission(authorization.role, "development.edit") &&
          roleAutorisePermission(authorization.role, "github.manage"),
        projets: await listerProjetsLocaux(racine),
      }, { headers: ENTETES });
    }
    if (statut) return NextResponse.json(await statutGitLocal(racine, projet), { headers: ENTETES });
    if (fichier !== undefined) {
      return NextResponse.json(await lireFichierLocal(racine, projet, fichier), { headers: ENTETES });
    }
    return NextResponse.json(
      { chemin: chemin ?? "", entrees: await listerDossierLocal(racine, projet, chemin ?? "") },
      { headers: ENTETES },
    );
  } catch (error) {
    return reponseErreur(error);
  }
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de modifier le code source." }, { status: 403, headers: ENTETES });
  }
  const racine = racineDossiersLocaux();
  if (!racine) return modeDesactive();

  const parsed = ecritureSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Modification invalide." }, { status: 400, headers: ENTETES });
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;

  const { projet, chemin, contenu, version } = parsed.data;
  try {
    const resultat = await ecrireFichierLocal(racine, projet, chemin, contenu, version);
    await journaliserAction(getAdminClient(), authorization.email, {
      action: resultat.cree ? "fichier_local_cree" : "fichier_local_modifie",
      cible: "dossiers_locaux",
      cible_id: null,
      avant: version ? { version } : null,
      apres: { version: resultat.version, taille: resultat.taille },
      detail: { projet, chemin },
    });
    return NextResponse.json(resultat, { headers: ENTETES });
  } catch (error) {
    return reponseErreur(error);
  }
}
