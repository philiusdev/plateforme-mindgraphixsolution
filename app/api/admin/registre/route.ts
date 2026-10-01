import { NextResponse } from "next/server";
import { z } from "zod";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { journaliserAction } from "@/lib/admin-journal";
import {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  requirePlatformAdmin,
  type NiveauAdministration,
} from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Registre des administrateurs de la plateforme : qui entre dans la console, avec
 * quel droit.
 *
 * ---------------------------------------------------------------------------
 * LE MANQUE QUE CETTE ROUTE COMBLE
 * ---------------------------------------------------------------------------
 * `public.platform_admins` portait un role depuis la migration 202610020001 et
 * personne ne pouvait le voir ni le changer : ajouter un collegue demandait un
 * acces a la base. Trois roles existent, donc trois questions sans reponse sur
 * le terrain — « qui peut voir la facturation ? », « qui a retire l'autre ? »,
 * « peut-on encore ouvrir la console apres le depart de Philippe ? ». Cette
 * route est la reponse aux trois, et elle journalise chaque changement.
 *
 * ---------------------------------------------------------------------------
 * `superadmin` EST DEMANDE, ET PAR DEFAUT
 * ---------------------------------------------------------------------------
 * Le registre est la seule liste dont la LECTURE donne deja la liste des
 * administrateurs de toute la plateforme, adresses comprises. Le laisser
 * accessible a un compte `admin` ou `lecture` en ferait un annuaire des
 * comptes les plus прives de la plateforme — et il n'a aucune utilite pour eux :
 * on gere son propre acces, pas celui des autres. Toutes les methodes de cette
 * route demandent donc `superadmin`, y compris le `GET`.
 *
 * ---------------------------------------------------------------------------
 * LA PROTECTION CONTRE LE VERROUILLAGE, ET POURQUOI ELLE EST DANS LA ROUTE
 * ---------------------------------------------------------------------------
 * Un registre dont on peut retirer le dernier `superadmin` est une bombe : le
 * clic suivant rend la console inaccessible a tout le monde, et le filet de
 * secours `MGS_ADMIN_EMAIL` devient la seule sortie, ce qui veut dire un acces
 * en production a une adresse personnelle. Deux interdits, tous deux en 409 avec
 * une phrase qui dit quoi faire :
 *
 *   1. on ne retire pas le DERNIER `superadmin` de la liste ;
 *   2. on ne retire pas SOI-MEME si l'on est ce dernier — c'est le cas
 *      particulier du premier, mais il se confond avec « je ferme ma session »
 *      et l'operateur ne le voit pas.
 *
 * Le controle est dans la route et pas dans l'ecran : l'ecran desactive le
 * bouton, ce qui est une commodite, alors qu'une regle de securite qui n'existe
 * que dans une interface se contourne avec la meme facilite (le bouton
 * `Valider` de la barre d'URL sur n'importe quelle route).
 *
 * ---------------------------------------------------------------------------
 * UN ECHEC DE JOURNAL N'ANNULE PAS L'ECRITURE
 * ---------------------------------------------------------------------------
 * Retirer un acces est un acte reel : il doit avoir lieu meme si la trace
 * echoue. C'est exactement le parti pris de `journaliserAction`, qui absorbe
 * l'erreur, et il est applique ici sans discussion.
 */

/** Email : memes bornes que la creation de membre de `/api/admin`. */
const schemaAjout = z.object({
  email: z
    .string({ error: "Adresse invalide." })
    .trim()
    .toLowerCase()
    .email({ error: "Adresse e-mail invalide." })
    .max(254, "Adresse e-mail trop longue."),
  role: z.enum(NIVEAUX_ADMINISTRATION, { error: "Rôle inconnu." }),
});

/** Retrait : l'adresse seule. Le role est relu en base, jamais accepte du client. */
const schemaRetrait = z.object({
  email: z
    .string({ error: "Adresse invalide." })
    .trim()
    .toLowerCase()
    .email({ error: "Adresse e-mail invalide." })
    .max(254, "Adresse e-mail trop longue."),
});

/** Code Postgres d'une violation d'unicite : `platform_admins_pkey`. */
const CODE_UNICITE = "23505";

type Administrateur = {
  email: string;
  role: string;
  created_at: string;
};

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request, "superadmin");
  if ("response" in authorization) return authorization.response;

  const supabase = getAdminClient();

  // Le registre tient en quelques lignes : il n'a pas de pagination, et il n'en
  // a pas besoin. Toute la difficulte est ailleurs — le verrouillage — et elle
  // ne se voit pas dans une liste tronquee.
  const [lignes, superadmins] = await Promise.all([
    supabase.from("platform_admins").select("email,role,created_at").order("email", { ascending: true }),
    // Le compte des super-administrateurs est ce que l'ecran compare a 1 pour
    // desactiver un retrait, et ce que la route compare a 1 pour le refuser.
    // Il est demande en meme temps que la liste : une seule lecture de trop,
    // mais zero attente, et la regle de verrouillage s'affiche avant le clic.
    supabase.from("platform_admins").select("email", { count: "exact", head: true }).eq("role", "superadmin"),
  ]);

  if (lignes.error) {
    console.error("[mgs-admin] Registre des administrateurs illisible.", lignes.error.message);
    return NextResponse.json({ error: "Le registre des administrateurs est momentanément indisponible." }, { status: 503 });
  }
  if (superadmins.error) {
    console.error("[mgs-admin] Comptage des super-administrateurs impossible.", superadmins.error.message);
    return NextResponse.json({ error: "Le registre des administrateurs est momentanément indisponible." }, { status: 503 });
  }

  const administrateurs = (lignes.data ?? []) as Administrateur[];

  // Un role illisible n'est pas remplace par un role par defaut : il est signale
  // tel quel a l'ecran, qui affiche « role inconnu ». Le registre est la source
  // de verite des droits — inventer `admin` pour une ligne corrompue
  // accordait a quelqu'un un droit que personne ne lui a donne.
  return NextResponse.json({
    administrateurs,
    superadmins: superadmins.count ?? 0,
    // L'adresse de la personne connectee, pour que l'ecran sache quelle ligne
    // est la sienne : retirer son propre acces est un cas distinct du retrait
    // d'un autre, et c'est legerement plus grave.
    moi: authorization.email,
  });
}

export async function POST(request: Request) {
  // Le middleware protege deja toutes les mutations de `/api/admin`. On
  // rappelle la regle ici parce qu'une route qui s'y fie sans la poser devient
  // une route sans controle le jour ou le matcher change, ou quand le
  // deploiement ne passe pas par le proxy.
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformAdmin(request, "superadmin");
  if ("response" in authorization) return authorization.response;

  const parsed = schemaAjout.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Inscription invalide." }, { status: 400 });
  }
  const { email, role } = parsed.data;

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("platform_admins")
    // `.select()` apres `insert` : c'est ce qui distingue « enregistre » de
    // « la ligne existe deja ». Un `insert` sans `select` repond `ok: true` et
    // laisse l'ecran afficher un succes qui n'a rien change.
    .insert({ email, role })
    .select("email,role,created_at")
    .maybeSingle();

  if (error) {
    if (error.code === CODE_UNICITE) {
      // La cle primaire `email` tranche : ce n'est pas « peut-etre deja la »,
      // c'est « deja la ». Un simple `select` avant l'insertion laisserait
      // passer deux inscriptions simultanee de la meme adresse.
      return NextResponse.json(
        { error: `${email} est déjà inscrit au registre des administrateurs.` },
        { status: 409 },
      );
    }
    console.error("[mgs-admin] Inscription au registre impossible.", error.message);
    return NextResponse.json({ error: "Administrateur non enregistré." }, { status: 503 });
  }
  if (!data) {
    return NextResponse.json({ error: "Administrateur non enregistré." }, { status: 503 });
  }

  // `avant: null` parce qu'il n'y avait rien : c'est une creation. `apres` porte
  // l'adresse et le role, ce que la colonne `email` rend de toute facon — le
  // role ne se lit nulle part ailleurs dans le journal, donc sans ce champ la
  // trace ne dirait pas ce qui a ete accorde.
  await journaliserAction(supabase, authorization.email, {
    action: "administrateur_ajoute",
    cible: "platform_admins",
    cible_id: email,
    avant: null,
    apres: { email, role },
    detail: null,
  });

  return NextResponse.json({ administrateur: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformAdmin(request, "superadmin");
  if ("response" in authorization) return authorization.response;

  const parsed = schemaRetrait.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Retrait invalide." }, { status: 400 });
  }
  const email = parsed.data.email;

  const supabase = getAdminClient();

  // L'etat anterieur est lu AVANT l'ecriture, et il sert a deux choses : dire ce
  // qui est retire dans le journal, et ne pas retirer une ligne qui n'existe
  // pas. `.select()` + `maybeSingle` : la cle primaire est `email`, donc au plus
  // une ligne.
  const { data: avant, error: erreurLecture } = await supabase
    .from("platform_admins")
    .select("email,role")
    .eq("email", email)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin] Registre illisible avant retrait.", erreurLecture.message);
    return NextResponse.json({ error: "Administrateur non retiré." }, { status: 503 });
  }
  if (!avant) {
    return NextResponse.json({ error: "Cette adresse n’est pas au registre." }, { status: 404 });
  }

  if (avant.role === "superadmin") {
    const { count, error: erreurCompte } = await supabase
      .from("platform_admins")
      .select("email", { count: "exact", head: true })
      .eq("role", "superadmin");
    if (erreurCompte) {
      console.error("[mgs-admin] Comptage des super-administrateurs impossible.", erreurCompte.message);
      // Refuser par prudence plutot que de deviner : la regle porte sur un
      // compte, un compte illisible ne vaut pas autorisation de le changer.
      return NextResponse.json({ error: "Administrateur non retiré." }, { status: 503 });
    }

    if ((count ?? 0) <= 1) {
      // Les deux interdits tiennent dans le meme etat : retirer le dernier
      // super-administrateur, que ce soit soi-meme ou quelqu'un d'autre. Le
      // message distingue les deux cas parce que la question que l'operateur se
      // pose n'est pas la meme (« qui d'autre ? » contre « comment je fais ? »).
      const soi = email === authorization.email;
      return NextResponse.json(
        {
          error: soi
            ? "Vous êtes le dernier compte de super-administration : ajoutez d’abord un autre super-administrateur, ou faites retirer votre accès par un autre compte."
            : "Ce compte est le dernier de super-administration : ajoutez d’abord un autre super-administrateur avant de le retirer.",
        },
        { status: 409 },
      );
    }
  }

  const { error } = await supabase.from("platform_admins").delete().eq("email", email);
  if (error) {
    console.error("[mgs-admin] Retrait du registre impossible.", error.message);
    return NextResponse.json({ error: "Administrateur non retiré." }, { status: 503 });
  }

  // ---------------------------------------------------------------------------
  // VERIFICATION APRES ECRITURE : LA REGLE EST REVERIFIEE, PAS SUPPOSEE
  // ---------------------------------------------------------------------------
  // Le controle d'avant lecture est exact dans le cas courant, mais deux
  // retraits simultanes de deux super-administrateurs DIFFERENTS peuvent tous
  // les deux passer : chacun a vu deux super-administrateurs avant l'ecriture.
  // Il n'y a pas de transaction : cette route parle a PostgREST, et poser une
  // fonction SQL serait une migration, hors de ce lot.
  //
  // La compensation est donc la seule parade disponible sans migration : on
  // recompte, et si la porte s'est fermee, on remet la ligne et on repond 409.
  // L'etat rendu est alors celui d'avant le clic — un retrait refuse vaut un
  // retrait non fait — et la console n'est jamais fermee au defaut.
  const { count: restant, error: erreurRecompte } = await supabase
    .from("platform_admins")
    .select("email", { count: "exact", head: true })
    .eq("role", "superadmin");
  if (erreurRecompte) {
    // Le recompte a echoue : on ne peut ni confirmer le retrait ni l'annuler.
    // Le retrait a reussi en base, donc on le dit reussi et on trace l'incertitude.
    console.error("[mgs-admin] Recompte des super-administrateurs impossible apres retrait.", erreurRecompte.message);
  } else if (avant.role === "superadmin" && (restant ?? 0) < 1) {
    const { error: erreurRestitution } = await supabase
      .from("platform_admins")
      .insert({ email: avant.email, role: "superadmin" });
    if (erreurRestitution) {
      // C'est le seul cas ou l'on ne peut pas rendre l'etat. Il faut alors le
      // dire fort : une trace perdue se rattrape, un registre ferme non.
      console.error("[mgs-admin] REGISTRE RESTAURE IMPOSSIBLE — intervention requise.", {
        email: avant.email,
        erreur: erreurRestitution.message,
      });
      return NextResponse.json(
        { error: "Retrait refusé : la console n’a plus de super-administrateur. Réinscrivez cette adresse immédiatement." },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        error: "Retrait refusé : il ne restait qu’un compte de super-administration et un autre retrait était en cours.",
      },
      { status: 409 },
    );
  }

  // `avant` porte l'etat retire, `apres: null` parce qu'il n'y a plus rien. La
  // trace dit donc exactement ce qui a disparu, ce que `avant: null` seul
  // rendrait impossible.
  await journaliserAction(supabase, authorization.email, {
    action: "administrateur_retire",
    cible: "platform_admins",
    cible_id: email,
    avant: { email: avant.email, role: avant.role },
    apres: null,
    detail: null,
  });

  return NextResponse.json({ ok: true, retire: email });
}

/**
 * Le type export du module n'est utilise que pour le role : la contrainte SQL
 * `platform_admins_role_valide` est la seule source de verite des valeurs
 * possibles, et `z.enum(NIVEAUX_ADMINISTRATION)` la reprend. Ce re-export evite
 * que l'import de `NiveauAdministration` ne soit signale comme inutile par un
 * lecteur qui ne voit pas la contrainte.
 */
export type RoleRegistre = NiveauAdministration & keyof typeof RANG_DES_NIVEAUX;
