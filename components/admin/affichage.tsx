/**
 * Comment une valeur se dit a l'ecran.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Les dates, les nombres et les pastilles d'etat etaient ecrits dans le corps de
 * `admin-dashboard.tsx`, a cote de l'etat qui lespilote. Deux consequences
 * concretes : une regle d'affichage ne pouvait etre revue qu'en ouvrant un
 * fichier de 1 400 lignes, et « un site qui ne repond pas » se disait
 * differently d'un panneau a l'autre selon la ligne qui portait le mot. Ce
 * module regroupe la totalite des rendus de valeur : un endroit ou changer la
 * facon de nommer un etat.
 */

import { useEffect, useState } from "react";

import { Badge, type Ton } from "@/components/ui";
import { formaterDateAdmin, formaterDateSeuleAdmin } from "@/lib/admin-date-format";
import { TITRE_STATUT_COMPTE_ESPACE } from "@/lib/espaces-libelles";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { nonRenseigneAccorde } from "./console-pro";

import type { Membre, Site } from "./contrat";

/**
 * Statut d'espace tel que renvoye par les listes du backend : le vocabulaire
 * brut de la base (« actif »/« suspendu ») pour les espaces, le vocabulaire
 * traduit (« active »/« suspended ») pour les sites rattaches. Les deux
 * formes disent la meme chose — comparer a une seule suffisait a afficher
 * « Suspendu » sur des espaces actifs (bug mesure en production).
 */
export function espaceEstActif(statut: unknown): boolean {
  return statut === "active" || statut === "actif";
}

export function libelleStatutEspace(statut: unknown): string {
  if (statut === "active" || statut === "actif") return "Actif";
  if (statut === "suspended" || statut === "suspendu") return "Suspendu";
  if (statut === "archived" || statut === "archive") return "Archivé";
  return "Statut à vérifier";
}

export function displayDate(value: string | null) {
  return formaterDateAdmin(value);
}

/** Formate une date sans heure, pour une echeance stockee en type SQL `date`. */
export function displayDateSeule(value: string | null) {
  return formaterDateSeuleAdmin(value);
}

/** Donne une alerte de renouvellement selon le jour local de l'administrateur. */
export function badgeExpirationDomaine(value: string | null) {
  if (!value) return <Badge>{nonRenseigneAccorde("Échéance")}</Badge>;
  const [annee, mois, jour] = value.split("-").map(Number);
  const maintenant = new Date();
  const aujourdHui = Date.UTC(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate());
  const echeance = Date.UTC(annee, mois - 1, jour);
  const jours = Math.round((echeance - aujourdHui) / 86_400_000);
  if (jours < 0) return <Badge ton="rouge">Échue depuis {Math.abs(jours)} j</Badge>;
  if (jours === 0) return <Badge ton="orange">Échéance aujourd’hui</Badge>;
  if (jours <= 30) return <Badge ton="orange">À renouveler sous {jours} j</Badge>;
  return <Badge ton="vert">À jour</Badge>;
}

const TEMPS_RELATIF = new Intl.RelativeTimeFormat("fr-FR", { numeric: "auto", style: "short" });

/**
 * « il y a 3 min », « hier », « il y a 4 j » — ou la date, au-dela d'une semaine.
 *
 * Une colonne d'activite qui affiche « 7 nov. 2026, 00:11 » oblige a comparer
 * chaque ligne a l'horloge pour savoir si le site vit encore. L'ecart se lit
 * d'un coup d'oeil ; la date exacte reste dans l'infobulle de `Horodatage`.
 * `maintenant` est un parametre pour que l'horloge du composant et celle des
 * tests soient la meme.
 */
export function displayRelatif(valeur: string | null, maintenant = Date.now()): string {
  if (!valeur) return "—";
  const instant = new Date(valeur).getTime();
  if (!Number.isFinite(instant)) return "—";
  const secondes = Math.round((instant - maintenant) / 1000);
  const ecart = Math.abs(secondes);
  if (ecart < 45) return "à l’instant";
  if (ecart < 3600) return TEMPS_RELATIF.format(Math.round(secondes / 60), "minute");
  if (ecart < 86_400) return TEMPS_RELATIF.format(Math.round(secondes / 3600), "hour");
  if (ecart < 7 * 86_400) return TEMPS_RELATIF.format(Math.round(secondes / 86_400), "day");
  return formaterDateAdmin(valeur);
}

/**
 * Un instant affiche en temps relatif, date exacte au survol.
 *
 * Il se relit toutes les 30 secondes : sans cela, « a l'instant » restait
 * affiche sur une console laissee ouverte une heure.
 */
export function Horodatage({ valeur, prefixe }: { valeur: string | null; prefixe?: string }) {
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    if (!valeur) return;
    const minuteur = window.setInterval(() => setMaintenant(Date.now()), 30_000);
    return () => window.clearInterval(minuteur);
  }, [valeur]);
  if (!valeur) return <>—</>;
  const relatif = displayRelatif(valeur, maintenant);
  return (
    <time dateTime={valeur} title={formaterDateAdmin(valeur)} suppressHydrationWarning>
      {prefixe ? `${prefixe} ${relatif}` : relatif}
    </time>
  );
}

const FORMAT_COMPACT = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });

/** Un nombre lisible, ou la marque de l'illisible — jamais un zero de remplacement. */
export function nombre(valeur: number | null | undefined) {
  return valeur === null || valeur === undefined ? "—" : FORMAT_COMPACT.format(valeur);
}

/**
 * Un compte accorde : « 0 sites suivis », « 1 site injoignable », « 3 sites
 * injoignables ».
 *
 * Seul 1 va au singulier ; zero et les nombres au-dessus vont au pluriel.
 * « 0 site suivi » sur l'accueil disait un site seul alors qu'il n'y en avait
 * aucun : le pluriel a zero leve l'ambiguite. Une mesure illisible garde
 * son « — » et la forme plurielle, la plus neutre.
 */
export function compter(valeur: number | null | undefined, singulier: string, pluriel: string) {
  const forme = valeur === null || valeur === undefined || valeur === 0 || Math.abs(valeur) >= 2 ? pluriel : singulier;
  return `${nombre(valeur)} ${forme}`;
}

/** Le nom d'un role tel qu'un operateur le lit, et non sa cle technique. */
export const LIBELLES_ROLES: Record<NiveauAdministration, string> = {
  owner: "Propriétaire",
  administrator: "Administrateur",
  support: "Support",
  developer: "Développeur",
  accounting: "Comptabilité",
  read_only: "Lecture seule",
};

/**
 * Verdict de disponibilite d'un site : un seul fait, celui du dernier test.
 *
 *   En service   l'adresse repond au dernier test.
 *   Ne repond pas l'adresse ne repond plus. La, c'est une panne.
 *   Adresse inconnue  aucune adresse enregistree : on ne peut pas conclure.
 *
 * L'activite (le dernier appel authentifie recu, `last_seen_at`) n'est pas
 * un verdict : elle se lit dans sa propre colonne, nommee par ce qu'elle
 * mesure. Un site joignable sans appel recent reste « En service » ici, et
 * la colonne activite dit « Aucun appel authentifie » ou date le dernier.
 * L'ancien badge melangeait les deux faits sous un mot que le signal ne
 * mesure pas.
 *
 * Le filtre de disponibilite, lui, porte sur la DERNIERE MESURE ENREGISTREE
 * (`sites.reachable`), parce que c'est la seule colonne qu'on puisse filtrer
 * en SQL sur toute la table sans la charger. La ligne, elle, vient du test
 * de cet affichage : les deux concordent a une mesure pres, pas exactement.
 */
export function etatSiteBadge(site: Site) {
  if (site.archived_at) {
    if (site.public_access_verified) return <Badge ton="orange">Suspendu · public bloqué vérifié</Badge>;
    if (site.public_access_disabled) return <Badge ton="orange">Protection enregistrée · public à vérifier</Badge>;
    if (site.url || site.deploiement?.vercel_project_id) {
      return <Badge ton="rouge">Ancienne archive · public à vérifier</Badge>;
    }
    return <Badge ton="orange">Désactivé · aucun public relié</Badge>;
  }
  if (site.joignable === "injoignable") return <Badge ton="rouge">Ne répond pas</Badge>;
  if (site.joignable === "inconnu") return <Badge>Adresse inconnue</Badge>;
  return <Badge ton="vert">En service</Badge>;
}

/**
 * Etat d'un espace : le statut du compte espace, rien d'autre.
 *
 * Le titre nomme ce que le badge mesure — le compte espace — pour ne pas le
 * confondre avec le statut d'un site lie affiche dans la meme ligne. Toute
 * valeur hors `active` / `suspended` — une troisieme valeur venue du serveur
 * demain — rend « Statut à vérifier » plutot qu'un etat invente.
 */
export function etatEspaceBadge(statut: string) {
  const libelle = libelleStatutEspace(statut);
  const badge = libelle === "Actif"
    ? <Badge ton="vert">Actif</Badge>
    : libelle === "Suspendu"
      ? <Badge ton="orange">Suspendu</Badge>
      : <Badge>{libelle}</Badge>;
  return <span title={TITRE_STATUT_COMPTE_ESPACE}>{badge}</span>;
}

/**
 * Comment nommer une personne dont l'identite a ete resolue, ou non.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI TROIS MOTS LAISSENT MAINTENANT
 * ---------------------------------------------------------------------------
 * Le registre renvoie l'adresse quand la resolution aboutit, et une seule
 * absence — `null` — dans tous les autres cas. L'ecran ecrivait alors « Identite
 * illisible » partout, ce qui est faux deux fois sur trois : un compte dont
 * l'API d'authentification dit qu'il n'existe pas n'est pas une panne de
 * lecture, et une resolution qui n'a pas abouti (cache indisponible, reseau en
 * panne) n'est pas une adresse absente.
 *
 * Le tri des tons dit ce qu'il faut en faire :
 *
 *   rouge   le compte n'existe pas : l'appartenance pointe dans le vide, et
 *           retirer la personne est probablement la bonne reponse ;
 *   orange  on n'a pas su le dire : c'est reessayable, et l'ecran doit le dire
 *           plutot que de montrer un etat qu'il n'a pas verifie.
 *
 * `non_resolue` n'est donc jamais traitee comme une absence : c'est le seul
 * etat que la base distingue, et l'ecran le distingue aussi.
 */
export function libelleMembre(membre: Membre): { principal: string; detail?: string; ton: Ton } {
  if (membre.identite === "inconnue") {
    return {
      principal: "Compte inconnu",
      detail: "L’API d’authentification ne connaît aucun compte pour cette appartenance.",
      ton: "rouge",
    };
  }
  if (membre.identite === "non_resolue") {
    return {
      principal: "Identité non résolue",
      detail: "La lecture de l’identité n’a pas abouti : elle est reportée, pas perdue. Réessayez dans un instant.",
      ton: "orange",
    };
  }
  if (membre.email) return { principal: membre.email, ton: "neutre" };
  // Une identite declaree connue mais sans adresse est un etat que le serveur
  // ne devrait pas produire. On le dit plutot que d'afficher une ligne vide.
  return { principal: "Adresse inconnue", detail: "L’identité est résolue mais ne porte aucune adresse.", ton: "orange" };
}

/** Etats de taches en arriere-plan, en francais : les libelles sont ceux deja
 *  utilises ailleurs dans la console pour le meme concept (tickets, preuves). */
export const LIBELLES_ETAT_TACHE: Record<string, string> = {
  completed: "Terminée",
  complete: "Terminée",
  success: "Terminée",
  succeeded: "Terminée",
  done: "Terminée",
  failed: "Échouée",
  failure: "Échouée",
  error: "Échouée",
  dead: "Échouée",
  active: "En cours",
  running: "En cours",
  processing: "En cours",
  en_cours: "En cours",
  pending: "En attente",
  queued: "En attente",
  retry: "En attente",
  cancelled: "Annulée",
  canceled: "Annulée",
};

export function libelleEtatTache(etat: string | null | undefined): string {
  const cle = typeof etat === "string" ? etat.trim().toLowerCase() : "";
  return LIBELLES_ETAT_TACHE[cle] ?? (cle || "Non renseigné");
}

/** Ce qu'une ligne dit du compte, en plus de son adresse. */
export function precisionMembre(membre: Membre) {
  if (membre.identite !== "connue" || membre.confirmed === null) return null;
  return membre.confirmed ? null : "compte non activé";
}
