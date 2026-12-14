"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Bouton, ChargementConsole, Drawer } from "@/components/ui";

import { estAnnulationStepUp, fetchAvecReauthentification } from "./admin/reauthentification";
import styles from "./admin-agency-requests.module.css";

type Message = {
  id: string;
  auteur: "client" | "agent" | "system";
  contenu: string;
  lu: boolean;
  created_at: string;
};

function lireMessages(valeur: unknown): Message[] | null {
  if (!valeur || typeof valeur !== "object") return null;
  const lignes = (valeur as { messages?: unknown }).messages;
  if (!Array.isArray(lignes)) return null;
  const messages: Message[] = [];
  for (const ligne of lignes) {
    if (
      !ligne ||
      typeof ligne !== "object" ||
      typeof ligne.id !== "string" ||
      (ligne.auteur !== "client" && ligne.auteur !== "agent" && ligne.auteur !== "system") ||
      typeof ligne.contenu !== "string" ||
      typeof ligne.lu !== "boolean" ||
      typeof ligne.created_at !== "string" ||
      !Number.isFinite(Date.parse(ligne.created_at))
    ) return null;
    messages.push(ligne as Message);
  }
  return messages;
}

function heure(valeur: string): string {
  const instant = Date.parse(valeur);
  if (!Number.isFinite(instant)) return "Date inconnue";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(instant);
}

function messageErreur(response: Response, body: unknown): string {
  if (body && typeof body === "object") {
    const error = (body as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return `Le serveur n’a pas pu traiter la demande (code ${response.status}).`;
}

export function MessagesDemandeAdmin({
  demandeId,
  reference,
  peutGerer = true,
  ouvertAuMontage = false,
  onMessagesActualises,
}: {
  demandeId: string;
  reference: string;
  /** Faux = lecture seule : l'envoi exige `agency.manage` (POST de la route messages), la lecture reste possible. */
  peutGerer?: boolean;
  /** Vrai = la demande arrive epinglee (alerte ou recherche) : le fil s'ouvre et se charge tout seul, pret a repondre. */
  ouvertAuMontage?: boolean;
  /**
   * Lecture reussie (le GET marque les messages du client comme lus) ou
   * envoi confirme : le parent relit sa file et ses metriques, sinon le
   * compteur « client en attente » resterait tel quel apres le geste.
   */
  onMessagesActualises?: () => void;
}) {
  // Derniere valeur recue, par ref : `charger` reste stable (`demandeId`
  // seul), donc une identite neuve a chaque rendu du parent ne relance pas
  // l'effet d'ouverture epinglee en boucle. Meme patron que `ui/recherche`.
  const refOnMessagesActualises = useRef(onMessagesActualises);
  useEffect(() => {
    refOnMessagesActualises.current = onMessagesActualises;
  });
  const titreLectureSeule = peutGerer ? undefined : "Lecture seule : le droit de gestion de l’agence est requis.";
  const idChamp = useId();
  const [ouvert, setOuvert] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [chargement, setChargement] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [contenu, setContenu] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const response = await fetch(`/api/admin/agency/demandes/${encodeURIComponent(demandeId)}/messages`, {
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(response, body));
      const resultat = lireMessages(body);
      if (!resultat) throw new Error("La réponse des messages est illisible.");
      setMessages(resultat);
      refOnMessagesActualises.current?.();
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les messages ne peuvent pas être chargés.");
    } finally {
      setChargement(false);
    }
  }, [demandeId]);

  // Ouverture directe depuis une alerte : des que la demande epinglee arrive,
  // le tiroir s'ouvre (ajustement au rendu) et l'effet charge le fil. Refermer
  // reste possible : la prop ne se redeclenche pas tant qu'elle ne redevient pas vraie.
  const [ouvertAuMontagePrecedent, setOuvertAuMontagePrecedent] = useState(false);
  if (ouvertAuMontage && !ouvertAuMontagePrecedent) {
    setOuvertAuMontagePrecedent(true);
    setOuvert(true);
  }
  useEffect(() => {
    if (!ouvertAuMontage) return;
    /** Le chargement demarre hors de la passe de rendu de l'effet (react-hooks/set-state-in-effect). */
    const id = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(id);
  }, [ouvertAuMontage, charger]);

  async function basculer() {
    if (ouvert) {
      setOuvert(false);
      return;
    }
    setOuvert(true);
    if (messages === null || erreur !== null) await charger();
  }

  async function envoyer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const texte = contenu.replace(/\s+/g, " ").trim();
    if (!texte || envoi) return;
    setEnvoi(true);
    setErreur(null);
    setAvertissement(null);
    try {
      const response = await fetchAvecReauthentification(`/api/admin/agency/demandes/${encodeURIComponent(demandeId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contenu: texte }),
      });
      // Échap : le code n'a pas été saisi. Le message en cours de frappe est conservé, aucun message.
      if (estAnnulationStepUp(response)) return;
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(response, body));
      const envelope = body && typeof body === "object"
        ? body as { message?: unknown; suivi_indisponible?: unknown }
        : null;
      const message = lireMessages({ messages: [envelope?.message] })?.[0];
      if (!message) {
        setErreur("Le message est peut-être envoyé, mais sa confirmation est illisible. Actualisez avant de réessayer.");
        return;
      }
      setMessages((precedents) => [...(precedents ?? []), message]);
      refOnMessagesActualises.current?.();
      setContenu("");
      if (envelope?.suivi_indisponible === true) {
        setAvertissement("Message envoyé, mais l’événement n’a pas été ajouté à l’historique.");
      }
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le message n’a pas pu être envoyé.");
    } finally {
      setEnvoi(false);
    }
  }

  const idErreur = `${idChamp}-erreur`;

  return (
    <section className={styles.messages}>
      <Bouton
        variante="text"
        type="button"
        aria-haspopup="dialog"
        aria-label={`Messages avec le client pour la demande ${reference}`}
        onClick={() => void basculer()}
      >
        Messages avec le client
      </Bouton>
      <Drawer
        open={ouvert}
        title={`Conversation · ${reference}`}
        description="Messages échangés avec le client"
        presentation="centre"
        onClose={() => setOuvert(false)}>
        <div className={styles.messagesPanel}>
          <div className={styles.messagesEntete}>
            <p className="muted">Répondez au client sans quitter le dossier.</p>
            <Bouton variante="secondary" type="button" chargement={chargement} onClick={() => void charger()}>
              {chargement ? "Actualisation…" : "Actualiser"}
            </Bouton>
          </div>
          {chargement && (
            <ChargementConsole
              variante="ligne"
              titre="Chargement des messages"
              description="Lecture de la conversation et des pièces jointes…"
            />
          )}
          {erreur && (
            <p className="notice warning" role="alert">
              {erreur}
              <Bouton variante="text" type="button" disabled={chargement} onClick={() => void charger()}>
                Réessayer
              </Bouton>
            </p>
          )}
          {!chargement && !erreur && messages !== null && (
            <>
              {messages.length === 0 ? (
                <p className="muted">Aucun message dans cette conversation.</p>
              ) : (
                <ol className={styles.messagesListe} aria-label={`Messages de la demande ${reference}`}>
                  {messages.map((message) => (
                    <li className={`${styles.message} ${styles[`message_${message.auteur}`]}`} key={message.id}>
                      <p className={styles.messageAuteur}>
                        {message.auteur === "client" ? "Client" : message.auteur === "agent" ? "Agence" : "Système"}
                        {" · "}<time dateTime={message.created_at}>{heure(message.created_at)}</time>
                        {message.auteur === "agent" && message.lu ? " · Lu par le client" : ""}
                        {message.auteur === "client" && message.lu ? " · Lu par l’agence" : ""}
                      </p>
                      <p className={styles.messageTexte}>{message.contenu}</p>
                    </li>
                  ))}
                </ol>
              )}
              {!peutGerer ? (
                <p className="muted">
                  Lecture seule : répondre au client exige le droit de gestion de l’agence. La conversation reste consultable.
                </p>
              ) : null}
              <form className={styles.messagesFormulaire} onSubmit={(event) => void envoyer(event)}>
                <label htmlFor={idChamp}>Répondre au client</label>
                <textarea
                  id={idChamp}
                  rows={3}
                  maxLength={2000}
                  required
                  disabled={!peutGerer}
                  title={titreLectureSeule}
                  value={contenu}
                  onChange={(event) => setContenu(event.target.value)}
                  aria-invalid={erreur !== null}
                  aria-describedby={erreur ? idErreur : undefined}
                />
                <div className="actions">
                  <small>{contenu.length}/2000</small>
                  <Bouton type="submit" disabled={envoi || !peutGerer || contenu.trim() === ""} title={titreLectureSeule}>
                    {envoi ? "Envoi…" : "Envoyer"}
                  </Bouton>
                </div>
              </form>
            </>
          )}
          {erreur && <span className="visually-hidden" id={idErreur}>{erreur}</span>}
          {avertissement && <p className="notice warning" role="status">{avertissement}</p>}
        </div>
      </Drawer>
    </section>
  );
}
