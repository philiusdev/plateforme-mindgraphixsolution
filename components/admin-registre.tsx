"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import {
  Badge,
  Confirmation,
  EtatVide,
  FileMessages,
  Squelette,
  Statistique,
  TableauDonnees,
  type ColonneTableau,
  type MessageBandeau,
  type Ton,
} from "@/components/ui";

import styles from "./admin-registre.module.css";

/**
 * Registre des administrateurs de la plateforme.
 *
 * ---------------------------------------------------------------------------
 * L'ECRAN QUI REND VISIBLE UNE REGLE DE SECURITE
 * ---------------------------------------------------------------------------
 * Le registre autorise trois niveaux — `superadmin`, `admin`, `lecture` — et
 * l'interdit qui compte n'est pas dans la table : on ne peut pas retirer le
 * dernier compte de super-administration, sinon plus personne ne pourrait
 * administrer la plateforme. Cette regle vit dans
 * `app/api/admin/registre/route.ts`, qui refuse et compense si une course la
 * contourne.
 *
 * Un refus qui n'apparait qu'apres le clic est un refus qu'un operateur
 * d'astreinte peut ne pas voir venir. C'est pourquoi le compte de
 * super-administrateurs est demande AVEC la liste, et pourquoi le bouton de
 * retrait du dernier super-administrateur est desactive, avec la raison ecrite
 * a cote. L'ecran montre la regle ; la route l'applique. Aucune des deux ne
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
 * Le formulaire ne propose que les trois niveaux reels, nommes en toutes
 * lettres, avec une phrase qui dit ce que chacun permet. Un niveau invente
 * serait refuse par `check_platform_admin_role()` — donc presente ici comme
 * possible, puis corrige a l'execution, ce qui est la pire facon de perdre la
 * confiance de quelqu'un dans un ecran d'administration. La liste des niveaux
 * est donc unique : celle du module, celle du formulaire et celle du tableau
 * des comptes Sortent de la meme constante.
 *
 * Contrat appele, celui de `app/api/admin/registre` :
 *
 *   GET    /api/admin/registre
 *            -> 503 { error }                      registre illisible
 *            -> 200 { administrateurs: [{ email, role, created_at }], superadmins: number, moi: string }
 *   POST   /api/admin/registre { email, role }
 *            -> 400 { error }                     entree invalide
 *            -> 409 { error }                     adresse deja inscrite
 *            -> 503 { error }                     ecriture impossible
 *            -> 201 { administrateur: { email, role, created_at } }
 *   DELETE /api/admin/registre { email }
 *            -> 400 { error }   404 { error }     adresse inconnue
 *            -> 409 { error }                     dernier super-administrateur, ou course compensee
 *            -> 503 { error }                     ecriture impossible
 *            -> 200 { ok: true, retire: string }
 */

const URL_REGISTRE = "/api/admin/registre";

/** Les trois niveaux de la plateforme, nommes comme la base les nomme. */
const NIVEAUX: Array<{ valeur: string; libelle: string; description: string; ton: Ton }> = [
  {
    valeur: "superadmin",
    libelle: "Super-administration",
    description: "Administre la plateforme, y compris ce registre et les roles des autres comptes.",
    ton: "rouge",
  },
  {
    valeur: "admin",
    libelle: "Exploitation",
    description: "Agit sur les espaces, les factures, les tickets et les demandes. Ne touche pas aux roles.",
    ton: "bleu",
  },
  {
    valeur: "lecture",
    libelle: "Lecture seule",
    description: "Consulte la console et ne modifie rien. Sert aux audites et aux releves.",
    ton: "neutre",
  },
];

type Administrateur = {
  email: string;
  role: string;
  created_at: string;
};

type Registre = {
  administrateurs: Administrateur[];
  superadmins: number;
  moi: string;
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
  return erreur instanceof Error && erreur.message ? erreur.message : "L’opération n’a pas abouti.";
}

/** Lecture de la reponse de `GET` : `null` si la forme n'est pas exploitable. */
function lireRegistre(corps: unknown): Registre | null {
  if (!corps || typeof corps !== "object") return null;
  const enveloppe = corps as Record<string, unknown>;
  if (!Array.isArray(enveloppe.administrateurs)) return null;

  const administrateurs: Administrateur[] = [];
  for (const brut of enveloppe.administrateurs) {
    if (!brut || typeof brut !== "object") continue;
    const ligne = brut as Record<string, unknown>;
    if (typeof ligne.email !== "string" || typeof ligne.role !== "string") continue;
    administrateurs.push({
      email: ligne.email,
      role: ligne.role,
      created_at: typeof ligne.created_at === "string" ? ligne.created_at : "",
    });
  }

  return {
    administrateurs,
    superadmins: typeof enveloppe.superadmins === "number" ? enveloppe.superadmins : 0,
    moi: typeof enveloppe.moi === "string" ? enveloppe.moi : "",
  };
}

export function AdminRegistre() {
  const [registre, setRegistre] = useState<Registre | null>(null);
  const [chargement, setChargement] = useState(true);
  const [messages, setMessages] = useState<MessageBandeau[]>([]);
  /**
   * Un refus qui ne disparait pas tout seul.
   *
   * Les messages ordinaires passent par `FileMessages`, qui s'effacent. Pas
   * ceux-ci : « plus aucun compte de super-administration » ou « reinscrivez
   * cette adresse » demandent une action, et un avertissement qui disparait
   * tout seul est un avertissement qui n'a pas ete lu.
   */
  const [alerte, setAlerte] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState("lecture");
  const [ajoutEnCours, setAjoutEnCours] = useState(false);

  const [aRetirer, setARetirer] = useState<Administrateur | null>(null);
  const [retraitEnCours, setRetraitEnCours] = useState(false);

  const idFormulaire = useId();

  const sequence = useMemo(() => ({ valeur: 0 }), []);

  /**
   * Recharge le registre. Utilise apres CHAQUE ecriture, jamais pour mettre a
   * jour une ligne sur place : `superadmins` est recompte a chaque lecture et
   * c'est lui qui decide du verrouillage, donc une ligne ajoutee localement
   * pourrait dire vrai alors que la base dit autre chose.
   */
  const recharger = useCallback(async () => {
    const mien = ++sequence.valeur;
    setChargement(true);
    try {
      const reponse = await fetch(URL_REGISTRE, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message =
          corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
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
  }, [recharger]);

  const ajouter = useCallback(
    async (evenement: FormEvent) => {
      evenement.preventDefault();
      if (ajoutEnCours) return;
      setAjoutEnCours(true);
      setAlerte(null);
      try {
        const reponse = await fetch(URL_REGISTRE, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), role }),
        });
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          const message =
            corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
              ? ((corps as Record<string, unknown>).error as string)
              : "Administrateur non enregistré.";
          // 409 et 409-secours sont demandes par une action de l'agent : ils
          // restent jusqu'a la prochaine tentative.
          if (reponse.status === 409) setAlerte(message);
          else setMessages((courants) => [{ id: Date.now(), ton: "orange", texte: message }, ...courants]);
          return;
        }
        setMessages((courants) => [{ id: Date.now(), ton: "vert", texte: `${email.trim()} est inscrit au registre.` }, ...courants]);
        setEmail("");
        // On relit le registre plutot que d'ajouter la ligne au tableau local :
        // `superadmins` vient de changer si le role ajoute est
        // `superadmin`, et c'est ce compte qui decide du verrouillage.
        await recharger();
      } catch (erreur) {
        setMessages((courants) => [{ id: Date.now(), ton: "orange", texte: raisonDe(erreur) }, ...courants]);
      } finally {
        setAjoutEnCours(false);
      }
    },
    [ajoutEnCours, email, role, recharger],
  );

  const retirer = useCallback(async () => {
    if (!aRetirer || retraitEnCours) return;
    setRetraitEnCours(true);
    setAlerte(null);
    try {
      const reponse = await fetch(URL_REGISTRE, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: aRetirer.email }),
      });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) {
        const message =
          corps && typeof corps === "object" && typeof (corps as Record<string, unknown>).error === "string"
            ? ((corps as Record<string, unknown>).error as string)
            : "Administrateur non retiré.";
        setAlerte(message);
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
  }, [aRetirer, recharger, retraitEnCours]);

  const effacerMessage = useCallback((id: number) => {
    setMessages((courants) => courants.filter((message) => message.id !== id));
  }, []);

  const administrateurs = registre?.administrateurs ?? [];
  const superadmins = registre?.superadmins ?? 0;

  /**
   * Le bouton de retrait du dernier super-administrateur est desactive, et le
   * reste de l'ecran ne fait QUE cette discrimination : un seul compte, un
   * seul cas refuse. Tout le reste — la verification en base, la compensation
   * apres une course — appartient a la route.
   */
  function retraitBloque(administrateur: Administrateur): boolean {
    return administrateur.role === "superadmin" && superadmins <= 1;
  }

  function raisonDuBlocage(administrateur: Administrateur): string {
    if (!retraitBloque(administrateur)) return "";
    const soi = administrateur.email === registre?.moi;
    return soi
      ? "Vous êtes le dernier compte de super-administration : ajoutez un autre super-administrateur avant de pouvoir retirer votre accès."
      : "Dernier compte de super-administration : son retrait est refusé tant qu’un autre super-administrateur n’est pas inscrit.";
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
      cle: "action",
      titre: "",
      aligne: "droite",
      rendu: (administrateur) => {
        const bloque = retraitBloque(administrateur);
        return (
          <span className={styles.action}>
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
              disabled={bloque || retraitEnCours}
              aria-describedby={bloque ? `${idFormulaire}-blocage-${administrateur.email}` : undefined}
              onClick={() => setARetirer(administrateur)}>
              Retirer
            </button>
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
          <strong>Action requise.</strong> {alerte}
          <button type="button" className={styles.fermerAlerte} onClick={() => setAlerte(null)}>
            J’ai compris
          </button>
        </p>
      ) : null}

      {superadmins <= 1 ? (
        <p className={styles.vigilance} role="status">
          Un seul compte de super-administration est inscrit. Son retrait est refusé : tant qu’un second
          super-administrateur n’est pas inscrit, personne ne peut plus administrer la plateforme — et personne ne
          pourra inscrire ce second compte non plus.
        </p>
      ) : null}

      <div className={styles.stats}>
        <Statistique libelle="Comptes au registre" valeur={nombreFr(administrateurs.length)} precision="tous niveaux" />
        <Statistique
          libelle="Super-administrateurs"
          valeur={nombreFr(superadmins)}
          precision={superadmins <= 1 ? "dernier compte : retrait bloqué" : "peuvent se retirer mutuellement"}
          ton={superadmins <= 1 ? "rouge" : "neutre"}
        />
      </div>

      <form className={styles.ajout} onSubmit={ajouter}>
        <h2 className={styles.titreSection}>Inscrire un compte</h2>
        <div className={styles.champsAjout}>
          <div className={styles.champ}>
            <label htmlFor={`${idFormulaire}-email`}>Adresse e-mail</label>
            <input
              id={`${idFormulaire}-email`}
              type="email"
              required
              autoComplete="off"
              value={email}
              placeholder="prenom.nom@exemple.com"
              onChange={(evenement) => setEmail(evenement.target.value)}
            />
          </div>
          <div className={styles.champ}>
            <label htmlFor={`${idFormulaire}-role`}>Niveau d’accès</label>
            <select id={`${idFormulaire}-role`} value={role} onChange={(evenement) => setRole(evenement.target.value)}>
              {NIVEAUX.map((niveau) => (
                <option key={niveau.valeur} value={niveau.valeur}>
                  {niveau.libelle}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="ui-bouton" disabled={ajoutEnCours} aria-busy={ajoutEnCours || undefined}>
            {ajoutEnCours ? "Inscription…" : "Inscrire"}
          </button>
        </div>
        <p className={styles.precision}>
          <span className={styles.precisionRole}>{niveauChoisi.libelle}</span> — {niveauChoisi.description} L’inscription
          donne un accès immédiat : elle n’attend ni validation ni double inscription.
        </p>
      </form>

      {chargement && !registre ? (
        <Squelette lignes={4} colonnes={3} />
      ) : (
        <TableauDonnees
          colonnes={colonnes}
          lignes={administrateurs}
          cleLigne={(administrateur) => administrateur.email}
          resume="comptes inscrits au registre des administrateurs">
          <EtatVide
            titre="Registre vide"
            description="Aucun compte inscrit. Tant que le registre est vide, personne ne peut administrer la plateforme."
          />
        </TableauDonnees>
      )}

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
    </section>
  );
}