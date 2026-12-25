"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";

import {
  Badge,
  Confirmation,
  Drawer,
  EtatVide,
  FileMessages,
  Squelette,
  TableauDonnees,
  SelecteurModeAffichage,
  type ColonneTableau,
  type ModeAffichage,
  type MessageBandeau,
  type Ton,
} from "@/components/ui";
import { ROLES_REGISTRE_DISPONIBLES } from "@/lib/roles-administration";

import { exporterListeCsv } from "./admin/export-csv";
import { raisonDepuisErreur } from "./admin/raison-erreur";
import { estAnnulationStepUp, fetchAvecReauthentification, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
import { CodeSegmente } from "./admin/code-segmente";
import styles from "./admin-registre.module.css";
import { BarreFiltres, GrilleKpi, KpiConsole, PanneauConsole } from "./admin/console-ui";

/**
 * Registre des administrateurs de la plateforme.
 *
 * ---------------------------------------------------------------------------
 * L'ECRAN QUI REND VISIBLE UNE REGLE DE SECURITE
 * ---------------------------------------------------------------------------
 * Le registre propose les six rôles réellement acceptés par le schéma livré.
 * L'interdit qui compte n'est pas dans la table : on ne peut pas retirer le
 * dernier propriétaire, sinon plus personne ne pourrait administrer la
 * plateforme. Cette règle vit dans
 * `app/api/admin/registre/route.ts`, qui compare les dates d'inscription et
 * applique chaque changement dans une transaction SQL verrouillée.
 *
 * Un refus qui n'apparait qu'apres le clic est un refus qu'un operateur
 * d'astreinte peut ne pas voir venir. C'est pourquoi le compte de
 * propriétaires est demandé AVEC la liste, et pourquoi le bouton de retrait du
 * dernier propriétaire est désactivé, avec la raison écrite à côté. L'écran
 * montre la règle ; la route l'applique. Aucune des deux ne
 * remplace l'autre : une regle appliquee cote serveur peut etre affichee cote
 * client, mais l'inverse n'est jamais vrai.
 *
 * ---------------------------------------------------------------------------
 * L'AJOUT EST UN ENREGISTREMENT, PAS UNE DEMANDE
 * ---------------------------------------------------------------------------
 * Inscrire une adresse lui donne acces a toute la plateforme, sans validation
 * ni double inscription : c'est ce que fait la base, et l'ecran le dit plutot
 * que de le laisser decouvrir.
 *
 * Le formulaire ne propose que les niveaux réellement stockables, nommés en
 * toutes lettres, avec une phrase qui dit ce que chacun permet. Un niveau inventé
 * serait refuse par `check_platform_admin_role()` — donc presente ici comme
 * possible, puis corrigé à l'exécution, ce qui est la pire façon de perdre la
 * confiance de quelqu'un dans un ecran d'administration. La liste des niveaux
 * est donc unique : celle du module, celle du formulaire et celle du tableau
 * des comptes sortent de la même constante.
 *
 * Contrat appelé, celui de `app/api/admin/registre` :
 *
 *   GET    /api/admin/registre
 *            -> 503 { error }                      registre illisible
 *            -> 200 { administrateurs: [{ email, role, created_at }], proprietaires: number, moi: string }
 *   POST   /api/admin/registre { email, role }
 *            -> 400 { error }                     entree invalide
 *            -> 409 { error }                     adresse deja inscrite
 *            -> 503 { error }                     ecriture impossible
 *            -> 201 { administrateur: { email, role, created_at } }
 *   DELETE /api/admin/registre { email }
 *            -> 400 { error }   404 { error }     adresse inconnue
 *            -> 403 { error }                     compte antérieur à l'acteur
 *            -> 409 { error }                     dernier propriétaire
 *            -> 503 { error }                     ecriture impossible
 *            -> 200 { ok: true, retire: string }
 *   PATCH  /api/admin/registre { email, role }
 *            -> 403 { error }                     compte antérieur à l'acteur
 *            -> 409 { error }                     dernier propriétaire
 *            -> 200 { ok: true, administrateur }
 */

const URL_REGISTRE = "/api/admin/registre";

const DESCRIPTION_ROLE: Record<
  (typeof ROLES_REGISTRE_DISPONIBLES)[number],
  { libelle: string; description: string; ton: Ton }
> = {
  owner: {
    libelle: "Propriétaire",
    description: "Gère tous les accès MGS et les permissions. Conserve aussi l’administration des boutiques clientes.",
    ton: "rouge",
  },
  administrator: {
    libelle: "Administrateur",
    description: "Gère les opérations courantes MGS et conserve l’administration des boutiques clientes.",
    ton: "bleu",
  },
  support: {
    libelle: "Support",
    description: "Traite les tickets et demandes d’assistance. N’accède pas aux factures ni aux outils de développement.",
    ton: "orange",
  },
  developer: {
    libelle: "Développeur",
    description: "Accède aux outils de développement et à leur environnement isolé. Ne gère ni les tickets ni la facturation.",
    ton: "bleu",
  },
  accounting: {
    libelle: "Comptabilité",
    description: "Consulte et gère les factures et abonnements. N’accède pas aux tickets ni aux outils de développement.",
    ton: "vert",
  },
  read_only: {
    libelle: "Lecture seule",
    description: "Consulte les sections autorisées sans effectuer de modification.",
    ton: "neutre",
  },
};

const NIVEAUX = ROLES_REGISTRE_DISPONIBLES.map((valeur) => ({
  valeur,
  ...DESCRIPTION_ROLE[valeur],
}));

type Administrateur = {
  email: string;
  role: string;
  created_at: string;
  locked_at: string | null;
  locked_until: string | null;
  failed_attempts: number;
  two_factor_enabled: boolean;
};

const ADMINISTRATEURS_VIDES: Administrateur[] = [];

type Registre = {
  administrateurs: Administrateur[];
  roles: Niveau["valeur"][];
  proprietaires: number;
  moi: string;
  moiInscritLe: string | null;
};

type Niveau = (typeof NIVEAUX)[number];

function niveauConnu(role: string): Niveau | null {
  return NIVEAUX.find((niveau) => niveau.valeur === role) ?? null;
}

function dateFr(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

function nombreFr(valeur: number): string {
  return valeur.toLocaleString("fr-FR");
}

/** Normalise la recherche pour trouver un role meme sans ses accents. */
function normaliserRecherche(valeur: string): string {
  return valeur.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/**
 * Un role que le registre ne connait pas est affiche tel quel, en pastille
 * d'alerte, jamais remplace par `admin`. Le registre est la source de verite des
 * droits : afficher un role invente devant une ligne reelle donnerait a
 * quelqu'un l'illusion d'une autorisation qui n'existe pas.
 */
function roleAffiche(role: string): ReactNode {
  const niveau = niveauConnu(role);
  return <Badge ton={niveau ? niveau.ton : "orange"}>{niveau ? niveau.libelle : `Rôle inconnu : ${role}`}</Badge>;
}

function raisonDe(erreur: unknown): string {
  return raisonDepuisErreur(erreur, "L’opération n’a pas abouti.");
}

/** Lecture de la reponse de `GET` : `null` si la forme n'est pas exploitable. */
function lireRegistre(corps: unknown): Registre | null {
  if (!corps || typeof corps !== "object") return null;
  const enveloppe = corps as Record<string, unknown>;
  const rolesLus = Array.isArray(enveloppe.roles)
    ? enveloppe.roles.filter((role): role is Niveau["valeur"] =>
        typeof role === "string" && ROLES_REGISTRE_DISPONIBLES.some((connu) => connu === role),
      )
    : [];
  if (
    !Array.isArray(enveloppe.administrateurs) ||
    rolesLus.length !== ROLES_REGISTRE_DISPONIBLES.length ||
    typeof enveloppe.proprietaires !== "number" ||
    !Number.isSafeInteger(enveloppe.proprietaires) ||
    enveloppe.proprietaires < 0
  ) return null;

  const administrateurs: Administrateur[] = [];
  for (const brut of enveloppe.administrateurs) {
    if (!brut || typeof brut !== "object") continue;
    const ligne = brut as Record<string, unknown>;
    if (typeof ligne.email !== "string" || typeof ligne.role !== "string") continue;
    administrateurs.push({
      email: ligne.email,
      role: ligne.role,
      created_at: typeof ligne.created_at === "string" ? ligne.created_at : "",
      locked_at: typeof ligne.locked_at === "string" ? ligne.locked_at : null,
      locked_until: typeof ligne.locked_until === "string" ? ligne.locked_until : null,
      failed_attempts: typeof ligne.failed_attempts === "number" ? ligne.failed_attempts : 0,
      two_factor_enabled: ligne.two_factor_enabled === true,
    });
  }

  return {
    administrateurs,
    roles: rolesLus,
    proprietaires: enveloppe.proprietaires,
    moi: typeof enveloppe.moi === "string" ? enveloppe.moi : "",
    moiInscritLe: typeof enveloppe.moiInscritLe === "string" ? enveloppe.moiInscritLe : null,
  };
}

export function AdminRegistre({
  relecture = 0,
}: {
  /** Compteur du bouton « Actualiser » global : en dependance de l'effet de montage, il relit la route. */
  relecture?: number;
} = {}) {
  const router = useRouter();
  const [modeAffichage, setModeAffichage] = useState<ModeAffichage>("grille");
  const [registre, setRegistre] = useState<Registre | null>(null);
  const [chargement, setChargement] = useState(true);
  const [messages, setMessages] = useState<MessageBandeau[]>([]);
  /**
   * Un refus qui ne disparait pas tout seul.
   *
   * Les messages ordinaires passent par `FileMessages`, qui s'effacent. Pas
   * ceux-ci : « plus aucun propriétaire » ou « reinscrivez
   * cette adresse » demandent une action, et un avertissement qui disparait
   * tout seul est un avertissement qui n'a pas ete lu.
   */
  const [alerte, setAlerte] = useState<string | null>(null);
  const [erreurAjout, setErreurAjout] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof ROLES_REGISTRE_DISPONIBLES)[number]>("read_only");
  const [aInscrire, setAInscrire] = useState<{ email: string; role: Niveau } | null>(null);
  const [ajoutEnCours, setAjoutEnCours] = useState(false);

  const [aRetirer, setARetirer] = useState<Administrateur | null>(null);
  const [retraitEnCours, setRetraitEnCours] = useState(false);
  const [rolesChoisis, setRolesChoisis] = useState<Record<string, Niveau["valeur"]>>({});
  const [aChangerRole, setAChangerRole] = useState<{ administrateur: Administrateur; niveau: Niveau } | null>(null);
  const [changementRoleEnCours, setChangementRoleEnCours] = useState(false);
  const [aDebloquer, setADebloquer] = useState<Administrateur | null>(null);
  const [codeRemplacement, setCodeRemplacement] = useState("");
  const [confirmationCodeRemplacement, setConfirmationCodeRemplacement] = useState("");
  const [reinitialisationEnCours, setReinitialisationEnCours] = useState(false);
  const [aReinitialiserTotp, setAReinitialiserTotp] = useState<Administrateur | null>(null);
  const [raisonTotp, setRaisonTotp] = useState("");
  const [reinitTotpEnCours, setReinitTotpEnCours] = useState(false);
  const [rechercheRegistre, setRechercheRegistre] = useState("");
  const [roleFiltre, setRoleFiltre] = useState("");

  const idFormulaire = useId();

  const sequence = useMemo(() => ({ valeur: 0 }), []);

  /**
   * Recharge le registre. Utilisé après CHAQUE écriture, jamais pour mettre à
   * jour une ligne sur place : le nombre de propriétaires est recompté à chaque lecture et
   * c'est lui qui decide du verrouillage, donc une ligne ajoutee localement
   * pourrait dire vrai alors que la base dit autre chose.
   */
  const recharger = useCallback(async () => {
    const mien = ++sequence.valeur;
    setChargement(true);
    setAlerte(null);
    try {
      const reponse = await fetch(URL_REGISTRE, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message = reponse.status === 401
          ? MESSAGE_SESSION_EXPIREE
          : corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
            ? ((corps as Record<string, unknown>).error as string)
            : "Le registre est momentanément indisponible.";
        throw new Error(message);
      }
      const lu = lireRegistre(corps);
      if (!lu) throw new Error("Le registre a renvoyé une réponse illisible.");
      if (mien === sequence.valeur) setRegistre(lu);
    } catch (erreur) {
      if (mien !== sequence.valeur) return;
      const message = raisonDe(erreur);
      // L'echec de lecture s'affiche de facon persistante : sans registre, on
      // ne sait plus qui a le droit de quoi, et le tableau muet se lirait
      // comme un registre vide — donc comme une invitation a re-inscrire tout
      // le monde.
      setAlerte(message);
      setRegistre(null);
    } finally {
      if (mien === sequence.valeur) setChargement(false);
    }
  }, [sequence]);

  useEffect(() => {
    void recharger();
  }, [recharger, relecture]);

  const ajouter = useCallback(
    (evenement: FormEvent) => {
      evenement.preventDefault();
      if (ajoutEnCours || !registre) return;
      if (!/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
        setErreurAjout("Indiquez une adresse e-mail valide.");
        document.getElementById(`${idFormulaire}-email`)?.focus();
        return;
      }
      setErreurAjout(null);
      setAInscrire({ email: email.trim(), role: { valeur: role, ...DESCRIPTION_ROLE[role] } });
      setAlerte(null);
    },
    [ajoutEnCours, email, registre, role, idFormulaire],
  );

  const confirmerInscription = useCallback(async () => {
    if (!aInscrire || ajoutEnCours) return;
    setAjoutEnCours(true);
    setAlerte(null);
    try {
      const reponse = await fetchAvecReauthentification(URL_REGISTRE, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: aInscrire.email, role: aInscrire.role.valeur }),
      });
      // Échap : aucun code saisi, on n'inscrit rien et on ne dit rien.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message =
          corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
            ? ((corps as Record<string, unknown>).error as string)
            : "Administrateur non enregistré.";
        if (reponse.status === 401 || reponse.status === 409) setAlerte(message);
        else setMessages((courants) => [{ id: Date.now(), ton: "orange", texte: message }, ...courants]);
        return;
      }
      const avertissement =
        corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).avertissement === "string"
          ? ((corps as Record<string, unknown>).avertissement as string)
          : null;
      const comptePret =
        corps && typeof corps === "object" && (corps as Record<string, unknown>).compte_auth_pret === true;
      setMessages((courants) => [
        {
          id: Date.now(),
          ton: "vert",
          texte: comptePret
            ? `${aInscrire.email} est inscrit au registre. La personne peut demander un lien depuis la page de connexion.`
            : `${aInscrire.email} est inscrit au registre.`,
        },
        ...(avertissement ? [{ id: Date.now() + 1, ton: "orange" as const, texte: avertissement }] : []),
        ...courants,
      ]);
      setEmail("");
      setAInscrire(null);
      await recharger();
    } catch (erreur) {
      setMessages((courants) => [{ id: Date.now(), ton: "orange", texte: raisonDe(erreur) }, ...courants]);
    } finally {
      setAjoutEnCours(false);
    }
  }, [aInscrire, ajoutEnCours, recharger]);

  const retirer = useCallback(async () => {
    if (!aRetirer || retraitEnCours) return;
    const estSoi = registre?.moi === aRetirer.email;
    setRetraitEnCours(true);
    setAlerte(null);
    try {
      const reponse = await fetchAvecReauthentification(URL_REGISTRE, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: aRetirer.email }),
      });
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message =
          corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
            ? ((corps as Record<string, unknown>).error as string)
            : "Administrateur non retiré.";
        setAlerte(message);
        return;
      }
      if (estSoi) {
        setMessages((courants) => [{ id: Date.now(), ton: "vert", texte: "Votre compte a été retiré de la plateforme. Redirection vers la page de connexion..." }, ...courants]);
        setARetirer(null);
        router.replace("/connexion");
        return;
      }
      setMessages((courants) => [{ id: Date.now(), ton: "vert", texte: `${aRetirer.email} n’a plus accès à la plateforme.` }, ...courants]);
      setARetirer(null);
      await recharger();
    } catch (erreur) {
      setAlerte(raisonDe(erreur));
    } finally {
      setRetraitEnCours(false);
    }
  }, [aRetirer, recharger, retraitEnCours, registre?.moi, router]);

  const changerRole = useCallback(async () => {
    if (!aChangerRole || changementRoleEnCours) return;
    setChangementRoleEnCours(true);
    setAlerte(null);
    try {
      const { administrateur, niveau } = aChangerRole;
      const reponse = await fetchAvecReauthentification(URL_REGISTRE, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: administrateur.email, role: niveau.valeur }),
      });
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message =
          corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
            ? ((corps as Record<string, unknown>).error as string)
            : "Le rôle n’a pas été modifié.";
        setAlerte(message);
        return;
      }
      setMessages((courants) => [
        { id: Date.now(), ton: "vert", texte: `${administrateur.email} a maintenant le niveau « ${niveau.libelle} ».` },
        ...courants,
      ]);
      setAChangerRole(null);
      setRolesChoisis((courants) => {
        const prochains = { ...courants };
        delete prochains[administrateur.email];
        return prochains;
      });
      await recharger();
    } catch (erreur) {
      setAlerte(raisonDe(erreur));
    } finally {
      setChangementRoleEnCours(false);
    }
  }, [aChangerRole, changementRoleEnCours, recharger]);

  const fermerReinitialisation = useCallback(() => {
    if (reinitialisationEnCours) return;
    setADebloquer(null);
    setCodeRemplacement("");
    setConfirmationCodeRemplacement("");
  }, [reinitialisationEnCours]);

  const reinitialiserCode = useCallback(async (evenement: FormEvent<HTMLFormElement>) => {
    evenement.preventDefault();
    if (!aDebloquer || reinitialisationEnCours) return;
    if (!/^[\x21-\x7e]{8}$/.test(codeRemplacement) || codeRemplacement !== confirmationCodeRemplacement) {
      setAlerte("Le nouveau code doit contenir 8 caractères sans espace et être confirmé à l’identique.");
      return;
    }
    setReinitialisationEnCours(true);
    setAlerte(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/security-phrase/reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: aDebloquer.email, phrase: codeRemplacement }),
      });
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(response)) return;
      const body = await response.json().catch(() => null) as {
        error?: unknown;
        ok?: unknown;
        unlocked?: unknown;
      } | null;
      if (!response.ok) {
        throw new Error(typeof body?.error === "string" ? body.error : "Le compte n’a pas pu être débloqué.");
      }
      if (body?.ok !== true || typeof body.unlocked !== "boolean") {
        throw new Error("Le serveur n’a pas confirmé le remplacement du code.");
      }
      setMessages((current) => [
        {
          id: Date.now(),
          ton: "vert",
          texte: body.unlocked
            ? `Le code de ${aDebloquer.email} a été remplacé et son compte déverrouillé.`
            : `Le code de ${aDebloquer.email} a été remplacé.`,
        },
        ...current,
      ]);
      setADebloquer(null);
      setCodeRemplacement("");
      setConfirmationCodeRemplacement("");
      await recharger();
    } catch (error) {
      setAlerte(raisonDe(error));
    } finally {
      setReinitialisationEnCours(false);
    }
  }, [aDebloquer, codeRemplacement, confirmationCodeRemplacement, recharger, reinitialisationEnCours]);

  const fermerReinitialisationTotp = useCallback(() => {
    if (reinitTotpEnCours) return;
    setAReinitialiserTotp(null);
    setRaisonTotp("");
  }, [reinitTotpEnCours]);

  const reinitialiserTotp = useCallback(async (evenement: FormEvent<HTMLFormElement>) => {
    evenement.preventDefault();
    if (!aReinitialiserTotp || reinitTotpEnCours) return;
    const raison = raisonTotp.trim();
    if (raison.length < 20) {
      setAlerte("La raison doit comporter au moins 20 caractères.");
      document.getElementById(`${idFormulaire}-raison-totp`)?.focus();
      return;
    }
    setReinitTotpEnCours(true);
    setAlerte(null);
    try {
      const response = await fetchAvecReauthentification("/api/admin/securite/totp/reinitialiser", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: aReinitialiserTotp.email, raison }),
      });
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(response)) return;
      const body = await response.json().catch(() => null) as {
        error?: unknown;
        reinitialise?: unknown;
      } | null;
      if (!response.ok) {
        throw new Error(
          typeof body?.error === "string" ? body.error : "La réinitialisation n’a pas abouti.",
        );
      }
      if (body?.reinitialise !== true) {
        throw new Error("Le serveur n’a pas confirmé la réinitialisation.");
      }
      setMessages((current) => [
        {
          id: Date.now(),
          ton: "vert",
          texte: `La vérification en deux étapes de ${aReinitialiserTotp.email} a été réinitialisée. Ses connexions ont été fermées ; à sa prochaine connexion, il devra remettre en place le code de son application.`,
        },
        ...current,
      ]);
      setAReinitialiserTotp(null);
      setRaisonTotp("");
      await recharger();
    } catch (error) {
      setAlerte(raisonDe(error));
    } finally {
      setReinitTotpEnCours(false);
    }
  }, [aReinitialiserTotp, raisonTotp, recharger, reinitTotpEnCours, idFormulaire]);

  const effacerMessage = useCallback((id: number) => {
    setMessages((courants) => courants.filter((message) => message.id !== id));
  }, []);

  const administrateurs = registre?.administrateurs ?? ADMINISTRATEURS_VIDES;
  const proprietaires = registre?.proprietaires ?? 0;
  const rolesFiltres = useMemo(
    () => [...new Set(administrateurs.map((administrateur) => administrateur.role))].sort(),
    [administrateurs],
  );
  const administrateursFiltres = useMemo(() => {
    const recherche = normaliserRecherche(rechercheRegistre.trim());
    return administrateurs.filter((administrateur) => {
      if (roleFiltre && administrateur.role !== roleFiltre) return false;
      if (!recherche) return true;
      const libelleRole = niveauConnu(administrateur.role)?.libelle ?? administrateur.role;
      return [administrateur.email, administrateur.role, libelleRole]
        .some((valeur) => normaliserRecherche(valeur).includes(recherche));
    });
  }, [administrateurs, rechercheRegistre, roleFiltre]);

  /** Exporte la liste filtree des comptes, avec le code et le libelle de leur role. */
  function exporterRegistre() {
    if (!administrateursFiltres.length) return;
    exporterListeCsv(
      "administrateurs-mgs",
      ["Adresse e-mail", "Rôle", "Code du rôle", "Inscrit le", "Votre compte"],
      administrateursFiltres.map((administrateur) => [
        administrateur.email,
        niveauConnu(administrateur.role)?.libelle ?? `Rôle inconnu : ${administrateur.role}`,
        administrateur.role,
        administrateur.created_at ? dateFr(administrateur.created_at) : "Date inconnue",
        administrateur.email === registre?.moi ? "oui" : "non",
      ]),
    );
  }

  /** L'ecran explique et anticipe les refus; la base reste l'autorite finale. */
  function retraitBloque(administrateur: Administrateur): boolean {
    return (
      administrateur.email.toLowerCase() === "philippefaizsanon@gmail.com" ||
      (administrateur.role === "owner" && proprietaires <= 1) ||
      comptePlusAncien(administrateur) ||
      !administrateur.created_at ||
      !registre?.moiInscritLe
    );
  }

  function comptePlusAncien(administrateur: Administrateur): boolean {
    if (!administrateur.created_at || !registre?.moiInscritLe) return false;
    const dateCible = Date.parse(administrateur.created_at);
    const dateActeur = Date.parse(registre.moiInscritLe);
    return Number.isFinite(dateCible) && Number.isFinite(dateActeur) && dateCible < dateActeur;
  }

  function actionRoleBloquee(administrateur: Administrateur): boolean {
    return (
      administrateur.email.toLowerCase() === "philippefaizsanon@gmail.com" ||
      administrateur.role === "owner" && proprietaires <= 1 ||
      administrateur.email === registre?.moi ||
      comptePlusAncien(administrateur) ||
      !administrateur.created_at ||
      !registre?.moiInscritLe ||
      !rolesChoisis[administrateur.email] ||
      rolesChoisis[administrateur.email] === administrateur.role
    );
  }

  function raisonDuBlocage(administrateur: Administrateur): string {
    if (administrateur.email.toLowerCase() === "philippefaizsanon@gmail.com") {
      return "Propriétaire fondateur protégé : retrait interdit.";
    }
    if (comptePlusAncien(administrateur)) return "Inscrit avant vous : retrait et changement de rôle interdits.";
    if (!administrateur.created_at || !registre?.moiInscritLe) return "Ancienneté inconnue : action interdite par prudence.";
    if (!(administrateur.role === "owner" && proprietaires <= 1)) return "";
    const soi = administrateur.email === registre?.moi;
    return soi
      ? "Vous êtes le dernier propriétaire : inscrivez un autre propriétaire avant de pouvoir retirer votre accès."
      : "Dernier propriétaire : son retrait est refusé tant qu’un autre propriétaire n’est pas inscrit.";
  }

  function raisonDuBlocageRole(administrateur: Administrateur): string {
    if (administrateur.email.toLowerCase() === "philippefaizsanon@gmail.com") {
      return "Propriétaire fondateur protégé : son rôle owner ne peut pas être modifié.";
    }
    if (comptePlusAncien(administrateur)) return "Inscrit avant vous : changement de rôle interdit.";
    if (!administrateur.created_at || !registre?.moiInscritLe) return "Ancienneté inconnue : rétrogradation interdite par prudence.";
    if (administrateur.email === registre?.moi) return "Vous ne pouvez pas modifier votre propre rôle.";
    if (administrateur.role === "owner" && proprietaires <= 1) return "Impossible de rétrograder le dernier propriétaire.";
    const roleChoisi = rolesChoisis[administrateur.email];
    if (!roleChoisi) return "Choisissez le nouveau rôle avant de confirmer.";
    if (roleChoisi === administrateur.role) return "Le compte possède déjà ce rôle.";
    return `Le rôle deviendra « ${niveauConnu(roleChoisi)?.libelle ?? roleChoisi} ».`;
  }

  const colonnes: ColonneTableau<Administrateur>[] = [
    {
      cle: "email",
      titre: "Compte",
      rendu: (administrateur) => {
        const soi = administrateur.email === registre?.moi;
        return (
          <span className={styles.compte}>
            <span className={styles.email}>{administrateur.email}</span>
            {soi ? <span className={styles.moi}>vous</span> : null}
          </span>
        );
      },
    },
    {
      cle: "role",
      titre: "Niveau",
      rendu: (administrateur) => (
        <span className={styles.niveau}>
          {roleAffiche(administrateur.role)}
          <small className={styles.roleCode}>{administrateur.role}</small>
        </span>
      ),
    },
    {
      cle: "inscription",
      titre: "Inscrit le",
      rendu: (administrateur) => (
        <span className={styles.date}>{administrateur.created_at ? dateFr(administrateur.created_at) : "date inconnue"}</span>
      ),
    },
    {
      cle: "securite",
      titre: "Sécurité",
      rendu: (administrateur) => {
        const verrouille = Boolean(
          administrateur.locked_at ||
          (administrateur.locked_until && Date.parse(administrateur.locked_until) > Date.now()),
        );
        const dateVerrouillage = administrateur.locked_at ?? administrateur.locked_until;
        return (
          <span className={styles.securite}>
            <span>
              {verrouille
                ? `Verrouillé${dateVerrouillage ? ` · ${dateFr(dateVerrouillage)}` : ""}`
                : administrateur.failed_attempts
                  ? `${administrateur.failed_attempts} échec(s) récent(s)`
                  : "Compte actif"}
            </span>
            <small className={`muted${administrateur.two_factor_enabled ? ` ${styles.totpActif}` : ""}`}>
              {administrateur.two_factor_enabled ? "Vérification en deux étapes activée" : "Vérification en deux étapes à activer"}
            </small>
            {administrateur.two_factor_enabled && administrateur.email !== registre?.moi ? (
              <button
                type="button"
                className={`ui-bouton-fantome ${styles.bouton}`}
                disabled={reinitTotpEnCours || chargement}
                onClick={() => {
                  setRaisonTotp("");
                  setAlerte(null);
                  setAReinitialiserTotp(administrateur);
                }}>
                Réinitialiser la vérification en deux étapes
              </button>
            ) : null}
          </span>
        );
      },
    },
    {
      cle: "action",
      titre: "",
      aligne: "droite",
      rendu: (administrateur) => {
        const bloque = retraitBloque(administrateur);
        const roleBloque = actionRoleBloquee(administrateur);
        const verrouille = Boolean(
          administrateur.locked_at ||
          (administrateur.locked_until && Date.parse(administrateur.locked_until) > Date.now()),
        );
        return (
          <span className={styles.action}>
            {administrateur.email !== registre?.moi && (
              <button
                type="button"
                className={`ui-bouton-fantome ${styles.bouton}`}
                disabled={reinitialisationEnCours || chargement}
                onClick={() => {
                  setCodeRemplacement("");
                  setConfirmationCodeRemplacement("");
                  setAlerte(null);
                  setADebloquer(administrateur);
                }}>
                {verrouille ? "Réinitialiser et débloquer" : "Réinitialiser le code"}
              </button>
            )}
            {bloque ? (
              // Le motif est ecrit dans la ligne, pas seulement dans un `title` :
              // une bulle de survol n'est ni lue par un lecteur d'ecran ni
              // visible sur un telephone, et c'est exactement l'information
              // qui doit rester quand l'agent passe son chemin.
              <span className={styles.bloque} id={`${idFormulaire}-blocage-${administrateur.email}`}>
                {raisonDuBlocage(administrateur)}
              </span>
            ) : null}
            <button
              type="button"
              className={`ui-bouton-danger ${styles.bouton}`}
              disabled={bloque || retraitEnCours || chargement}
              aria-describedby={bloque ? `${idFormulaire}-blocage-${administrateur.email}` : undefined}
              onClick={() => setARetirer(administrateur)}>
              Retirer
            </button>
            <span className={styles.actionRole}>
              {roleBloque ? (
                <span className={styles.bloque} id={`${idFormulaire}-role-blocage-${administrateur.email}`}>
                  {raisonDuBlocageRole(administrateur)}
                </span>
              ) : null}
              <label className={styles.champRole}>
                <span className="visually-hidden">Nouveau rôle pour {administrateur.email}</span>
                <select
                  className={styles.selectRole}
                  value={rolesChoisis[administrateur.email] ?? ""}
                  aria-describedby={roleBloque ? `${idFormulaire}-role-blocage-${administrateur.email}` : undefined}
                  onChange={(evenement) => {
                    const choix = registre?.roles.find((niveau) => niveau === evenement.target.value);
                    if (choix) setRolesChoisis((courants) => ({ ...courants, [administrateur.email]: choix }));
                  }}>
                  <option value="" disabled>Choisir un rôle</option>
                  {NIVEAUX.filter((niveau) => niveau.valeur !== administrateur.role).map((niveau) => (
                    <option key={niveau.valeur} value={niveau.valeur}>{niveau.libelle}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={`ui-bouton-fantome ${styles.bouton}`}
                disabled={roleBloque || changementRoleEnCours || chargement}
                aria-describedby={roleBloque ? `${idFormulaire}-role-blocage-${administrateur.email}` : undefined}
                onClick={() => {
                  const roleChoisi = NIVEAUX.find((niveau) => niveau.valeur === rolesChoisis[administrateur.email]);
                  if (roleChoisi) setAChangerRole({ administrateur, niveau: roleChoisi });
                }}>
                Changer le rôle
              </button>
            </span>
          </span>
        );
      },
    },
  ];

  const niveauChoisi = NIVEAUX.find((niveau) => niveau.valeur === role) ?? NIVEAUX[2];

  return (
    <section className={styles.ecran} aria-labelledby={`${idFormulaire}-titre`}>
      <FileMessages messages={messages} onEffacer={effacerMessage} />

      {alerte ? (
        <p className={styles.alerte} role="alert">
          <strong>{registre ? "Action requise." : "Registre indisponible."}</strong> {alerte}
          {alerte === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
          {!registre && !chargement ? (
            <button type="button" className={styles.actionAlerte} onClick={() => void recharger()}>
              Réessayer
            </button>
          ) : (
            <button type="button" className={styles.actionAlerte} onClick={() => setAlerte(null)}>
              J’ai compris
            </button>
          )}
        </p>
      ) : null}

      {registre && proprietaires <= 1 ? (
        <p className={styles.vigilance} role="status">
          Un seul propriétaire est inscrit. Son retrait ou sa rétrogradation est refusé. Inscrivez
          d’abord un second propriétaire pour pouvoir ensuite retirer ou rétrograder l’un des deux.
        </p>
      ) : null}

      <GrilleKpi auto>
        <KpiConsole icone="registre" ton="bleu" libelle="Comptes au registre" valeur={nombreFr(administrateurs.length)} note="tous niveaux" />
        <KpiConsole
          icone="securite"
          ton={!registre ? "neutre" : proprietaires <= 1 ? "rouge" : "vert"}
          libelle="Propriétaires"
          valeur={registre ? nombreFr(proprietaires) : "—"}
          note={
            !registre
              ? chargement
                ? "lecture en cours"
                : "registre indisponible"
              : proprietaires <= 1
                ? "dernier compte : retrait et rétrogradation bloqués"
                : "protégés par ancienneté"
          }
        />
        <KpiConsole
          icone="users"
          ton="neutre"
          libelle="Comptes affichés"
          valeur={nombreFr(administrateursFiltres.length)}
          note={rechercheRegistre || roleFiltre ? "selon la recherche" : "tous les comptes"}
        />
      </GrilleKpi>
      <p className={styles.precision}>
        Un propriétaire peut retirer ou rétrograder uniquement les comptes inscrits à la même date ou après
        lui. Les comptes dont l’ancienneté ne peut pas être vérifiée restent protégés.
      </p>

      <PanneauConsole
        titre="Inscrire un compte"
        description="L’inscription donne un accès immédiat : elle n’attend ni validation ni double inscription.">
      <form className={styles.ajout} noValidate onSubmit={ajouter}>
        <div className={styles.champsAjout}>
          <div className={styles.champ}>
            <label htmlFor={`${idFormulaire}-email`}>Adresse e-mail</label>
            <input
              id={`${idFormulaire}-email`}
              type="email"
              required
              autoComplete="off"
              aria-invalid={erreurAjout !== null}
              aria-describedby={erreurAjout !== null ? `${idFormulaire}-ajout-erreur` : undefined}
              value={email}
              placeholder="prenom.nom@exemple.com"
              onChange={(evenement) => { setEmail(evenement.target.value); setErreurAjout(null); }}
            />
          </div>
          <div className={styles.champ}>
            <label htmlFor={`${idFormulaire}-role`}>Niveau d’accès</label>
            <select
              id={`${idFormulaire}-role`}
              value={role}
              onChange={(evenement) => {
                const choix = ROLES_REGISTRE_DISPONIBLES.find((niveau) => niveau === evenement.target.value);
                if (choix) setRole(choix);
              }}>
              {NIVEAUX.filter((niveau) => registre?.roles.includes(niveau.valeur)).map((niveau) => (
                <option key={niveau.valeur} value={niveau.valeur}>
                  {niveau.libelle}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="ui-bouton" disabled={ajoutEnCours || !registre || chargement} aria-busy={ajoutEnCours || undefined}>
            {ajoutEnCours ? "Inscription…" : "Inscrire"}
          </button>
        </div>
        {erreurAjout ? <p className={styles.alerte} role="alert" id={`${idFormulaire}-ajout-erreur`}>{erreurAjout}</p> : null}
        <p className={styles.precision}>
          <span className={styles.precisionRole}>{niveauChoisi.libelle}</span> — {niveauChoisi.description} L’inscription
          donne un accès immédiat : elle n’attend ni validation ni double inscription.
        </p>
      </form>
      </PanneauConsole>

      <BarreFiltres>
        <label className={styles.champFiltre} htmlFor={`${idFormulaire}-recherche-registre`}>
          Rechercher un compte
          <input
            id={`${idFormulaire}-recherche-registre`}
            type="search"
            value={rechercheRegistre}
            onChange={(evenement) => setRechercheRegistre(evenement.target.value)}
            placeholder="E-mail ou niveau d’accès"
            autoComplete="off"
          />
        </label>
        <label className={styles.champFiltre} htmlFor={`${idFormulaire}-filtre-role`}>
          Filtrer par rôle
          <select
            id={`${idFormulaire}-filtre-role`}
            value={roleFiltre}
            onChange={(evenement) => setRoleFiltre(evenement.target.value)}>
            <option value="">Tous les rôles</option>
            {rolesFiltres.map((valeur) => (
              <option key={valeur} value={valeur}>
                {niveauConnu(valeur)?.libelle ?? `Rôle inconnu : ${valeur}`}
              </option>
            ))}
          </select>
        </label>
        <button
          className="ui-bouton-fantome"
          type="button"
          disabled={!registre || !administrateursFiltres.length || chargement}
          onClick={exporterRegistre}>
          Exporter les résultats CSV ({administrateursFiltres.length})
        </button>
        <SelecteurModeAffichage value={modeAffichage} onChange={setModeAffichage} />
      </BarreFiltres>

      {chargement && !registre ? (
        <Squelette lignes={4} colonnes={3} />
      ) : (
        <TableauDonnees
          colonnes={colonnes}
          lignes={administrateursFiltres}
          cleLigne={(administrateur) => administrateur.email}
          modeAffichage={modeAffichage}
          carteMobile={{ titre: (administrateur) => administrateur.email }}
          resume="comptes inscrits au registre des administrateurs">
          <EtatVide
            titre={administrateurs.length ? "Aucun compte ne correspond à ces filtres." : "Registre vide"}
            description={administrateurs.length
              ? "Modifiez la recherche ou le rôle sélectionné pour retrouver un compte."
              : "Aucun compte inscrit. Tant que le registre est vide, personne ne peut administrer la plateforme."}>
            {administrateurs.length ? (
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setRechercheRegistre("");
                  setRoleFiltre("");
                }}>
                Effacer la recherche et le filtre
              </button>
            ) : null}
          </EtatVide>
        </TableauDonnees>
      )}

      <Confirmation
        ouvert={aInscrire !== null}
        titre={aInscrire ? `Accorder l’accès « ${aInscrire.role.libelle} » à ${aInscrire.email} ?` : "Accorder cet accès ?"}
        description={
          aInscrire
            ? `${aInscrire.role.description} Cet accès à la plateforme sera immédiat.`
            : undefined
        }
        libelleConfirmer="Accorder l’accès"
        ton={aInscrire?.role.valeur === "owner" ? "rouge" : "orange"}
        enCours={ajoutEnCours}
        onConfirmer={confirmerInscription}
        onAnnuler={() => setAInscrire(null)}
      />
      <Confirmation
        ouvert={aRetirer !== null}
        titre={aRetirer ? `Retirer ${aRetirer.email} ?` : "Retirer ce compte ?"}
        description={
          aRetirer
            ? aRetirer.email === registre?.moi
              ? "Vous retirez votre propre accès. Vous reviendrez à l’écran de connexion à la fin de l’opération, et seul un autre compte pourra vous réinscrire."
              : `Ce compte perd immédiatement l’accès à la plateforme. Ses tickets, factures et espaces lui restent : rien n’est supprimé.`
            : undefined
        }
        libelleConfirmer="Retirer le compte"
        ton="rouge"
        enCours={retraitEnCours}
        onConfirmer={retirer}
        onAnnuler={() => setARetirer(null)}
      />
      <Confirmation
        ouvert={aChangerRole !== null}
        titre={aChangerRole ? `Changer le rôle de ${aChangerRole.administrateur.email} ?` : "Changer ce rôle ?"}
        description={
          aChangerRole
            ? `Le rôle passera de « ${niveauConnu(aChangerRole.administrateur.role)?.libelle ?? aChangerRole.administrateur.role} » à « ${aChangerRole.niveau.libelle} ». ${aChangerRole.niveau.description} Les permissions changent immédiatement; aucun compte ni aucune donnée ne sont supprimés.`
            : undefined
        }
        libelleConfirmer="Confirmer le nouveau rôle"
        ton={aChangerRole?.niveau.valeur === "owner" ? "rouge" : "orange"}
        enCours={changementRoleEnCours}
        onConfirmer={changerRole}
        onAnnuler={() => setAChangerRole(null)}
      />
      <Drawer
        open={aDebloquer !== null}
        title={aDebloquer ? `Réinitialiser le code de ${aDebloquer.email}` : "Réinitialiser le code"}
        description="Choisissez un code provisoire et transmettez-le au titulaire par un canal privé. Le titulaire pourra ensuite le modifier depuis son compte."
        onClose={fermerReinitialisation}
        closeDisabled={reinitialisationEnCours}>
        <form className={styles.ajout} noValidate onSubmit={(evenement) => void reinitialiserCode(evenement)}>
          <div className={styles.champ}>
            <CodeSegmente
              legende="Nouveau code personnel (8 caractères)"
              valeur={codeRemplacement}
              onChange={setCodeRemplacement}
              label={`Nouveau code personnel pour ${aDebloquer?.email ?? "le compte cible"}`}
              autoComplete="off"
              masque
            />
          </div>
          <div className={styles.champ}>
            <CodeSegmente
              legende="Confirmer le nouveau code"
              valeur={confirmationCodeRemplacement}
              onChange={setConfirmationCodeRemplacement}
              label={`Confirmation du nouveau code pour ${aDebloquer?.email ?? "le compte cible"}`}
              autoComplete="off"
              masque
            />
          </div>
          <p className={styles.precision}>Le code n’est pas gardé tel quel : seule une preuve vérifiable est conservée côté serveur, et il n’est pas écrit dans l’historique. Votre propre code sera demandé avant l’enregistrement.</p>
          <div className={styles.action}>
            <button type="button" className="ui-bouton-fantome" onClick={fermerReinitialisation} disabled={reinitialisationEnCours}>
              Annuler
            </button>
            <button
              type="submit"
              className="ui-bouton"
              disabled={
                reinitialisationEnCours ||
                !/^[\x21-\x7e]{8}$/.test(codeRemplacement) ||
                codeRemplacement !== confirmationCodeRemplacement
              }>
              {reinitialisationEnCours ? "Enregistrement…" : "Remplacer le code"}
            </button>
          </div>
        </form>
      </Drawer>
      <Drawer
        open={aReinitialiserTotp !== null}
        title={
          aReinitialiserTotp
            ? `Réinitialiser la vérification en deux étapes de ${aReinitialiserTotp.email}`
            : "Réinitialiser la vérification en deux étapes"
        }
        description="Le secret lié aux codes de vérification et les codes de secours seront supprimés, et toutes les connexions de ce compte seront fermées. À sa prochaine connexion, le titulaire devra remettre en place le code de son application. Votre propre code personnel sera demandé."
        onClose={fermerReinitialisationTotp}
        closeDisabled={reinitTotpEnCours}>
        <form className={styles.ajout} noValidate onSubmit={(evenement) => void reinitialiserTotp(evenement)}>
          <div className={styles.champ}>
            <label htmlFor={`${idFormulaire}-raison-totp`}>
              Raison de la réinitialisation (20 caractères minimum)
            </label>
            <textarea
              id={`${idFormulaire}-raison-totp`}
              value={raisonTotp}
              onChange={(evenement) => setRaisonTotp(evenement.target.value)}
              minLength={20}
              maxLength={500}
              rows={3}
              required
              disabled={reinitTotpEnCours}
            />
          </div>
          <p className={styles.precision}>
            La raison est gardée dans l’historique ; aucun secret n’y figure.
          </p>
          <div className={styles.action}>
            <button
              type="button"
              className="ui-bouton-fantome"
              onClick={fermerReinitialisationTotp}
              disabled={reinitTotpEnCours}>
              Annuler
            </button>
            <button
              type="submit"
              className="ui-bouton"
              disabled={reinitTotpEnCours || raisonTotp.trim().length < 20}>
              {reinitTotpEnCours ? "Réinitialisation…" : "Réinitialiser la vérification en deux étapes"}
            </button>
          </div>
        </form>
      </Drawer>
    </section>
  );
}
