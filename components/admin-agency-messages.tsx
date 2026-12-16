"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Bouton } from "@/components/ui";

import { insererReponseRapide, REPONSES_RAPIDES, remplirReponseRapide, type ReponseRapide } from "./admin/reponses-rapides";
import { estAnnulationStepUp, fetchAvecReauthentification, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";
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
  if (response.status === 401) return MESSAGE_SESSION_EXPIREE;
  if (body && typeof body === "object") {
    const error = (body as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return `Le serveur n’a pas pu traiter la demande (code ${response.status}).`;
}

/**
 * Le fil de conversation d'une demande, en ligne dans la colonne de droite
 * des Messages : puits de bulles et composer collé en bas, comme une
 * messagerie pro. Aucun tiroir par-dessus le dossier.
 *
 * Le chargement suit exactement l'ancien geste d'ouverture : le fil se lit
 * quand la conversation devient active (selectionnee dans la liste) ou quand
 * elle arrive epinglee (`ouvertAuMontage`, alerte ou recherche, derivation
 * cote parent inchangee). Le GET marque les messages du client comme lus
 * cote serveur : charger les conversations non selectionnees marquerait
 * toute la page comme lue et fausserait le compteur « en attente ». Une fois
 * lu, le fil et son brouillon restent en memoire quand on change de
 * conversation (le parent garde chaque demande montee, cachee).
 */
export function MessagesDemandeAdmin({
  demandeId,
  reference,
  peutGerer = true,
  ouvertAuMontage = false,
  actif = false,
  onMessagesActualises,
}: {
  demandeId: string;
  reference: string;
  /** Faux = lecture seule : l'envoi exige `agency.manage` (POST de la route messages), la lecture reste possible. */
  peutGerer?: boolean;
  /** Vrai = la demande arrive epinglee (alerte ou recherche) : le fil se charge tout seul, pret a repondre. */
  ouvertAuMontage?: boolean;
  /** Vrai = cette conversation est celle selectionnee dans la liste : son fil se charge et s'affiche. */
  actif?: boolean;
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
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [chargement, setChargement] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [contenu, setContenu] = useState("");
  const [reponsesOuvertes, setReponsesOuvertes] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const puitsRef = useRef<HTMLOListElement>(null);
  const champRef = useRef<HTMLTextAreaElement>(null);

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

  // Ouverture directe depuis une alerte, la recherche globale ou un clic sur
  // la conversation selectionnee : des que le fil devient actif, il se charge
  // (une seule fois par montage ; un echec se reessaie par le bouton visible,
  // jamais en boucle). Meme depart hors de la passe de rendu que l'ancien
  // tiroir epingle.
  const doitCharger = actif || ouvertAuMontage;
  const chargeFaite = useRef(false);
  useEffect(() => {
    if (!doitCharger || chargeFaite.current) return;
    chargeFaite.current = true;
    const id = window.setTimeout(() => void charger(), 0);
    return () => {
      window.clearTimeout(id);
      // Activation annulee avant le depart : la conversation pourra se
      // charger a sa prochaine selection plutot que rester muette.
      chargeFaite.current = false;
    };
  }, [doitCharger, charger]);

  // Toujours cale sur le dernier message apres une lecture ou un envoi
  // confirme : c'est la bas du fil que l'operateur doit voir.
  useEffect(() => {
    const puits = puitsRef.current;
    if (puits) puits.scrollTop = puits.scrollHeight;
  }, [messages]);

  // Reponse rapide : le gabarit remplit le brouillon (apres le texte deja
  // tape, jamais a sa place), le focus revient dans le champ pour relecture.
  // Rien ne part : seul le bouton Envoyer existant soumet le formulaire.
  function inserer(reponse: ReponseRapide) {
    const remplie = remplirReponseRapide(reponse.texte, { reference });
    setContenu((brouillon) => insererReponseRapide(brouillon, remplie));
    champRef.current?.focus({ preventScroll: true });
  }

  async function envoyer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Meme normalisation multiligne que `texteSaisi` cote serveur
    // (`lib/agency-validation.ts`) : les espaces horizontaux se replient,
    // les retours de ligne saisis (Maj+Entree) survivent. Le backend
    // (`contenu: trim().max(2000)` des deux routes messages) ne touche
    // qu'aux bords : aplatir entierement detruisait la mise en forme.
    const texte = contenu
      .replace(/[^\S\r\n]+/g, " ")
      .replace(/[ \t]*\r?\n[ \t]*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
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
      // Le bouton Envoyer se desactive faute de texte : sans ce retour, le
      // focus tombe sur le corps de page apres chaque envoi. L'operateur
      // reste dans le composer, pret a enchainer.
      champRef.current?.focus({ preventScroll: true });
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
    <section className={styles.messages} aria-label={`Conversation avec le client · ${reference}`}>
      <div className={styles.messagesEntete}>
        <Bouton variante="secondary" type="button" chargement={chargement} onClick={() => void charger()}>
          {chargement ? "Actualisation…" : "Actualiser"}
        </Bouton>
      </div>
      {/* Premier chargement : le puits prend la forme des bulles attendues
          (client a gauche, agence a droite, meme langage que le chat vitrine)
          au lieu d'un bandeau au-dessus du fil. En rafraichissement, le fil
          reste affiche et seul le bouton dit l'attente. */}
      {chargement && messages === null && (
        <div className={styles.messagesListe} role="status" aria-label="Chargement des messages">
          <span className="visually-hidden">Chargement des messages…</span>
          <div className={`${styles.message} ${styles.message_client} ${styles.messageSquelette}`} aria-hidden="true">
            <span className={styles.squeletteBarre} />
            <span className={`${styles.squeletteBarre} ${styles.squeletteBarreCourte}`} />
          </div>
          <div className={`${styles.message} ${styles.message_agent} ${styles.messageSquelette}`} aria-hidden="true">
            <span className={styles.squeletteBarre} />
            <span className={`${styles.squeletteBarre} ${styles.squeletteBarreCourte}`} />
          </div>
          <div className={`${styles.message} ${styles.message_client} ${styles.messageSquelette}`} aria-hidden="true">
            <span className={styles.squeletteBarre} />
          </div>
        </div>
      )}
      {/* Premiere lecture impossible : aucun fil a montrer, l'alerte prend
          la place du puits. Une fois le fil charge, l'erreur ne demonte plus
          ni le fil ni le composer : elle s'affiche dans le formulaire, liee
          au champ, et le brouillon reste editable sous les yeux. */}
      {erreur && messages === null && (
        <p className="notice warning" role="alert">
          {erreur}
          {erreur === MESSAGE_SESSION_EXPIREE ? (
            <>
              {" "}
              <a className="button-secondary" href="/connexion">
                Se reconnecter
              </a>
            </>
          ) : null}
          <Bouton variante="text" type="button" disabled={chargement} onClick={() => void charger()}>
            Réessayer
          </Bouton>
        </p>
      )}
      {messages !== null && (
        <>
          {messages.length === 0 ? (
            <div className={`${styles.messagesListe} ${styles.messagesVide}`} role="status">
              <p>
                <strong>Aucun message dans cette conversation.</strong>
                <span>Les échanges avec le client apparaîtront ici dès le premier message envoyé ou reçu.</span>
              </p>
            </div>
          ) : (
            <ol ref={puitsRef} className={styles.messagesListe} aria-label={`Messages de la demande ${reference}`}>
              {messages.map((message) => (
                <li className={`${styles.message} ${styles[`message_${message.auteur}`]}`} key={message.id}>
                  {/* Auteur et heure au-dessus du texte, comme le chat vitrine :
                      qui parle se lit avant le message, l'heure reste discrete
                      et l'accuse de lecture n'est qu'une mention en retrait. */}
                  <p className={styles.messageAuteur}>
                    {message.auteur === "client" ? "Client" : message.auteur === "agent" ? "Agence" : "Système"}
                    {" · "}<time dateTime={message.created_at}>{heure(message.created_at)}</time>
                    {message.auteur === "agent" ? (
                      <span className={`${styles.messageCoche} ${message.lu ? styles.messageCocheLu : ""}`} aria-hidden="true">
                        <svg width="18" height="12" viewBox="0 0 18 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false">
                          <path d="M1 6.5 4 9.5 11 1.5" />
                          {message.lu ? <path d="M7 6.5 10 9.5 17 1.5" /> : null}
                        </svg>
                      </span>
                    ) : null}
                    {message.auteur === "agent" && message.lu ? <span className={styles.messageLu}>{" · Lu par le client"}</span> : ""}
                    {message.auteur === "client" && message.lu ? <span className={styles.messageLu}>{" · Lu par l’agence"}</span> : ""}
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
            {/* Reponses rapides : zone repliable au-dessus du champ. Un clic
                insere le texte dans le brouillon, l'envoi reste le geste
                Envoyer ci-dessous apres relecture. */}
            <div className={styles.reponsesRapides}>
              <button
                type="button"
                className={styles.reponsesRapidesBouton}
                aria-expanded={reponsesOuvertes}
                aria-controls={`${idChamp}-reponses`}
                onClick={() => setReponsesOuvertes((ouvert) => !ouvert)}
              >
                Réponses rapides <span aria-hidden="true">{reponsesOuvertes ? "▾" : "▸"}</span>
              </button>
              {reponsesOuvertes ? (
                <div className={styles.reponsesRapidesPanneau} id={`${idChamp}-reponses`}>
                  {REPONSES_RAPIDES.map((reponse) => (
                    <button key={reponse.id} type="button" className={styles.reponseRapidePuce} disabled={!peutGerer || envoi} onClick={() => inserer(reponse)}>
                      {reponse.libelle}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <label htmlFor={idChamp}>Répondre au client</label>
            {erreur ? (
              <p className="notice warning" role="alert" id={idErreur}>
                {erreur}
                {erreur === MESSAGE_SESSION_EXPIREE ? (
                  <>
                    {" "}
                    <a className="button-secondary" href="/connexion">
                      Se reconnecter
                    </a>
                  </>
                ) : null}
                <Bouton variante="text" type="button" disabled={chargement} onClick={() => void charger()}>
                  Réessayer
                </Bouton>
              </p>
            ) : null}
            {/* Saisie en pilule facon messagerie : le champ et l'envoi vivent
                dans la meme barre arrondie ; le pied dessous ne porte plus
                que le compteur et l'aide. Aucun handler ne change. */}
            <div className={styles.composerSaisie}>
            <textarea
              ref={champRef}
              id={idChamp}
              rows={2}
              maxLength={2000}
              required
              disabled={!peutGerer}
              title={titreLectureSeule}
              placeholder="Écrire un message…"
              value={contenu}
              onChange={(event) => setContenu(event.target.value)}
              onKeyDown={(event) => {
                // Entree envoie, Maj+Entree garde le saut de ligne : le geste
                // des messageries pro, sans toucher a l'envoi lui-meme.
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              aria-invalid={erreur !== null}
              aria-describedby={erreur ? idErreur : undefined}
            />
            <Bouton type="submit" disabled={envoi || !peutGerer || contenu.trim() === ""} title={titreLectureSeule}>
              {envoi ? "Envoi…" : "Envoyer"}
            </Bouton>
            </div>
            <div className={styles.composerPied}>
              {/* Zone d'actions du composer, reservee aux reponses rapides
                  (lot separe) : vide aujourd'hui, elle ne prend aucune place
                  (`:empty` en CSS) et les raccourcis s'y poseront a gauche du
                  compteur sans toucher au pied ni a l'envoi. */}
              <div className={styles.composerActions} />
              <small className={styles.composerCompteur}>{contenu.length}/2000</small>
              <small className={`muted ${styles.composerAide}`}>Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne</small>
            </div>
          </form>
        </>
      )}
      {avertissement && <p className="notice warning" role="status">{avertissement}</p>}
    </section>
  );
}
