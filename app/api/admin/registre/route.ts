import { NextResponse } from "next/server";
import { z } from "zod";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import {
  ROLES_REGISTRE_DISPONIBLES,
  roleDepuisRegistre,
  roleVersRegistre,
} from "@/lib/roles-administration";
import {
  RANG_DES_NIVEAUX,
  requirePlatformPermission,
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
 * clic suivant rend la console inaccessible a tout le monde. Deux interdits,
 * tous deux en 409 avec une phrase qui dit quoi faire :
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
  role: z.enum(ROLES_REGISTRE_DISPONIBLES, { error: "Rôle inconnu ou non disponible." }),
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
const schemaRole = schemaRetrait.extend({
  role: z.enum(ROLES_REGISTRE_DISPONIBLES, { error: "Rôle inconnu ou non disponible." }),
});

/** Code Postgres d'une violation d'unicite : `platform_admins_pkey`. */
const CODE_UNICITE = "23505";

type Administrateur = {
  email: string;
  role: string;
  created_at: string;
  locked_at: string | null;
  locked_until: string | null;
  failed_attempts: number;
};
type ResultatMutation = {
  outcome?: string;
  previous_role?: string;
  new_role?: string;
  target_created_at?: string;
};
type AutorisationMutation = { email: string; role: NiveauAdministration };

async function modifierRegistre(
  request: Request,
  email: string,
  operation: "delete" | "set_role",
  newRole?: NiveauAdministration,
  preautorisation?: AutorisationMutation,
) {
  const garde = preautorisation ?? await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in garde) return { response: garde.response } as const;
  const authorization = garde;

  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("modifier_registre_admin", {
    p_acteur_email: authorization.email,
    p_cible_email: email,
    p_operation: operation,
    p_nouveau_role: newRole ? roleVersRegistre(newRole) : null,
  });
  if (error) {
    if (error.code === "42501") {
      return {
        response: NextResponse.json(
          { error: "Le compte propriétaire principal de Philippe ne peut être retiré ni rétrogradé." },
          { status: 409 },
        ),
      } as const;
    }
    console.error("[mgs-admin] Mutation atomique du registre impossible.", error.message);
    return {
      response: NextResponse.json(
        { error: "Le registre des administrateurs est momentanément indisponible." },
        { status: 503 },
      ),
    } as const;
  }

  const result = data as ResultatMutation | null;
  switch (result?.outcome) {
    case "deleted":
    case "role_updated":
    case "unchanged":
      return { authorization, result, supabase } as const;
    case "actor_not_superadmin":
    case "actor_not_owner":
      return {
        response: NextResponse.json({ error: "Votre rôle ne permet plus cette modification." }, { status: 403 }),
      } as const;
    case "target_missing":
      return {
        response: NextResponse.json({ error: "Cette adresse n’est pas au registre." }, { status: 404 }),
      } as const;
    case "senior_target":
      return {
        response: NextResponse.json(
          { error: "Action refusée : vous ne pouvez pas modifier le rôle ni retirer un administrateur inscrit avant vous." },
          { status: 403 },
        ),
      } as const;
    case "last_superadmin":
    case "last_owner":
      return {
        response: NextResponse.json(
          { error: "Impossible de retirer ou rétrograder le dernier propriétaire." },
          { status: 409 },
        ),
      } as const;
    case "self_change_forbidden":
      return {
        response: NextResponse.json(
          { error: "Vous ne pouvez pas modifier votre propre rôle. Demandez à un autre super-administrateur." },
          { status: 409 },
        ),
      } as const;
    case "invalid_role":
    case "invalid_operation":
      return {
        response: NextResponse.json({ error: "La rétrogradation demandée n’est pas autorisée." }, { status: 400 }),
      } as const;
    default:
      console.error("[mgs-admin] Mutation du registre refusée par la base.", result?.outcome);
      return {
        response: NextResponse.json({ error: "La modification du registre a été refusée." }, { status: 400 }),
      } as const;
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const supabase = getAdminClient();

  // Le registre tient en quelques lignes : il n'a pas de pagination, et il n'en
  // a pas besoin. Toute la difficulte est ailleurs — le verrouillage — et elle
  // ne se voit pas dans une liste tronquee.
  const [lignes, proprietaires, roles, securite] = await Promise.all([
    supabase.from("platform_admins").select("email,role,created_at").order("email", { ascending: true }),
    // Le compte des propriétaires est ce que l'ecran compare a 1 pour
    // desactiver un retrait, et ce que la route compare a 1 pour le refuser.
    // Il est demande en meme temps que la liste : une seule lecture de trop,
    // mais zero attente, et la regle de verrouillage s'affiche avant le clic.
    supabase.from("platform_admins").select("email", { count: "exact", head: true }).eq("role", "owner"),
    supabase.rpc("roles_administration"),
    supabase
      .from("admin_security_attempts")
      .select("admin_email,locked_at,locked_until,failed_attempts"),
  ]);

  if (lignes.error) {
    console.error("[mgs-admin] Registre des administrateurs illisible.", lignes.error.message);
    return NextResponse.json({ error: "Le registre des administrateurs est momentanément indisponible." }, { status: 503 });
  }
  if (proprietaires.error) {
    console.error("[mgs-admin] Comptage des propriétaires impossible.", proprietaires.error.message);
    return NextResponse.json({ error: "Le registre des administrateurs est momentanément indisponible." }, { status: 503 });
  }
  if (securite.error) {
    console.error("[mgs-admin] États de sécurité du registre illisibles.", securite.error.code);
    return NextResponse.json(
      { error: "Les états de sécurité des comptes sont momentanément indisponibles." },
      { status: 503 },
    );
  }
  if (roles.error || !Array.isArray(roles.data) ||
      roles.data.length !== ROLES_REGISTRE_DISPONIBLES.length ||
      !ROLES_REGISTRE_DISPONIBLES.every((role) => roles.data.includes(role))) {
    console.error("[mgs-admin] Les rôles fins ne sont pas activés dans le schéma.");
    return NextResponse.json(
      { error: "La gestion des rôles nécessite une mise à jour de la base de données avant utilisation." },
      { status: 503 },
    );
  }

  const etatsSecurite = new Map((securite.data ?? []).map((ligne) => [ligne.admin_email, ligne]));
  const administrateurs = ((lignes.data ?? []) as Omit<Administrateur, "locked_at" | "locked_until" | "failed_attempts">[])
    .map((administrateur) => {
      const etat = etatsSecurite.get(administrateur.email);
      return {
        ...administrateur,
        role: roleDepuisRegistre(administrateur.role) ?? administrateur.role,
        locked_at: etat?.locked_at ?? null,
        locked_until: etat?.locked_until ?? null,
        failed_attempts: etat?.failed_attempts ?? 0,
      };
    });

  // Un role illisible n'est pas remplace par un role par defaut : il est signale
  // tel quel a l'ecran, qui affiche « role inconnu ». Le registre est la source
  // de verite des droits — inventer `admin` pour une ligne corrompue
  // accordait a quelqu'un un droit que personne ne lui a donne.
  return NextResponse.json({
    administrateurs,
    roles: roles.data,
    proprietaires: proprietaires.count ?? 0,
    moiInscritLe: administrateurs.find((admin) => admin.email === authorization.email)?.created_at ?? null,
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

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  // Accorder un acces est le point de persistance d'une session volee : le
  // registre ne s'ecrit qu'apres une confirmation recente, comme les secrets.
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaAjout.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Inscription invalide." }, { status: 400 });
  }
  const { email, role } = parsed.data;
  const roleStocke = roleVersRegistre(role);

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("platform_admins")
    // `.select()` apres `insert` : c'est ce qui distingue « enregistre » de
    // « la ligne existe deja ». Un `insert` sans `select` repond `ok: true` et
    // laisse l'ecran afficher un succes qui n'a rien change.
    .insert({ email, role: roleStocke })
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

  // S'assurer qu'un compte Auth existe pour que l'administrateur inscrit au
  // registre puisse demander et recevoir un lien de connexion.
  let compteAuthPret = false;
  let avertissementCompte: string | null = null;
  try {
    const { data: idExistant, error: erreurRecherche } = await supabase.rpc("user_id_par_email", { p_email: email });
    if (erreurRecherche) throw erreurRecherche;
    if (!idExistant) {
      const { error: erreurAuth } = await supabase.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { tenant: "mgs" },
      });
      if (erreurAuth) {
        const msg = erreurAuth.message?.toLowerCase() ?? "";
        if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
          compteAuthPret = true;
        } else {
          throw erreurAuth;
        }
      } else {
        compteAuthPret = true;
      }
    } else {
      compteAuthPret = true;
    }
  } catch (erreurAuth) {
    console.error("[mgs-admin] Préparation du compte de connexion impossible.", {
      email,
      message: erreurAuth instanceof Error ? erreurAuth.message : "Erreur inconnue",
    });
    avertissementCompte =
      "Compte inscrit au registre, mais le compte de connexion n’a pas pu être préparé. Demandez à la personne de réessayer plus tard depuis la page de connexion, ou vérifiez le compte Auth.";
  }

  // `avant: null` parce qu'il n'y avait rien : c'est une creation. `apres` porte
  // l'adresse et le role, ce que la colonne `email` rend de toute facon — le
  // role ne se lit nulle part ailleurs dans le journal, donc sans ce champ la
  // trace ne dirait pas ce qui a ete accorde.
  const administrateur = { ...data, role };
  await journaliserAction(supabase, authorization.email, {
    action: "administrateur_ajoute",
    cible: "platform_admins",
    cible_id: email,
    avant: null,
    apres: { email, role },
    detail: { compte_auth_pret: compteAuthPret },
  });

  return NextResponse.json(
    {
      administrateur,
      compte_auth_pret: compteAuthPret,
      ...(avertissementCompte ? { avertissement: avertissementCompte } : {}),
    },
    { status: 201 },
  );
}

export async function DELETE(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaRetrait.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Retrait invalide." }, { status: 400 });
  }
  const email = parsed.data.email;

  const mutation = await modifierRegistre(request, email, "delete", undefined, authorization);
  if ("response" in mutation) return mutation.response;

  await journaliserAction(mutation.supabase, mutation.authorization.email, {
    action: "administrateur_retire",
    cible: "platform_admins",
    cible_id: email,
    avant: { email, role: mutation.result.previous_role },
    apres: null,
    detail: null,
  });

  return NextResponse.json({ ok: true, retire: email });
}

export async function PATCH(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schemaRole.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Modification de rôle invalide." }, { status: 400 });
  }

  const { email, role } = parsed.data;
  const mutation = await modifierRegistre(request, email, "set_role", role, authorization);
  if ("response" in mutation) return mutation.response;

  if (mutation.result.outcome === "role_updated") {
    await journaliserAction(mutation.supabase, mutation.authorization.email, {
      action: "administrateur_role_modifie",
      cible: "platform_admins",
      cible_id: email,
      avant: { email, role: roleDepuisRegistre(mutation.result.previous_role) ?? mutation.result.previous_role },
      apres: { email, role: roleDepuisRegistre(mutation.result.new_role) ?? mutation.result.new_role },
      detail: null,
    });
  }

  return NextResponse.json({
    ok: true,
    administrateur: { email, role: roleDepuisRegistre(mutation.result.new_role) ?? role },
  });
}

/**
 * Le type export du module n'est utilise que pour le role : la contrainte SQL
 * `platform_admins_role_valide` est la seule source de verite des valeurs
 * possibles, et `z.enum(ROLES_REGISTRE_DISPONIBLES)` la reprend. Ce re-export evite
 * que l'import de `NiveauAdministration` ne soit signale comme inutile par un
 * lecteur qui ne voit pas la contrainte.
 */
export type RoleRegistre = NiveauAdministration & keyof typeof RANG_DES_NIVEAUX;
