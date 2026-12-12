"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Bouton, Squelette, EtatVide } from "@/components/ui";
import { estAnnulationStepUp, fetchAvecReauthentification } from "@/components/admin/reauthentification";
import { useToast } from "@/components/ui";
import styles from "./panneau-site-paiements.module.css";

type MethodeNorm = {
  id: string | null;
  nom: string;
  numero: string | null;
  instructions: string | null;
  active: boolean;
  ordre: number;
};

type Config = {
  tenant: { id: string; slug: string; name: string };
  config:
    | { editeur: "table"; schema: string; methodes: MethodeNorm[] }
    | { editeur: "jsonb_settings"; schema: string; methodes: MethodeNorm[]; secrets: { moov: string | null; wave: string | null; orange: string | null } }
    | { editeur: null; schema: null; methodes: never[]; support_detail: string };
};

const PROVIDER_LABELS: Record<string, string> = {
  ORANGE_MONEY: "Orange Money",
  MOOV: "Moov Money",
  WAVE: "Wave",
};

/**
 * Permet aux operateurs MGS de configurer les moyens de paiement manuels
 * d'un site depuis le centre de controle. La configuration est enregistree
 * par la plateforme, dans sa configuration centrale par site — pas dans le
 * schema d'un tenant ; aucun effet sur un checkout n'est promis ici.
 */
export function PanneauSitePaiements({ siteId, peutGerer = false }: { siteId: string; peutGerer?: boolean }) {
  const { toast } = useToast();
  const [config, setConfig] = useState<Config | null>(null);
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState(false);
  const [methodes, setMethodes] = useState<MethodeNorm[]>([]);
  const [methodesJsonb, setMethodesJsonb] = useState<Record<string, boolean>>({ ORANGE_MONEY: true, MOOV: true, WAVE: true });
  const [portefeuilles, setPortefeuilles] = useState({ MOOV: "", ORANGE_MONEY: "", WAVE: "" });
  const [messageErreur, setMessageErreur] = useState<string | null>(null);
  /** Format choisi pour creer la configuration quand aucune n'existe encore (`editeur === null`). */
  const [editeurCreation, setEditeurCreation] = useState<"table" | "jsonb_settings">("table");

  const lecture = useCallback(async () => {
    // Itération : on ne démarre que si le composant a besoin de charger.
    setMessageErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/sites/${siteId}/paiements`, {
        cache: "no-store",
      });
      // Échap : aucun code saisi. L'état vide « Réessayer » apparaît, sans message.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null) as Config | { error?: string } | null;
      if (!reponse.ok || !corps || typeof corps !== "object" || !("config" in corps)) {
        throw new Error(corps && "error" in corps && typeof corps.error === "string" ? corps.error : "Les moyens de paiement sont indisponibles.");
      }
      const c = corps as Config;
      setConfig(c);

      if (c.config.editeur === "table") {
        setMethodes(c.config.methodes.map((m, i) => ({ ...m, ordre: m.ordre ?? i })));
      } else if (c.config.editeur === null) {
        // Aucune configuration : le formulaire de creation part d'une ligne vide.
        setMethodes([{ id: null, nom: "", numero: "", instructions: "", active: true, ordre: 0 }]);
      } else if (c.config.editeur === "jsonb_settings") {
        const actifs: Record<string, boolean> = { ORANGE_MONEY: false, MOOV: false, WAVE: false };
        for (const m of c.config.methodes) {
          if (m.active) actifs[m.nom] = true;
        }
        setMethodesJsonb(actifs);
        setPortefeuilles({
          MOOV: c.config.secrets.moov ?? "",
          ORANGE_MONEY: c.config.secrets.orange ?? "",
          WAVE: c.config.secrets.wave ?? "",
        });
      }
    } catch (cause) {
      setMessageErreur(cause instanceof Error ? cause.message : "Les moyens de paiement sont indisponibles.");
    } finally {
      setChargement(false);
    }
  }, [siteId]);

  useEffect(() => {
    const initialisation = window.setTimeout(() => { void lecture(); }, 0);
    return () => window.clearTimeout(initialisation);
  }, [lecture]);

  async function sauvegarderTable() {
    if (!config?.config) return;
    const enCreation = config.config.editeur === null;
    setEnregistrement(true);
    setMessageErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/sites/${siteId}/paiements`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          editeur: "table",
          methodes: methodes.map((m, index) => ({ ...m, ordre: index })),
        }),
      });
      // Échap : aucun code saisi, rien n'est enregistré et rien n'est dit.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null) as { error?: string; config?: { methodes?: MethodeNorm[] } } | null;
      if (!reponse.ok) {
        throw new Error(corps?.error ?? "Les moyens de paiement n’ont pas pu être enregistrés.");
      }
      toast("Moyens de paiement enregistrés.", "vert");
      if (corps?.config?.methodes) {
        setMethodes(corps.config.methodes.map((m, i) => ({ ...m, ordre: m.ordre ?? i })));
      }
      // Creation : relire pour basculer du formulaire de creation vers l'editeur reellement enregistre.
      if (enCreation) void lecture();
    } catch (cause) {
      setMessageErreur(cause instanceof Error ? cause.message : "Les moyens de paiement n’ont pas pu être enregistrés.");
      toast("Enregistrement refusé. Vérifiez les champs requis.", "orange");
    } finally {
      setEnregistrement(false);
    }
  }

  async function sauvegarderJsonb() {
    if (!config?.config) return;
    const enCreation = config.config.editeur === null;
    setEnregistrement(true);
    setMessageErreur(null);
    try {
      const reponse = await fetchAvecReauthentification(`/api/admin/sites/${siteId}/paiements`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          editeur: "jsonb_settings",
          methodes: methodesJsonb,
          wallets: portefeuilles,
        }),
      });
      // Échap : aucun code saisi, rien n'est enregistré et rien n'est dit.
      if (estAnnulationStepUp(reponse)) return;
      const corps = await reponse.json().catch(() => null) as { error?: string; config?: { methodes?: MethodeNorm[]; secrets?: { moov?: string | null; wave?: string | null; orange?: string | null } } } | null;
      if (!reponse.ok) {
        throw new Error(corps?.error ?? "Les moyens de paiement n’ont pas pu être enregistrés.");
      }
      toast("Moyens de paiement enregistrés.", "vert");
      if (corps?.config?.secrets) {
        setPortefeuilles({
          MOOV: corps.config.secrets.moov ?? "",
          ORANGE_MONEY: corps.config.secrets.orange ?? "",
          WAVE: corps.config.secrets.wave ?? "",
        });
      }
      // Creation : relire pour basculer du formulaire de creation vers l'editeur reellement enregistre.
      if (enCreation) void lecture();
    } catch (cause) {
      setMessageErreur(cause instanceof Error ? cause.message : "Les moyens de paiement n’ont pas pu être enregistrés.");
      toast("Enregistrement refusé. Vérifiez les champs requis.", "orange");
    } finally {
      setEnregistrement(false);
    }
  }

  const methodesValides = useMemo(() => {
    return methodes.length > 0
      && methodes.every((m) => m.nom.trim().length > 0)
      && methodes.every((m) => m.numero !== null && m.numero.trim().length > 0)
      && methodes.every((m) => m.instructions !== null && m.instructions.trim().length >= 8);
  }, [methodes]);

  if (chargement) {
    return (
      <div className={styles.zone}>
        <p className="muted">Lecture des moyens de paiement du magasin…</p>
        <Squelette lignes={3} />
      </div>
    );
  }

  if (!config) {
    return (
      <EtatVide titre="Les moyens de paiement n’ont pas pu être chargés.">
        <button type="button" className="text-button" onClick={() => { setChargement(true); void lecture(); }}>Réessayer</button>
      </EtatVide>
    );
  }

  const enCreation = config.config.editeur === null;
  if (enCreation && !peutGerer) {
    return (
      <EtatVide titre="Aucune configuration de paiement n’existe encore pour ce site.">
        <p>Lecture seule : la création d’une configuration de paiement est réservée aux rôles autorisés sur les sites.</p>
      </EtatVide>
    );
  }

  // Sans configuration existante, le formulaire de creation est atteignable :
  // l'ecriture de la plateforme cree la configuration centrale du site.
  const editeurAffiche = config.config.editeur ?? editeurCreation;
  const selecteurCreation = enCreation ? (
    <div role="group" aria-label="Format de la configuration à créer" className={styles.entete}>
      <label className={styles.bascule}>
        <input
          type="radio"
          name="editeur-creation"
          checked={editeurCreation === "table"}
          disabled={!peutGerer}
          onChange={() => setEditeurCreation("table")}
        />
        <span>Moyens personnalisés (lignes)</span>
      </label>
      <label className={styles.bascule}>
        <input
          type="radio"
          name="editeur-creation"
          checked={editeurCreation === "jsonb_settings"}
          disabled={!peutGerer}
          onChange={() => setEditeurCreation("jsonb_settings")}
        />
        <span>Moyens prédéfinis (Orange Money, Moov, Wave)</span>
      </label>
    </div>
  ) : null;

  if (editeurAffiche === "table") {
    return (
      <section className={styles.panneau} aria-labelledby="site-paiements-titre">
        <header className={styles.entete}>
          <h3 id="site-paiements-titre">{enCreation ? "Créer les moyens de paiement du site" : "Moyens de paiement du site"}</h3>
          <p className="muted">
            {enCreation
              ? "Aucune configuration n’existe encore pour ce site. Configuration de paiement enregistrée par la plateforme pour ce site, à l’enregistrement ci-dessous."
              : "Configuration de paiement enregistrée par la plateforme pour ce site."}
          </p>
          {selecteurCreation}
        </header>

        {messageErreur ? <p className="notice warning" role="alert">{messageErreur}</p> : null}

        <ol className={styles.liste}>
          {methodes.map((m, index) => (
            <li key={m.id ?? `new-${index}`} className={styles.ligne}>
              <div className={styles.ligneHaut}>
                <input
                  className={styles.champNom}
                  type="text"
                  disabled={!peutGerer}
                  value={m.nom}
                  aria-label={`Nom du moyen ${index + 1}`}
                  placeholder="Orange Money"
                  onChange={(evenement) => setMethodes((prev) => prev.map((p, i) => i === index ? { ...p, nom: evenement.target.value } : p))}
                />
                <label className={styles.bascule}>
                  <input
                    type="checkbox"
                    checked={m.active}
                    disabled={!peutGerer}
                    onChange={(evenement) => setMethodes((prev) => prev.map((p, i) => i === index ? { ...p, active: evenement.target.checked } : p))}
                  />
                  <span>Actif</span>
                </label>
                {peutGerer && <button type="button" className={styles.boutonSupprimer} aria-label="Supprimer cette ligne" onClick={() => setMethodes((prev) => prev.filter((_, i) => i !== index))}>×</button>}
              </div>
              <div className={styles.ligneBasse}>
                <input
                  className={styles.champ}
                  type="text"
                  disabled={!peutGerer}
                  value={m.numero ?? ""}
                  aria-label="Numéro marchand"
                  placeholder="54020293"
                  onChange={(evenement) => setMethodes((prev) => prev.map((p, i) => i === index ? { ...p, numero: evenement.target.value } : p))}
                />
                <input
                  className={styles.champ}
                  type="text"
                  disabled={!peutGerer}
                  value={m.instructions ?? ""}
                  aria-label="Instructions du client"
                  placeholder="USSD, nom affiché"
                  onChange={(evenement) => setMethodes((prev) => prev.map((p, i) => i === index ? { ...p, instructions: evenement.target.value } : p))}
                />
              </div>
            </li>
          ))}
        </ol>

        {peutGerer ? (
          <div className={styles.pied}>
            <button
              type="button"
              className="text-button"
              disabled={methodes.length >= 10}
              onClick={() => setMethodes((prev) => [...prev, { id: null, nom: "", numero: "", instructions: "", active: true, ordre: prev.length }])}>
              + Ajouter un moyen
            </button>
            <Bouton variante="primary" disabled={!methodesValides} chargement={enregistrement} onClick={() => void sauvegarderTable()}>
              {enCreation ? "Créer la configuration" : "Enregistrer"}
            </Bouton>
          </div>
        ) : (
          <p className="muted">Lecture seule : l’enregistrement des moyens de paiement est réservé aux rôles autorisés sur les sites.</p>
        )}
      </section>
    );
  }

  // jsonb_settings : bascules de providers + numéro par wallet
  return (
    <section className={styles.panneau} aria-labelledby="site-paiements-titre-jsonb">
      <header className={styles.entete}>
        <h3 id="site-paiements-titre-jsonb">{enCreation ? "Créer les moyens de paiement du site" : "Moyens de paiement activés"}</h3>
        <p className="muted">
          {enCreation
            ? "Aucune configuration n’existe encore pour ce site. Configuration de paiement enregistrée par la plateforme pour ce site, à l’enregistrement ci-dessous. "
            : "Configuration de paiement enregistrée par la plateforme pour ce site. "}
          Basculez les moyens enregistrés et renseignez le numéro marchand associé à chacun.
        </p>
        {selecteurCreation}
      </header>

      {messageErreur ? <p className="notice warning" role="alert">{messageErreur}</p> : null}

      <ul className={styles.liste}>
        {(["ORANGE_MONEY", "MOOV", "WAVE"] as const).map((provider) => (
          <li key={provider} className={styles.ligneBascule}>
            <div className={styles.ligneHaut}>
              <strong>{PROVIDER_LABELS[provider]}</strong>
              <label className={styles.bascule}>
                <input
                  type="checkbox"
                  checked={methodesJsonb[provider] ?? false}
                  disabled={!peutGerer}
                  onChange={(evenement) => setMethodesJsonb((prev) => ({ ...prev, [provider]: evenement.target.checked }))}
                />
                <span>Activé</span>
              </label>
            </div>
            <div className={styles.ligneBasse}>
              <input
                className={styles.champ}
                type="text"
                value={portefeuilles[provider]}
                disabled={!peutGerer || !methodesJsonb[provider]}
                aria-label={`Numéro pour ${PROVIDER_LABELS[provider]}`}
                placeholder="54020293"
                onChange={(evenement) => setPortefeuilles((prev) => ({ ...prev, [provider]: evenement.target.value }))}
              />
            </div>
          </li>
        ))}
      </ul>

      {peutGerer ? (
        <div className={styles.pied}>
          <Bouton variante="primary" chargement={enregistrement} onClick={() => void sauvegarderJsonb()}>
            {enCreation ? "Créer la configuration" : "Enregistrer"}
          </Bouton>
        </div>
      ) : (
        <p className="muted">Lecture seule : l’enregistrement des moyens de paiement est réservé aux rôles autorisés sur les sites.</p>
      )}
    </section>
  );
}
