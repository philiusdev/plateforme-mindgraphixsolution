"use client";

/**
 * Demonstrations interactives de la page /design-system.
 *
 * La page elle-meme est un Server Component ; les briques qui exigent un
 * etat (handlers `onChange`, `useState`) sont isolees ici pour que le reste
 * de la page reste statique et sans interactivite cachee. Aucune donnee
 * n'est lue ou ecrite : chaque etat ne vit que le temps de la page.
 */

import { useEffect, useRef, useState, type ReactElement } from "react";

import styles from "./design-system.module.css";

import {
  Bouton,
  Champ,
  FileMessages,
  Interrupteur,
  ListeDeroulante,
  Pagination,
  Puce,
  Tabs,
  useToast,
  type MessageBandeau,
} from "@/components/ui";

export function DemoListeDeroulante(): ReactElement {
  const [valeur, setValeur] = useState<"toutes" | "en-attente" | "en-echec">("toutes");
  return (
    <ListeDeroulante
      libelle="Filtrer par statut"
      valeur={valeur}
      onChange={setValeur}
      options={[
        { valeur: "toutes", libelle: "Toutes les demandes" },
        { valeur: "en-attente", libelle: "En attente" },
        { valeur: "en-echec", libelle: "En échec" },
      ]}
    />
  );
}

export function DemoInterrupteur(): ReactElement {
  const [courriel, setCourriel] = useState(true);
  const [compact, setCompact] = useState(false);
  return (
    <>
      <Interrupteur coche={courriel} onChange={setCourriel} libelle="Notifications par email" />
      <Interrupteur coche={compact} onChange={setCompact} libelle="Mode compact" />
    </>
  );
}

export function DemoOnglets(): ReactElement {
  const [actif, setActif] = useState("resume");
  return (
    <Tabs
      label="Demonstration d'onglets"
      selectedId={actif}
      onChange={setActif}
      items={[
        { id: "resume", label: "Résumé", content: <p className="muted">Vue d’ensemble du site.</p> },
        { id: "activite", label: "Activité", content: <p className="muted">Derniers événements enregistrés.</p> },
        { id: "historique", label: "Historique", content: <p className="muted">Journal complet des interventions.</p> },
      ]}
    />
  );
}

export function DemoPagination(): ReactElement {
  const [page, setPage] = useState(3);
  const [taille, setTaille] = useState(20);
  return (
    <Pagination
      page={page}
      pages={12}
      total={237}
      taille={taille}
      libelle="sites"
      onPage={setPage}
      onTaille={setTaille}
    />
  );
}

export function DemoChampFocus(): ReactElement {
  const ref = useRef<HTMLInputElement>(null);
  // La demonstration du pictogramme « focus » doit etre reellement focalisee,
  // pas seulement decoree : on place le focus au montage, sans deplacer la vue.
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Champ libelle="Adresse email" aide="focus déclenché à l’ouverture de la section">
      <input ref={ref} className={styles.champConsole} type="email" placeholder="vous@agence.fr" aria-label="Adresse email demonstrative" />
    </Champ>
  );
}

export function DemoToasts(): ReactElement {
  const { toast } = useToast();
  const [messages, setMessages] = useState<MessageBandeau[]>([
    { id: 1, ton: "neutre", texte: "Lien copié dans le presse-papier." },
    { id: 2, ton: "orange", texte: "Déploiement partiel : 2 sites sur 14 restent à mettre à jour." },
    { id: 3, ton: "rouge", texte: "Échec du renouvellement des identifiants du site boutique-nord." },
  ]);
  const effacer = (id: number) => setMessages((precedent) => precedent.filter((message) => message.id !== id));
  return (
    <>
      <div className="actions">
        <Bouton variante="secondary" taille="small" onClick={() => toast("Lien copié.", "neutre")}>
          Information
        </Bouton>
        <Bouton variante="secondary" taille="small" onClick={() => toast("Clé renouvelée pour boutique-nord.", "vert")}>
          Succès
        </Bouton>
        <Bouton variante="secondary" taille="small" onClick={() => toast("Déploiement partiel : 2 sites sur 14.", "orange")}>
          Attention
        </Bouton>
        <Bouton variante="secondary" taille="small" onClick={() => toast("Échec du renouvellement des identifiants.", "rouge")}>
          Alerte
        </Bouton>
      </div>
      <div className={styles.pileToasts} aria-label="Aperçu des tons">
        <FileMessages messages={messages} onEffacer={effacer} />
      </div>
    </>
  );
}

export function DemoPuces(): ReactElement {
  const [puces, setPuces] = useState(["Production", "Préproduction", "Bêta"]);
  return (
    <>
      {puces.map((libelle) => (
        <Puce key={libelle} libelle={libelle} onRetirer={() => setPuces((precedentes) => precedentes.filter((p) => p !== libelle))} />
      ))}
      {puces.length === 0 ? (
        <Bouton
          variante="text"
          onClick={() => setPuces(["Production", "Préproduction", "Bêta"])}>
          Rétablir les étiquettes
        </Bouton>
      ) : null}
    </>
  );
}
