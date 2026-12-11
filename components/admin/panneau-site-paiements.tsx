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
 * d'une boutique cliente depuis le centre de controle — le tenant possede
 * ses propres moyens (schema magasin), la console en ouvre l'edition.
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
    } catch (cause) {
      setMessageErreur(cause instanceof Error ? cause.message : "Les moyens de paiement n’ont pas pu être enregistrés.");
      toast("Enregistrement refusé. Vérifiez les champs requis.", "orange");
    } finally {
      setEnregistrement(false);
    }
  }

  async function sauvegarderJsonb() {
    if (!config?.config) return;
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

  if (!config.config || config.config.editeur === null) {
    return (
      <EtatVide titre="Cette boutique n’a pas encore de configuration de paiement dans le centre de contrôle.">
        <p>Contacter l’administrateur MGS pour rattacher un descripteur à ce tenant (table `site_paiements_config`).</p>
      </EtatVide>
    );
  }

  if (config.config.editeur === "table") {
    return (
      <section className={styles.panneau} aria-labelledby="site-paiements-titre">
        <header className={styles.entete}>
          <h3 id="site-paiements-titre">Moyens de paiement du magasin</h3>
          <p className="muted">
            Édition des lignes enregistrées dans <code>{config.config.schema}.{"payment_methods"}</code> pour ce tenant.
          </p>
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
              Enregistrer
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
        <h3 id="site-paiements-titre-jsonb">Moyens de paiement activés</h3>
        <p className="muted">Basculez les moyens acceptés par le magasin (faso_mode.site_settings) et renseignez le numéro marchand associé à chacun.</p>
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
            Enregistrer
          </Bouton>
        </div>
      ) : (
        <p className="muted">Lecture seule : l’enregistrement des moyens de paiement est réservé aux rôles autorisés sur les sites.</p>
      )}
    </section>
  );
}
