"use client";

/**
 * Fiche client en lecture seule, ouverte depuis le registre des membres.
 *
 * ---------------------------------------------------------------------------
 * PERIMETRE
 * ---------------------------------------------------------------------------
 * L'operateur voit, pour une personne nommee dans un espace, son identite, les
 * espaces et les sites qui lui sont rattaches, ses achats dans chaque boutique,
 * ses demarches et ses tickets. Tout vient de `GET /v1/admin/clients/:userId/overview`
 * relayee par la console : la console ne joint aucune table et n'invente aucune
 * valeur. Un champ absent s'affiche « Non renseigné », une liste absente vaut
 * liste vide explicite. Aucune action d'ecriture n'est proposee ici : fermer et
 * reessayer la lecture sont les seuls gestes.
 */

import { useEffect, useState } from "react";

import { Badge, Drawer, EtatVide, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";
import { formaterMontant } from "@/lib/agency-shared-contract";
import { urlHttpExterne } from "@/lib/http-url";

import { displayDate, LIBELLES_ROLES } from "./affichage";
import styles from "./fiche-client.module.css";
import { libelleTypeSite } from "./type-site";

type UtilisateurClient = {
  id?: string | null;
  email?: string | null;
  nom?: string | null;
  prenom?: string | null;
  email_verifie?: boolean | null;
  cree_le?: string | null;
  totp_active?: boolean | null;
};

type SiteClient = {
  id?: string | null;
  nom?: string | null;
  slug?: string | null;
  url?: string | null;
  statut?: string | null;
  type?: string | null;
};

type EspaceClient = {
  tenant?: { id?: string | null; slug?: string | null; nom?: string | null } | null;
  role?: string | null;
  sites?: SiteClient[] | null;
};

type AchatClient = {
  reference?: string | null;
  boutique?: string | null;
  montant?: number | string | null;
  montant_cents?: number | null;
  devise?: string | null;
  statut?: string | null;
  date?: string | null;
};

type LigneClient = {
  id?: string | null;
  objet?: string | null;
  status?: string | null;
  date?: string | null;
};

type ApercuClient = {
  utilisateur: UtilisateurClient;
  role_plateforme?: string | null;
  espaces?: EspaceClient[] | null;
  achats?: AchatClient[] | null;
  demandes?: LigneClient[] | null;
  tickets?: LigneClient[] | null;
};

export type CibleFicheClient = { userId: string; libelle?: string };

const NON_RENSEIGNE = "Non renseigné";

function texteOuNonRenseigne(valeur: string | null | undefined): string {
  const texte = typeof valeur === "string" ? valeur.trim() : "";
  return texte ? texte : NON_RENSEIGNE;
}

function dateOuNonRenseignee(valeur: string | null | undefined): string {
  return typeof valeur === "string" && valeur ? displayDate(valeur) : NON_RENSEIGNE;
}

function ouiNon(valeur: boolean | null | undefined): string {
  if (valeur === true) return "Oui";
  if (valeur === false) return "Non";
  return NON_RENSEIGNE;
}

function nomAffiche(utilisateur: UtilisateurClient): string {
  const assemble = [utilisateur.prenom, utilisateur.nom]
    .map((partie) => (typeof partie === "string" ? partie.trim() : ""))
    .filter((partie): partie is string => Boolean(partie))
    .join(" ");
  return assemble || texteOuNonRenseigne(utilisateur.email);
}

function libelleRoleEspace(role: string | null | undefined): string {
  // Roles reels de mgs-vps (`role_membership`) : proprietaire/admin/membre.
  // Les anciens codes owner/customer restent lus par compatibilite.
  if (role === "proprietaire" || role === "owner") return "Propriétaire de l’espace";
  if (role === "admin") return "Administrateur de l’espace";
  if (role === "membre" || role === "customer") return "Client";
  return texteOuNonRenseigne(role);
}

function libelleRolePlateforme(role: string | null | undefined): string | null {
  const texte = typeof role === "string" ? role.trim() : "";
  if (!texte) return null;
  return (LIBELLES_ROLES as Record<string, string>)[texte] ?? texte;
}

/**
 * Montant d'un achat, formate comme le reste de la console.
 *
 * Unite reelle cote mgs-vps (`achats.montant`, alimente depuis
 * `commandes.montant`) : un entier en plus petite unite de la devise. Pour
 * le franc CFA (XOF/XAF), il n'y a pas de centime : l'entier affiche est
 * donc le montant lui-meme, sans division. Hors zone FCFA, la plus petite
 * unite est le centime et le montant passe par le formateur de la
 * facturation. Si la reponse porte en plus un montant en centimes
 * (`montant_cents`), il prime : c'est deja des centimes.
 */
const DEVISES_SANS_CENTIMES = new Set(["XOF", "XAF"]);

function formaterMontantEntier(valeur: number, devise: string): string {
  if (devise && !DEVISES_SANS_CENTIMES.has(devise) && /^[A-Z]{3}$/.test(devise)) {
    return formaterMontant(valeur, devise);
  }
  if (devise && /^[A-Z]{3}$/.test(devise)) {
    try {
      return new Intl.NumberFormat("fr-FR", { style: "currency", currency: devise }).format(valeur);
    } catch {
      return `${valeur.toLocaleString("fr-FR")} ${devise}`;
    }
  }
  const nombre = valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  return devise ? `${nombre} ${devise}` : nombre;
}

function formaterMontantAchat(achat: AchatClient): string {
  if (typeof achat.montant_cents === "number" && Number.isFinite(achat.montant_cents) && achat.montant_cents >= 0) {
    return formaterMontant(achat.montant_cents, achat.devise ?? null);
  }

  const devise = typeof achat.devise === "string" ? achat.devise.trim().toUpperCase() : "";
  const brut = achat.montant;

  if (typeof brut === "number" && Number.isFinite(brut)) {
    return formaterMontantEntier(brut, devise);
  }

  if (typeof brut === "string" && brut.trim()) {
    const valeur = Number(brut.trim().replace(/\s/g, "").replace(",", "."));
    if (Number.isFinite(valeur)) {
      return formaterMontantEntier(valeur, devise);
    }
    // Deja formate par l'API (par exemple « 25 000 FCFA ») : on le montre tel quel.
    return brut.trim();
  }

  return NON_RENSEIGNE;
}

function listeOuVide<T>(valeur: T[] | null | undefined): T[] {
  return Array.isArray(valeur) ? valeur.filter((element) => element !== null && element !== undefined) : [];
}

function SiteLigne({ site }: { site: SiteClient }) {
  const urlValide = urlHttpExterne(site.url);
  return (
    <li className={styles.site}>
      <strong>{texteOuNonRenseigne(site.nom)}</strong>
      <small>
        {urlValide
          ? (
            <a href={urlValide} target="_blank" rel="noreferrer noopener">
              {texteOuNonRenseigne(site.url)}
            </a>
          )
          : texteOuNonRenseigne(site.url)}
      </small>
      <small>
        Statut : {texteOuNonRenseigne(site.statut)} · Type : {typeof site.type === "string" && site.type ? libelleTypeSite(site.type) : NON_RENSEIGNE}
      </small>
    </li>
  );
}

function LignesSuivi({ lignes, vide }: { lignes: LigneClient[]; vide: string }) {
  if (!lignes.length) return <p className="muted">{vide}</p>;
  return (
    <ul className={styles.liste}>
      {lignes.map((ligne, index) => (
        <li key={ligne.id ?? `${ligne.objet ?? "ligne"}-${index}`} className={styles.ligneSuivi}>
          <strong>{texteOuNonRenseigne(ligne.objet)}</strong>
          <Badge>{texteOuNonRenseigne(ligne.status)}</Badge>
          <small>{dateOuNonRenseignee(ligne.date)}</small>
        </li>
      ))}
    </ul>
  );
}

export function FicheClient({
  client,
  onClose,
}: {
  client: CibleFicheClient | null;
  onClose: () => void;
}) {
  const [donnees, setDonnees] = useState<ApercuClient | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);

  const userId = client?.userId ?? null;

  useEffect(() => {
    if (!userId) return;
    const idClient = userId;
    const controleur = new AbortController();
    let actif = true;

    async function charger() {
      setChargement(true);
      setErreur(null);
      setDonnees(null);
      try {
        const reponse = await fetch(`/api/admin/clients/${encodeURIComponent(idClient)}/overview`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controleur.signal,
        });
        const corps = await reponse.json().catch(() => null) as ApercuClient | { error?: unknown } | null;
        if (!reponse.ok) {
          throw new Error(
            corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string" && corps.error.trim()
              ? corps.error
              : "La fiche du client est indisponible.",
          );
        }
        if (!corps || typeof corps !== "object" || !("utilisateur" in corps) || !corps.utilisateur) {
          throw new Error("Réponse invalide lors du chargement de la fiche du client.");
        }
        if (!actif) return;
        setDonnees(corps);
      } catch (cause) {
        if (!actif || controleur.signal.aborted) return;
        setErreur(cause instanceof Error ? cause.message : "La fiche du client est indisponible.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }

    void charger();
    return () => {
      actif = false;
      controleur.abort();
    };
  }, [userId, tentative]);

  const utilisateur = donnees?.utilisateur;
  const espaces = listeOuVide(donnees?.espaces);
  const achats = listeOuVide(donnees?.achats);
  const demandes = listeOuVide(donnees?.demandes);
  const tickets = listeOuVide(donnees?.tickets);
  const rolePlateforme = donnees ? libelleRolePlateforme(donnees.role_plateforme) : null;

  const colonnesAchats: ColonneTableau<AchatClient>[] = [
    {
      cle: "boutique",
      titre: "Boutique",
      rendu: (achat) => texteOuNonRenseigne(achat.boutique),
    },
    {
      cle: "reference",
      titre: "Référence",
      rendu: (achat) => texteOuNonRenseigne(achat.reference),
    },
    {
      cle: "montant",
      titre: "Montant",
      rendu: (achat) => formaterMontantAchat(achat),
    },
    {
      cle: "statut",
      titre: "Statut",
      rendu: (achat) => <Badge>{texteOuNonRenseigne(achat.statut)}</Badge>,
    },
    {
      cle: "date",
      titre: "Date",
      rendu: (achat) => dateOuNonRenseignee(achat.date),
    },
  ];

  const titre = client?.libelle
    ? `Fiche client · ${client.libelle}`
    : "Fiche client";

  return (
    <Drawer
      open={Boolean(client)}
      title={titre}
      description="Lecture seule · espaces, sites, achats, démarches et tickets du client"
      onClose={onClose}
      size="wide">
      <div className={styles.contenu}>
        {chargement && <Squelette lignes={6} colonnes={3} />}

        {erreur && (
          <div>
            <p className="notice error" role="alert">{erreur}</p>
            <button className={styles.action} type="button" onClick={() => setTentative((valeur) => valeur + 1)}>
              Réessayer
            </button>
          </div>
        )}

        {!chargement && !erreur && utilisateur && (
          <>
            <section className={styles.panneau} aria-labelledby="fiche-client-identite">
              <h3 id="fiche-client-identite">{nomAffiche(utilisateur)}</h3>
              <dl>
                <div>
                  <dt>Adresse e-mail</dt>
                  <dd>{texteOuNonRenseigne(utilisateur.email)}</dd>
                </div>
                <div>
                  <dt>E-mail vérifié</dt>
                  <dd>{ouiNon(utilisateur.email_verifie)}</dd>
                </div>
                <div>
                  <dt>Membre depuis</dt>
                  <dd>{dateOuNonRenseignee(utilisateur.cree_le)}</dd>
                </div>
                <div>
                  <dt>Authentification à deux facteurs (TOTP)</dt>
                  <dd>{ouiNon(utilisateur.totp_active)}</dd>
                </div>
                {rolePlateforme ? (
                  <div>
                    <dt>Rôle plateforme</dt>
                    <dd>{rolePlateforme}</dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <section className={styles.panneau} aria-labelledby="fiche-client-espaces">
              <h3 id="fiche-client-espaces">Espaces et sites</h3>
              {espaces.length ? (
                <ul className={styles.liste}>
                  {espaces.map((espace, index) => {
                    const sites = listeOuVide(espace.sites);
                    const nomEspace = texteOuNonRenseigne(espace.tenant?.nom ?? espace.tenant?.slug);
                    return (
                      <li key={espace.tenant?.id ?? `${nomEspace}-${index}`} className={styles.espace}>
                        <div className={styles.espaceEntete}>
                          <strong>{nomEspace}</strong>
                          <Badge>{libelleRoleEspace(espace.role)}</Badge>
                        </div>
                        {espace.tenant?.slug ? <small>{espace.tenant.slug}</small> : null}
                        {sites.length ? (
                          <ul className={styles.sites}>
                            {sites.map((site, rang) => (
                              <SiteLigne key={site.id ?? `${site.nom ?? "site"}-${rang}`} site={site} />
                            ))}
                          </ul>
                        ) : (
                          <p className="muted">Aucun site dans cet espace</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted">Aucun espace rattaché à ce client</p>
              )}
            </section>

            <section className={styles.panneau} aria-labelledby="fiche-client-achats">
              <h3 id="fiche-client-achats">Achats</h3>
              <TableauDonnees
                colonnes={colonnesAchats}
                lignes={achats}
                cleLigne={(achat) => `${achat.reference ?? ""}|${achat.boutique ?? ""}|${achat.date ?? ""}|${String(achat.montant ?? achat.montant_cents ?? "")}`}
                resume="achats du client"
                carteMobile={{
                  titre: (achat) => texteOuNonRenseigne(achat.boutique),
                  colonnes: ["reference", "montant", "statut", "date"],
                }}>
                <EtatVide titre="Aucun achat enregistré pour ce client." />
              </TableauDonnees>
            </section>

            <section className={styles.panneau} aria-labelledby="fiche-client-demarches">
              <h3 id="fiche-client-demarches">Démarches et tickets</h3>
              <h4 className={styles.sousTitre}>Démarches</h4>
              <LignesSuivi lignes={demandes} vide="Aucune démarche" />
              <h4 className={styles.sousTitre}>Tickets</h4>
              <LignesSuivi lignes={tickets} vide="Aucun ticket" />
            </section>
          </>
        )}
      </div>
    </Drawer>
  );
}
