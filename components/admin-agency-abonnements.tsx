"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge, Bouton, EtatVide, FileMessages, Squelette, type Ton } from "@/components/ui";
import { compter } from "./admin/affichage";
import { useFileMessages } from "./admin/etats";
import { lienSiSessionExpiree, MESSAGE_SESSION_EXPIREE } from "./admin/reauthentification";

import styles from "./admin-agency-abonnements.module.css";
import { GrilleKpi, KpiConsole, PanneauConsole } from "./admin/console-ui";

/**
 * Ce que couvrent les formules, et qui les porte.
 *
 * ---------------------------------------------------------------------------
 * LA QUESTION QUE LES TROIS AUTRES ONGLETS NE POSENT PAS
 * ---------------------------------------------------------------------------
 * L'onglet catalogue dit, prestation par prestation, quelle formule la couvre.
 * L'onglet Argent dit, formule par formule, combien d'abonnements elle
 * porte, et gere ces abonnements. Aucun des deux ne dit de quelles prestations
 * UNE formule est faite — le sens inverse, qui est le seul qui engage
 * l'agence, parce que c'est lui qui promet au client ce qu'il a paye.
 *
 * Ce panneau est donc une lecture de croisement, pas une administration de plus.
 * Il n'ecrit rien : creer une formule, changer la formule d'un espace ou
 * regler une facture se fait ailleurs, et une seconde porte ici accepterait des
 * souscriptions sans facture liee. Il dit ce que la base contient, et il le dit
 * avec la meme honnetete que le reste de la console.
 *
 * ---------------------------------------------------------------------------
 * CE QUE L'ECRAN PEUT AFFIRMER, ET CE QU'IL NE PEUT PAS
 * ---------------------------------------------------------------------------
 * Un compte vient de la base jusqu'a son plafond. Au-dela, la route rend une
 * borne et le signale ; l'ecran affiche alors « au moins N » plutot qu'un
 * chiffre qui a l'air exact et ne l'est pas. C'est la regle la plus importante
 * du fichier, parce qu'elle se voit en un instant : un compteur flatteur
 * demande une decision, et une decision fondee sur un compteur faux est
 * toujours une decision mauvaise.
 *
 * Trois etats sont distingues sans jamais se confondre : le chargement, la
 * panne, et l'absence. « Aucune formule » et « les formules sont illisibles »
 * ne sont pas la meme information, et les confondre ferait croire a une
 * agence sans abonnement.
 */

const URL_ABONNEMENTS = "/api/admin/agency/abonnements";

/**
 * Nombre de noms rendus sous une formule.
 *
 * La liste complete est une borne que la route a deja plafonnee ; en rendre
 * deux cents dans une fiche rendrait la page illisible sans rien apprendre de
 * plus. Les comptes, eux, ne sont jamais plafonnes par cet ecran : c'est le
 * total de la reponse qui s'affiche, et seule la liste des noms est eployeee.
 */
const NOMS_RENDUS = 12;

type ServiceCouvert = {
  id: string;
  code: string;
  titre: string;
  reservee: boolean;
};

type Dossier = {
  tenant_id: string;
  tenant_nom: string | null;
  statut_libelle: string;
  actif: boolean;
  essai: boolean;
  resilie: boolean;
  se_renouvelle: boolean;
  fin_libelle: string | null;
  jours_restants: number | null;
};

type Formule = {
  id: string;
  code: string;
  nom: string;
  description: string | null;
  tarif: string | null;
  essai_jours: number;
  active: boolean;
  caracteristiques: string[];
  services: ServiceCouvert[];
  services_total: number;
  abonnements: Dossier[];
  abonnements_total: number;
};

type ServiceSansFormule = {
  id: string;
  code: string;
  titre: string;
  prix: string;
  reservee: boolean;
};

type Couverture = {
  formules: Formule[];
  services_sans_formule: ServiceSansFormule[];
  tronque: { formules: boolean; prestations: boolean; abonnements: boolean };
};

class ErreurApi extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurApi";
  }
}

function raisonDe(erreur: unknown): string {
  if (erreur instanceof Error && erreur.message) return erreur.message;
  return "La couverture des formules n’a pas pu être lue.";
}

/** Phrase francaise, jamais le message brut de la base. */
function erreurDeReponse(reponse: Response, corps: unknown): ErreurApi {
  if (reponse.status === 401) return new ErreurApi(MESSAGE_SESSION_EXPIREE);
  if (reponse.status === 403) return new ErreurApi("Ce compte n’a pas les droits d’administration de la plateforme.");
  if (reponse.status === 404) return new ErreurApi(`La route ${URL_ABONNEMENTS} n’existe pas sur ce déploiement.`);
  const enveloppe = corps && typeof corps === "object" ? (corps as Record<string, unknown>) : null;
  const message = enveloppe && typeof enveloppe.error === "string" ? enveloppe.error.trim() : "";
  return new ErreurApi(message || `Le serveur a refusé la lecture (code ${reponse.status}).`);
}

function texte(valeur: unknown, defaut = ""): string {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : defaut;
}

function nombre(valeur: unknown): number | null {
  if (typeof valeur === "number" && Number.isFinite(valeur)) return valeur;
  if (typeof valeur === "string" && valeur.trim() && Number.isFinite(Number(valeur))) return Number(valeur);
  return null;
}

function booleen(valeur: unknown): boolean {
  return valeur === true;
}

/**
 * La reponse est lue champ par champ, et un tableau illisible est refuse.
 *
 * Le meme refus que dans l'onglet catalogue : afficher une couverture amputee
 * ferait croire que des prestations ne sont couvertes par aucune formule,
 * alors que l'API n'a pas su les lire. Sur cette page, une liste a moitie
 * pleine est une accuse — celle qui vient d'etre portee contre la formule —
 * donc elle ne peut pas etre presentee quand elle est peut-etre fausse.
 */
function lireCouverture(brut: unknown): { couverture: Couverture } | { erreur: string } {
  if (!brut || typeof brut !== "object") return { erreur: "Réponse vide ou illisible." };
  const enveloppe = brut as Record<string, unknown>;

  if (!Array.isArray(enveloppe.formules)) {
    return { erreur: "La réponse ne contient pas la liste des formules." };
  }

  const formules: Formule[] = [];
  for (const item of enveloppe.formules) {
    if (!item || typeof item !== "object") return { erreur: "Une formule est revenue illisible." };
    const brutFormule = item as Record<string, unknown>;
    const id = texte(brutFormule.id);
    if (!id) return { erreur: "Une formule est revenue sans identifiant." };

    const services: ServiceCouvert[] = [];
    if (Array.isArray(brutFormule.services)) {
      for (const element of brutFormule.services) {
        if (!element || typeof element !== "object") continue;
        const service = element as Record<string, unknown>;
        const serviceId = texte(service.id);
        if (!serviceId) continue;
        services.push({
          id: serviceId,
          code: texte(service.code),
          titre: texte(service.titre, "Prestation sans titre"),
          reservee: booleen(service.reservee),
        });
      }
    }

    const abonnements: Dossier[] = [];
    if (Array.isArray(brutFormule.abonnements)) {
      for (const element of brutFormule.abonnements) {
        if (!element || typeof element !== "object") continue;
        const dossier = element as Record<string, unknown>;
        abonnements.push({
          tenant_id: texte(dossier.tenant_id),
          tenant_nom: typeof dossier.tenant_nom === "string" ? dossier.tenant_nom : null,
          statut_libelle: texte(dossier.statut_libelle, "Abonnement à vérifier"),
          actif: booleen(dossier.actif),
          essai: booleen(dossier.essai),
          resilie: booleen(dossier.resilie),
          se_renouvelle: booleen(dossier.se_renouvelle),
          fin_libelle: typeof dossier.fin_libelle === "string" ? dossier.fin_libelle : null,
          jours_restants: nombre(dossier.jours_restants),
        });
      }
    }

    const caracteristiques: string[] = [];
    if (Array.isArray(brutFormule.caracteristiques)) {
      for (const element of brutFormule.caracteristiques) {
        if (typeof element === "string" && element.trim()) caracteristiques.push(element.trim());
      }
    }

    formules.push({
      id,
      code: texte(brutFormule.code),
      nom: texte(brutFormule.nom, "Formule sans nom"),
      description: typeof brutFormule.description === "string" ? brutFormule.description : null,
      tarif: typeof brutFormule.tarif === "string" ? brutFormule.tarif : null,
      essai_jours: nombre(brutFormule.essai_jours) ?? 0,
      active: booleen(brutFormule.active),
      caracteristiques,
      services,
      services_total: nombre(brutFormule.services_total) ?? services.length,
      abonnements,
      abonnements_total: nombre(brutFormule.abonnements_total) ?? abonnements.length,
    });
  }

  const servicesSansFormule: ServiceSansFormule[] = [];
  if (Array.isArray(enveloppe.services_sans_formule)) {
    for (const element of enveloppe.services_sans_formule) {
      if (!element || typeof element !== "object") continue;
      const service = element as Record<string, unknown>;
      const serviceId = texte(service.id);
      if (!serviceId) continue;
      servicesSansFormule.push({
        id: serviceId,
        code: texte(service.code),
        titre: texte(service.titre, "Prestation sans titre"),
        prix: texte(service.prix, "Devis en attente"),
        reservee: booleen(service.reservee),
      });
    }
  }

  const tronqueBrut = enveloppe.tronque;
  const tronqueObjet = tronqueBrut && typeof tronqueBrut === "object" ? (tronqueBrut as Record<string, unknown>) : {};

  return {
    couverture: {
      formules,
      services_sans_formule: servicesSansFormule,
      tronque: {
        formules: booleen(tronqueObjet.formules),
        prestations: booleen(tronqueObjet.prestations),
        abonnements: booleen(tronqueObjet.abonnements),
      },
    },
  };
}

/**
 * Ton d'un dossier, deduit de ce que le contrat a calcule — jamais du code.
 *
 * `presenterAbonnement` resout deja le cas ambigu : un abonnement `active` dont
 * la periode est echue n'est pas actif. Lire le code pour choisir une couleur
 * dessinerait un badge « Actif » sur une formule qui ne l'est plus, et
 * l'administrateur verrait deux onglets dire des choses opposees.
 */
function tonDeDossier(dossier: Dossier): Ton {
  if (dossier.resilie) return "rouge";
  if (dossier.actif) return "vert";
  if (dossier.essai) return "bleu";
  return "orange";
}

/** « 3 », « au moins 3 » — la borne se lit dans le mot, pas dans l'asterisque. */
function compte(valeur: number, tronque: boolean): string {
  return tronque ? `au moins ${valeur}` : String(valeur);
}

export function AdminAgencyAbonnements() {
  // `null` signifie « on ne sait pas encore ». Tant que la lecture n'a pas
  // abouti, aucun compte n'est affiche : un « 0 » affiche pendant le chargement
  // ferait croire a une agence sans aucun abonnement.
  const [couverture, setCouverture] = useState<Couverture | null>(null);
  const [chargement, setChargement] = useState(true);
  const [panne, setPanne] = useState<string | null>(null);
  const { messages, ajouter, retirer } = useFileMessages();

  const charger = useCallback(async () => {
    try {
      const reponse = await fetch(URL_ABONNEMENTS, { cache: "no-store" });
      const corps = await reponse.json().catch(() => null);
      if (!reponse.ok) throw erreurDeReponse(reponse, corps);
      const lecture = lireCouverture(corps);
      if ("erreur" in lecture) throw new ErreurApi(lecture.erreur);
      setCouverture(lecture.couverture);
    } finally {
      setChargement(false);
    }
  }, []);

  /**
   * Un echec vide l'ecran, il ne le laisse pas tel quel.
   *
   * Garder la derniere couverture sous le nez ferait croire qu'elle est encore
   * exacte, et cette page porte une accusation — une formule sans couverture,
   * une prestation sans formule. La laisser affichee apres une panne en
   * confirmerait une accusation qui n'est plus verifiee.
   */
  const signaler = useCallback((erreur: unknown) => {
    const texte = raisonDe(erreur);
    setCouverture(null);
    setPanne(texte);
    ajouter("rouge", texte, lienSiSessionExpiree(texte));
  }, [ajouter]);

  useEffect(() => {
    void charger().catch(signaler);
  }, [charger, signaler]);

  /**
   * Relecture annoncee, pour un clic. Meme chemin que le premier chargement,
   * et le meme gestionnaire d'echec — trois copies de ces six lignes seraient
   * trois endroits ou oublier de vider l'ecran apres une panne.
   */
  const relire = useCallback(() => {
    setChargement(true);
    setPanne(null);
    void charger().catch(signaler);
  }, [charger, signaler]);

  const totaux = useMemo(() => {
    if (!couverture) return null;
    const abonnements = couverture.formules.reduce((somme, formule) => somme + formule.abonnements_total, 0);
    return {
      formules: couverture.formules.length,
      actives: couverture.formules.filter((formule) => formule.active).length,
      abonnements,
      sansFormule: couverture.services_sans_formule.length,
      sansCouverture: couverture.formules.filter((formule) => formule.services_total === 0).length,
    };
  }, [couverture]);

  return (
    <PanneauConsole
      className={styles.panneau}
      titre="Ce que couvrent les formules"
      description="Les forfaits se créent et les abonnements se gèrent dans « Argent ». Cet écran répond à l’autre question, celle qui engage l’agence : quelles prestations du catalogue chaque formule promet, et qui la porte."
      actions={
        <Bouton type="button" variante="secondary" chargement={chargement} onClick={relire}>
          {chargement ? "Lecture en cours…" : "Actualiser"}
        </Bouton>
      }>
      <FileMessages messages={messages} onEffacer={retirer} />

      {chargement && !couverture ? (
        <Squelette lignes={4} colonnes={3} />
      ) : panne && !couverture ? (
        <EtatVide
          titre="La couverture des formules n’est pas lisible"
          description="Cet écran ne montre que ce que la base a renvoyé, donc il reste vide plutôt que d’afficher une liste incomplète. La file de traitement des demandes et la configuration ci-dessus sont indépendantes et continuent de fonctionner.">
          {panne === MESSAGE_SESSION_EXPIREE ? (
            <a className="button-secondary" href="/connexion">
              Se reconnecter
            </a>
          ) : null}
          <Bouton type="button" onClick={relire}>
            Réessayer
          </Bouton>
        </EtatVide>
      ) : !couverture || !totaux ? null : (
        <>
          <GrilleKpi>
            <KpiConsole
              icone="facture"
              ton="bleu"
              libelle="Formules"
              valeur={compte(totaux.formules, couverture.tronque.formules)}
              note={compter(totaux.actives, "formule active", "formules actives")}
            />
            <KpiConsole
              icone="espaces"
              ton={couverture.tronque.abonnements ? "orange" : "neutre"}
              libelle="Abonnements"
              valeur={compte(totaux.abonnements, couverture.tronque.abonnements)}
              note={couverture.tronque.abonnements ? "au-delà de la page lue" : "ce que porte la base"}
            />
            <KpiConsole
              icone="alerte"
              ton={totaux.sansFormule ? "orange" : "vert"}
              libelle="Prestations sans formule"
              valeur={couverture.tronque.prestations ? `au moins ${totaux.sansFormule}` : totaux.sansFormule}
              note={totaux.sansFormule ? "actives et payantes, vendues seules" : "tout le catalogue actif est couvert"}
            />
            <KpiConsole
              icone="check"
              ton={totaux.sansCouverture ? "orange" : "neutre"}
              libelle="Formules sans prestation"
              valeur={totaux.sansCouverture}
              note={totaux.sansCouverture ? "rien à commander avec" : "chacune promet au moins une prestation"}
            />
          </GrilleKpi>

          {couverture.formules.length === 0 ? (
            <EtatVide
              titre="Aucune formule dans la base"
              description="C’est bien une absence et non une panne : la lecture a abouti et la table des formules est vide. Les forfaits se créent dans « Argent »." />
          ) : (
            <div className={styles.formules}>
              {couverture.formules.map((formule) => {
                const servicesRendus = formule.services.slice(0, NOMS_RENDUS);
                const servicesReste = formule.services_total - servicesRendus.length;
                const rendus = formule.abonnements.slice(0, NOMS_RENDUS);
                const reste = formule.abonnements_total - rendus.length;
                return (
                  <section key={formule.id} className={styles.formule}>
                    <header className={styles.formuleEntete}>
                      <div>
                        <h3>{formule.nom}</h3>
                        <p className="muted">{formule.code}</p>
                      </div>
                      <div className="badges">
                        <Badge ton={formule.active ? "vert" : "neutre"}>{formule.active ? "Active" : "Retirée"}</Badge>
                        {formule.tarif ? <Badge ton="neutre">{formule.tarif}</Badge> : null}
                        {formule.essai_jours > 0 ? <Badge ton="bleu">Essai {formule.essai_jours} jours</Badge> : null}
                      </div>
                    </header>

                    {formule.description ? <p className={styles.description}>{formule.description}</p> : null}

                    {formule.caracteristiques.length > 0 ? (
                      <ul className={styles.caracteristiques}>
                        {formule.caracteristiques.map((ligne) => (
                          <li key={ligne}>{ligne}</li>
                        ))}
                      </ul>
                    ) : null}

                    <div className={styles.bloc}>
                      <h4>
                        Prestations couvertes{" "}
                        <span className={styles.compte}>
                          {compte(formule.services_total, couverture.tronque.prestations)}
                        </span>
                      </h4>
                      {formule.services_total === 0 ? (
                        <p className={styles.alerte}>
                          Cette formule ne couvre aucune prestation du catalogue. Un client qui s’y abonne n’aura rien
                          de couvert à commander : la formule tourne, elle facture, et le catalogue reste en dehors.
                          Rattachez-lui au moins une prestation dans l’onglet Catalogue.
                        </p>
                      ) : (
                        <>
                          <ul className={styles.services}>
                            {servicesRendus.map((service) => (
                              <li key={service.id}>
                                <span>{service.titre}</span>
                                <span className="badges">
                                  <span className="muted-badge">{service.code}</span>
                                  {service.reservee ? <span className="muted-badge">Réservée à un espace</span> : null}
                                </span>
                              </li>
                            ))}
                          </ul>
                          {servicesReste > 0 ? (
                            <p className="muted">
                              {compter(
                                servicesReste,
                                "autre prestation couverte par cette formule n’est pas listée ici",
                                "autres prestations couvertes par cette formule ne sont pas listées ici",
                              )} ; le catalogue complet est dans l’onglet Catalogue.
                            </p>
                          ) : null}
                        </>
                      )}
                    </div>

                    <div className={styles.bloc}>
                      <h4>
                        Espaces abonnés{" "}
                        <span className={styles.compte}>
                          {compte(formule.abonnements_total, couverture.tronque.abonnements)}
                        </span>
                      </h4>
                      {formule.abonnements.length === 0 ? (
                        <p className="muted">
                          Aucun espace n’est abonné à cette formule
                          {couverture.tronque.abonnements
                            ? " dans la page lue — la liste au-delà n’a pas été rendue."
                            : "."}
                        </p>
                      ) : (
                        <>
                          <ul className={styles.dossiers}>
                            {rendus.map((dossier) => (
                              <li key={dossier.tenant_id}>
                                <span className={styles.dossierNom}>
                                  {dossier.tenant_nom ?? dossier.tenant_id}
                                </span>
                                <span className="badges">
                                  <Badge ton={tonDeDossier(dossier)}>{dossier.statut_libelle}</Badge>
                                  {dossier.fin_libelle ? (
                                    <span className="muted-badge">
                                      {dossier.se_renouvelle ? "Jusqu’au" : "Se termine le"} {dossier.fin_libelle}
                                    </span>
                                  ) : null}
                                  {dossier.jours_restants !== null && dossier.actif ? (
                                    <span className="muted-badge">
                                      {dossier.jours_restants === 0
                                        ? "Dernier jour"
                                        : compter(dossier.jours_restants, "jour restant", "jours restants")}
                                    </span>
                                  ) : null}
                                </span>
                              </li>
                            ))}
                          </ul>
                          {reste > 0 ? (
                            <p className="muted">
                              {compter(
                                reste,
                                "autre dossier sur cette formule n’est pas listé ici",
                                "autres dossiers sur cette formule ne sont pas listés ici",
                              )} ; la liste complète des abonnements est dans « Argent ».
                            </p>
                          ) : null}
                        </>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {couverture.services_sans_formule.length > 0 ? (
            <div className={styles.bloc}>
              <h4>
                Prestations actives et payantes sans formule{" "}
                <span className={styles.compte}>
                  {couverture.tronque.prestations
                    ? `au moins ${couverture.services_sans_formule.length}`
                    : couverture.services_sans_formule.length}
                </span>
              </h4>
              <p className="muted">
                Elles restent commandables et payables seules, sans qu’aucune formule ne les incluse. Ce n’est pas
                une erreur tant que c’est voulu — une prestation à l’unité peut être une offre à part entière —
                mais plus aucune de ces listes ne le dira si personne ne rattache ces prestations à une formule.
              </p>
              <ul className={styles.services}>
                {couverture.services_sans_formule.map((service) => (
                  <li key={service.id}>
                    <span>{service.titre}</span>
                    <span className="badges">
                      <span className="muted-badge">{service.code}</span>
                      <span className="muted-badge">{service.prix}</span>
                      {service.reservee ? <span className="muted-badge">Réservée à un espace</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {couverture.tronque.prestations || couverture.tronque.abonnements || couverture.tronque.formules ? (
            <p className={styles.reserve}>
              Cette page est plafonnée : au-delà, les nombres ci-dessus sont des bornes et non des comptes exacts.
              Le plafond le plus souvent atteint est celui des abonnements, qui dépend du nombre de clients.
            </p>
          ) : null}
        </>
      )}
    </PanneauConsole>
  );
}