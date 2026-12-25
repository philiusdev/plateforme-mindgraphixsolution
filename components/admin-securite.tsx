"use client";

/* eslint-disable react-hooks/set-state-in-effect -- Les donnees et l'etat de chargement
   proviennent de la requete reseau declenchee par les filtres, pas d'un calcul d'etat. */

import { useCallback, useEffect, useState } from "react";

import { Badge, EtatVide, Pagination, Squelette, SelecteurModeAffichage, TableauDonnees, type ModeAffichage } from "@/components/ui";

import styles from "./admin-securite.module.css";
import { displayDate, nombre } from "./admin/affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./admin/console-ui";
import { MESSAGE_SESSION_EXPIREE } from "./admin/step-up";
import type { DemandeConfirmation } from "./admin/etats";
import { libelleOnglet, surtitreOnglet } from "./admin/contrat";
import { VueSessions } from "./admin/vue-sessions";

type Acces = {
  id: number;
  endpoint: string;
  status: number;
  created_at: string;
  site_name: string;
  tenant_name: string;
};

type Reponse = {
  fenetre_jours: number;
  acces: {
    lignes: Acces[];
    pagination: { page: number; taille: number; total: number; pages: number };
  } | null;
  identifiants: {
    actifs: number;
    revoques: number;
    historique: {
      created_at: string;
      rotated_at: string | null;
      revoked_at: string | null;
      site_name: string;
      tenant_name: string;
    }[];
  } | null;
  secrets: {
    variables: {
      nom: string;
      service: string;
      nature: "secret" | "configuration" | "publique";
      source: "plateforme" | "github_actions" | "inactive" | "api_mgs";
      configuree: boolean | null;
    }[];
    clesApiGeneriques: { actives: boolean; motif: string };
  } | null;
  portee: string;
};

function messageErreur(code: string | undefined, status: number): string {
  if (code === "CENTRE_SECURITE_NON_CONFIGURE") {
    return "Le centre de sécurité n’est pas configuré sur ce déploiement.";
  }
  if (code === "SCHEMA_SECURITE_INCOMPLET") {
    return "Le schéma requis par le centre de sécurité est absent ou incomplet. Vérifiez les migrations avant de réessayer.";
  }
  if (status === 401) return MESSAGE_SESSION_EXPIREE;
  if (status === 403 || code === "ACCES_REFUSE" || code === "INTERDIT") return "Votre rôle ne permet pas de consulter le centre de sécurité.";
  return "Les données de sécurité sont momentanément indisponibles.";
}

function reponseValide(valeur: unknown): valeur is Reponse {
  if (!valeur || typeof valeur !== "object") return false;
  const reponse = valeur as Partial<Reponse>;
  if (reponse.acces === undefined || reponse.identifiants === undefined || reponse.secrets === undefined) return false;
  const acces = reponse.acces;
  const identifiants = reponse.identifiants;
  const secrets = reponse.secrets;
  return typeof reponse.fenetre_jours === "number"
    && typeof reponse.portee === "string"
    && (acces === null || (
      Array.isArray(acces.lignes)
      && typeof acces.pagination?.total === "number"
      && typeof acces.pagination?.page === "number"
      && typeof acces.pagination?.pages === "number"
    ))
    && (identifiants === null || (
      typeof identifiants.actifs === "number"
      && typeof identifiants.revoques === "number"
      && Array.isArray(identifiants.historique)
    ))
    && (secrets === null || (
      Array.isArray(secrets.variables)
      && secrets.variables.every((variable) =>
        typeof variable.nom === "string"
        && typeof variable.service === "string"
        && ["secret", "configuration", "publique"].includes(variable.nature)
        && ["plateforme", "github_actions", "inactive", "api_mgs"].includes(variable.source)
        && (typeof variable.configuree === "boolean" || variable.configuree === null)
        && !("valeur" in variable)
      )
      && typeof secrets.clesApiGeneriques?.actives === "boolean"
      && typeof secrets.clesApiGeneriques.motif === "string"
    ));
}

export function AdminSecurite({
  relecture = 0,
  onChargementChange,
  confirmer,
}: {
  relecture?: number;
  onChargementChange?: (enCours: boolean) => void;
  confirmer?: (demande: DemandeConfirmation) => void;
}) {
  const [modeIdentifiants, setModeIdentifiants] = useState<ModeAffichage>("grille");
  const [modeSecrets, setModeSecrets] = useState<ModeAffichage>("grille");
  const [modeAcces, setModeAcces] = useState<ModeAffichage>("grille");
  const [jours, setJours] = useState(7);
  const [page, setPage] = useState(1);
  const [tentative, setTentative] = useState(0);
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [statutErreur, setStatutErreur] = useState<number | null>(null);
  const [charge, setCharge] = useState(true);

  const charger = useCallback(async (signal: AbortSignal) => {
    setCharge(true);
    onChargementChange?.(true);
    setErreur(null);
    setStatutErreur(null);
    // Patron « cle » de Clients : pas d'effacement a chaque relecture. Les
    // donnees (et les sessions, composant voisin) restent affichees pendant
    // le rechargement ; seule une reponse recue les remplace.
    try {
      const response = await fetch(`/api/admin/securite?jours=${jours}&page=${page}&taille=25`, {
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const payload = await response.json().catch(() => null) as ({ code?: string } & Partial<Reponse>) | null;
      if (!response.ok) {
        setStatutErreur(response.status);
        setErreur(messageErreur(payload?.code, response.status));
        return;
      }
      if (!reponseValide(payload)) {
        setErreur("La réponse du centre de sécurité est invalide.");
        return;
      }
      setDonnees(payload);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreur("Les données de sécurité sont momentanément indisponibles.");
    } finally {
      if (!signal.aborted) {
        setCharge(false);
        onChargementChange?.(false);
      }
    }
  }, [jours, onChargementChange, page]);

  useEffect(() => {
    const controller = new AbortController();
    void charger(controller.signal);
    return () => controller.abort();
  }, [charger, relecture, tentative]);

  const variablesManquantes = donnees?.secrets
    ? donnees.secrets.variables.filter(
        (variable) => variable.source === "plateforme" && variable.configuree === false,
      ).length
    : null;

  return (
    <div className={`console-page ${styles.racine}`}>
      <EnTeteConsole
        surtitre={surtitreOnglet("security")}
        titre={libelleOnglet("security")}
        compteur={donnees?.acces ? nombre(donnees.acces.pagination.total) : undefined}
        description="Ce que les sites ont appelé, et l’état de leurs clés. Aucune clé ni aucun secret n’est affiché ici."
        actions={
          <label className={styles.filtre}>
            Période observée
            <select
              value={jours}
              disabled={charge}
              onChange={(event) => {
                setPage(1);
                setJours(Number(event.target.value));
              }}>
              <option value={1}>Dernières 24 heures</option>
              <option value={7}>7 derniers jours</option>
              <option value={30}>30 derniers jours</option>
            </select>
          </label>
        }
      />
      <GrilleKpi auto>
        <KpiConsole
          icone="securite"
          ton="bleu"
          libelle={`Appels vérifiés des sites · ${jours} jours`}
          valeur={donnees?.acces ? nombre(donnees.acces.pagination.total) : "—"}
          note="toute la période"
        />
        <KpiConsole
          icone="check"
          ton="vert"
          libelle="Identifiants actifs"
          valeur={donnees?.identifiants ? nombre(donnees.identifiants.actifs) : "—"}
          note="clés de site en service"
        />
        <KpiConsole
          icone="archive"
          ton="orange"
          libelle="Identifiants révoqués"
          valeur={donnees?.identifiants ? nombre(donnees.identifiants.revoques) : "—"}
          note="conservés pour l’historique"
        />
        <KpiConsole
          icone="alerte"
          ton={variablesManquantes ? "orange" : "vert"}
          libelle="Configuration incomplète"
          valeur={variablesManquantes === null ? "—" : nombre(variablesManquantes)}
          note={
            variablesManquantes === null
              ? "liste non accessible à votre rôle"
              : variablesManquantes
                ? "réglage(s) du serveur à définir"
                : "tous les réglages du serveur sont définis"
          }
        />
      </GrilleKpi>

      <VueSessions confirmer={confirmer} relecture={relecture} />

      {charge ? <Squelette lignes={4} colonnes={3} /> : null}
      {erreur && statutErreur === 401 ? (
        <div className="notice error" role="alert">
          <p>{erreur}</p>
          <a className="button-secondary" href="/connexion">
            Se reconnecter
          </a>
          <button type="button" onClick={() => setTentative((value) => value + 1)}>
            Réessayer
          </button>
        </div>
      ) : erreur ? (
        <div className="notice warning" role="alert">
          <p>{erreur}</p>
          <button type="button" onClick={() => setTentative((value) => value + 1)}>
            Réessayer
          </button>
        </div>
      ) : null}

      <PanneauConsole
        titre="Sauvegardes"
        description="Les sauvegardes quotidiennes de la base de production et les migrations appliquées se consultent dans l’onglet « Déploiements » (carte « Base de données de production »), en lecture seule.">
        <a className="button-secondary" href="#development">
          Voir les sauvegardes dans « Déploiements »
        </a>
      </PanneauConsole>

      <PanneauConsole
        titre="Vérification en deux étapes"
        description="À la connexion, cette vérification demande un code à 6 chiffres de votre application, ou un code de secours. Au premier accès, la console affiche une clé à ajouter à votre application, puis demande un code pour la valider. La clé et les codes de secours ne sont affichés qu’une fois : gardez-les en lieu sûr, sans eux impossible d’entrer si votre téléphone est perdu.">
        <p className="muted">
          La console ne lit pas ce secret et ne le garde pas. Les anciennes données
          de connexion de la console ne sont plus utilisées.
        </p>
      </PanneauConsole>

      {donnees ? (
        <>
          <PanneauConsole
            titre="Identifiants récents"
            description="Les 25 identifiants les plus récemment créés. L’historique affiché est limité à cette fenêtre ; aucun secret n’est exposé, seules les dates et l’état des identifiants sont conservés."
            actions={donnees.identifiants ? <SelecteurModeAffichage value={modeIdentifiants} onChange={setModeIdentifiants} /> : null}>
        {donnees?.identifiants?.historique.length ? (
          <TableauDonnees
            modeAffichage={modeIdentifiants}
            carteMobile={{ titre: (ligne) => `${ligne.item.tenant_name} · ${ligne.item.site_name}`, colonnes: ["cree", "etat", "fin"] }}
            resume="Identifiants récents des sites"
            cleLigne={(ligne) => `${ligne.item.created_at}-${ligne.item.site_name}-${ligne.index}`}
            lignes={donnees.identifiants.historique.map((item, index) => ({ item, index }))}
            colonnes={[
              { cle: "espace", titre: "Espace / site", rendu: (ligne) => `${ligne.item.tenant_name} · ${ligne.item.site_name}` },
              { cle: "cree", titre: "Créé", rendu: (ligne) => displayDate(ligne.item.created_at) },
              {
                cle: "etat",
                titre: "État",
                rendu: (ligne) => (
                  <span className={styles.statut}>
                    <Badge ton={ligne.item.revoked_at ? "neutre" : "vert"}>
                      {ligne.item.revoked_at ? "Révoqué" : "Actif"}
                    </Badge>
                  </span>
                ),
              },
              {
                cle: "fin",
                titre: "Fin ou remplacement",
                rendu: (ligne) => (ligne.item.revoked_at ? displayDate(ligne.item.rotated_at ?? ligne.item.revoked_at) : "—"),
              },
            ]}
          />
        ) : donnees?.identifiants && !charge ? (
          <EtatVide titre="Aucun identifiant de site enregistré." />
        ) : donnees && !donnees.identifiants ? (
          <p className="muted">Cette section n’est pas autorisée pour votre rôle.</p>
        ) : null}
          </PanneauConsole>

          {donnees.secrets && (
            <PanneauConsole
              titre="Secrets du serveur"
              description="État des réglages secrets de ce serveur uniquement. Aucune valeur n’est affichée ici. Pour changer une valeur, voyez le fournisseur indiqué, puis redéployez."
              actions={<SelecteurModeAffichage value={modeSecrets} onChange={setModeSecrets} />}>
          <div className="notice">
            Les clés des sites ne sont pas gardées telles quelles : on garde seulement de quoi vérifier qu’elles sont bonnes, sans pouvoir les retrouver. Seul le propriétaire peut les remplacer, après une connexion récente avec un code reçu par e-mail. Les nouvelles clés ne sont montrées qu’une fois.
          </div>
          <TableauDonnees
            modeAffichage={modeSecrets}
            carteMobile={{ titre: (variable) => variable.nom, colonnes: ["service", "type", "etat"] }}
            resume="État des réglages secrets de ce serveur"
            cleLigne={(variable) => variable.nom}
            lignes={donnees.secrets.variables}
            colonnes={[
              { cle: "service", titre: "Service", rendu: (variable) => variable.service },
              { cle: "variable", titre: "Variable", rendu: (variable) => <code>{variable.nom}</code> },
              {
                cle: "type",
                titre: "Type",
                rendu: (variable) =>
                  variable.nature === "secret"
                    ? "Secret privé"
                    : variable.nature === "publique"
                      ? "Configuration publique"
                      : "Configuration",
              },
              {
                cle: "etat",
                titre: "État sur ce serveur",
                rendu: (variable) =>
                  variable.source === "plateforme"
                    ? variable.configuree ? "Présente sur ce serveur" : "À définir sur ce serveur"
                    : variable.source === "api_mgs"
                      ? "Côté MGS · non vérifiée ici"
                      : variable.source === "github_actions"
                        ? "Gérée dans GitHub Actions · non vérifiée ici"
                        : "Inactive · non utilisée ici",
              },
            ]}
          />
          <div className="notice warning">
            <strong>Autres clés techniques :</strong> {donnees.secrets.clesApiGeneriques.actives
              ? "gestion active."
              : `${donnees.secrets.clesApiGeneriques.motif} Les clés techniques des sites sont suivies séparément ci-dessus.`}
          </div>
          <p className="muted">
            Cette liste concerne uniquement ce serveur. Les réglages des autres projets Vercel ne sont pas vérifiés ici.
          </p>
            </PanneauConsole>
          )}

          <PanneauConsole
            titre="Appels des sites (clé vérifiée)"
            description={`${donnees.portee ?? "Seuls les appels des sites dont la clé a été vérifiée sont affichés."} Aucune clé, aucun secret et aucun contenu envoyé par le client n’est affiché ici.`}
            actions={donnees.acces ? <SelecteurModeAffichage value={modeAcces} onChange={setModeAcces} /> : null}>

        {donnees?.acces?.lignes.length ? (
          <>
            <TableauDonnees
              modeAffichage={modeAcces}
              carteMobile={{ titre: (ligne) => `${ligne.tenant_name} · ${ligne.site_name}`, colonnes: ["date", "adresse", "journal"] }}
              resume="Appels des sites dont la clé a été vérifiée, sur la période observée"
              cleLigne={(ligne) => String(ligne.id)}
              lignes={donnees.acces.lignes}
              colonnes={[
                { cle: "date", titre: "Date", rendu: (ligne) => displayDate(ligne.created_at) },
                { cle: "espace", titre: "Espace / site", rendu: (ligne) => `${ligne.tenant_name} · ${ligne.site_name}` },
                { cle: "adresse", titre: "Adresse appelée", rendu: (ligne) => <span className={styles.endpoint}>{ligne.endpoint}</span> },
                {
                  cle: "journal",
                  titre: "Journal",
                  rendu: (ligne) => (
                    <span className={styles.statut}>
                      <Badge ton={ligne.status === 202 ? "vert" : ligne.status >= 400 ? "rouge" : "neutre"}>
                        {ligne.status === 202 ? "Clé vérifiée · accepté" : `Code ${ligne.status}`}
                      </Badge>
                    </span>
                  ),
                },
              ]}
            />
            <div className="panel-subsection">
              <Pagination
                page={donnees.acces.pagination.page}
                pages={donnees.acces.pagination.pages}
                total={donnees.acces.pagination.total}
                taille={donnees.acces.pagination.taille}
                libelle="événements"
                onPage={setPage}
              />
            </div>
          </>
        ) : donnees?.acces && !charge ? (
          <EtatVide titre="Aucun accès de site enregistré sur cette période." />
        ) : donnees && !donnees.acces ? (
          <p className="muted">Cette section n’est pas autorisée pour votre rôle.</p>
        ) : null}
          </PanneauConsole>
        </>
      ) : null}
    </div>
  );
}
