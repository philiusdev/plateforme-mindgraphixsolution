import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Champ,
  EtatVide,
  Progression,
  Puce,
  Separateur,
  Spinner,
  Squelette,
  Timeline,
  type EntreeTimeline,
} from "@/components/ui";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
} from "@/lib/admin-session-idle";
import {
  estAdministrateurPlateforme,
  roleAdministrationPlateforme,
} from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { creerClientServeur } from "@/lib/supabase/server";
import {
  COULEURS,
  DIMENSIONS_CARTES,
  ESPACEMENTS,
  OMBRES,
  ORDRE_GROUPES_COULEURS,
  RAYONS,
  TYPOGRAPHIE,
} from "./jetons";
import {
  DemoChampFocus,
  DemoInterrupteur,
  DemoListeDeroulante,
  DemoOnglets,
  DemoPagination,
  DemoPuces,
  DemoToasts,
} from "./demos";
import styles from "./design-system.module.css";

export const metadata: Metadata = {
  title: "Design system · Centre de contrôle",
  // La console n'est deja pas indexee (voir app/layout.tsx) ; cette page
  // interne ajoute la meme mention.
  robots: { index: false, follow: false },
};

type VerdictAcces = "connexion" | "refuse" | "ok";

/**
 * Meme porte que la page d'accueil de la console (`app/page.tsx`), renforcee
 * d'un niveau : la reference visuelle est reservee au proprietaire.
 *
 * `platform_admins.manage` n'est accordee qu'au role `owner`
 * (`PERMISSIONS_PAR_ROLE` dans lib/permissions-administration.ts) : la page
 * suit donc la meme regle exclusivement proprietaire que les routes de
 * gestion du registre des administrateurs.
 */
async function verdictAcces(): Promise<VerdictAcces> {
  const cookieStore = await cookies();
  if (!cookieStore.getAll().length) return "connexion";

  // Le client serveur lit les memes cookies que `/api/admin`, donc l'ecran et
  // l'API ne peuvent pas diverger sur l'identite reellement connectee.
  const supabase = await creerClientServeur();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email) return "connexion";

  const email = data.user.email.trim().toLowerCase();
  // Seule source de droits : le registre `public.platform_admins`.
  const autorise = await estAdministrateurPlateforme(supabase, email);
  if (!autorise) return "connexion";

  // Meme echeance d'inactivite que la garde des routes.
  if (!activiteRecente(cookieStore.get(NOM_COOKIE_ACTIVITE)?.value, email)) return "connexion";

  const role = await roleAdministrationPlateforme(supabase, email);
  if (!role || !roleAutorisePermission(role, "platform_admins.manage")) return "refuse";
  return "ok";
}

const ENTREES_TIMELINE: EntreeTimeline[] = [
  {
    id: "deploiement",
    titre: "Déploiement réussi sur la production",
    date: "2026-11-14T09:12:00+01:00",
    ton: "vert",
    description: "Boutique nord — version 218, mise en service en 42 s.",
  },
  {
    id: "sonde",
    titre: "Sonde en échec, relancée automatiquement",
    date: "2026-11-13T17:40:00+01:00",
    ton: "orange",
    description: "HTTP 502 sur /health, deuxième tentative conforme.",
  },
  {
    id: "identifiants",
    titre: "Échec du renouvellement des identifiants",
    date: "2026-11-12T11:05:00+01:00",
    ton: "rouge",
    description: "Intervention manuelle requise sur la clé API du site.",
  },
  {
    id: "note",
    titre: "Vérification manuelle planifiée",
    date: "2026-11-10T14:00:00+01:00",
    ton: "bleu",
    description: "Contrôle des journaux d'accès avant la mise en avant.",
  },
];

const PANGAM = "Portez ce vieux whisky au juge blond qui fume.";

export default async function DesignSystemPage() {
  const verdict = await verdictAcces();
  if (verdict === "connexion") redirect("/connexion");

  if (verdict === "refuse") {
    return (
      <main className="dashboard" id="contenu" role="main">
        <section className="panneau panneau--seule">
          <div className="panel-contenu" style={{ textAlign: "center", padding: "48px 20px" }}>
            <p className="eyebrow">ERREUR 403</p>
            <h1>Réservée au propriétaire de la plateforme</h1>
            <p className="muted" style={{ maxWidth: 480, margin: "0 auto 20px" }}>
              La référence visuelle du centre de contrôle n’est ouverte qu’au rôle « owner »
              (permission <code>platform_admins.manage</code>). Contactez le propriétaire si vous
              pensez avoir besoin de cet écran.
            </p>
            <div className="actions" style={{ justifyContent: "center" }}>
              <Link className="ui-bouton" href="/">
                Retour au centre de contrôle
              </Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page} id="contenu">
      <header className={styles.entete}>
        <p className="eyebrow">Référence interne · réservée au propriétaire</p>
        <h1 className={styles.titre}>Design system MGS</h1>
        <p className={styles.legende}>
          Toutes les vues de la console consomment les mêmes jetons, définis dans{" "}
          <code>app/globals.css</code> (<code>:root</code> et <code>[data-theme=&quot;light&quot;]</code>) et{" "}
          <code>components/ui/tokens.css</code>. Les valeurs affichées ici sont recopiées de ces
          fichiers dans <code>app/design-system/jetons.ts</code> : toute évolution du CSS doit être
          reportée dans ce tableau. Aucun jeton n’est inventé et cette page n’écrit rien.
        </p>
      </header>

      <div className={styles.layout}>
        <nav className={styles.sommaire} aria-label="Sommaire">
          <p className={styles.sommaireTitre}>Sommaire</p>
          <p className={styles.sommaireGroupe}>Jetons</p>
          <a href="#couleurs">Couleurs</a>
          <a href="#espacement">Espacement, rayons et ombres</a>
          <a href="#typographie">Typographie</a>
          <p className={styles.sommaireGroupe}>Composants</p>
          <a href="#boutons">Boutons</a>
          <a href="#badges">Badges</a>
          <a href="#cartes">Cartes</a>
          <a href="#champs">Champs texte</a>
          <a href="#liste-deroulante">Liste déroulante</a>
          <a href="#interrupteur">Interrupteur</a>
          <a href="#onglets">Onglets</a>
          <a href="#pagination">Pagination</a>
          <a href="#etats-vides">États vides</a>
          <a href="#squelettes">Squelettes</a>
          <a href="#toasts">Toasts</a>
          <a href="#progression">Progression</a>
          <a href="#timeline">Timeline</a>
          <a href="#divers">Divers</a>
        </nav>

        <div className={styles.sections}>
          {/* ------------------------------------------------ Couleurs */}
          <section className={styles.section} id="couleurs" aria-labelledby="titre-couleurs">
            <h2 id="titre-couleurs">Couleurs</h2>
            <p className={styles.sectionRef}>
              app/globals.css · :root · [data-theme=&quot;light&quot;] — recopié dans app/design-system/jetons.ts
            </p>
            <p className="muted">
              Les échantillons sont rendus avec <code>var(--token)</code> : ils suivent le thème
              actif de votre poste. Les colonnes Sombre et Clair portent les valeurs effectives
              recopiées. Quand le thème clair ne redéfinit pas un jeton, il hérite de{" "}
              <code>:root</code>.
            </p>
            {ORDRE_GROUPES_COULEURS.map((groupe) => (
              <div key={groupe}>
                <h3 className={styles.sousTitre}>{groupe}</h3>
                <div className="table-wrap">
                  <table className={styles.tableauJetons}>
                    <thead>
                      <tr>
                        <th scope="col">Jeton</th>
                        <th scope="col">Échantillon</th>
                        <th scope="col">Sombre</th>
                        <th scope="col">Clair</th>
                        <th scope="col">Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {COULEURS.filter((jeton) => jeton.groupe === groupe).map((jeton) => (
                        <tr key={jeton.nom}>
                          <td>
                            <code>--{jeton.nom}</code>
                          </td>
                          <td>
                            {jeton.anneau ? (
                              <span className={styles.nuanceAnneau} role="img" aria-label={`Anneau --${jeton.nom}`} />
                            ) : (
                              <span
                                className={styles.nuance}
                                style={{ background: `var(--${jeton.nom})` }}
                                role="img"
                                aria-label={`Aperçu --${jeton.nom}`}
                              />
                            )}
                          </td>
                          <td>
                            <code>{jeton.sombre}</code>
                          </td>
                          <td>
                            <code>{jeton.clair ?? "hérité"}</code>
                          </td>
                          <td className="muted">{jeton.note ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </section>

          {/* ------------------------------- Espacement, rayons et ombres */}
          <section className={styles.section} id="espacement" aria-labelledby="titre-espacement">
            <h2 id="titre-espacement">Espacement, rayons et ombres</h2>
            <p className={styles.sectionRef}>app/globals.css · components/ui/tokens.css</p>
            <p className="muted">
              L’échelle d’espacement suit les pas 4 / 8 / 12 / 16 / 24 / 32 / 48. Les jetons marqués
              d’un astérisque existent aussi sous la forme <code>--ui-space-N</code> dans{" "}
              <code>components/ui/tokens.css</code>, avec les mêmes valeurs.
            </p>

            <h3 className={styles.sousTitre}>Échelle 4 / 8</h3>
            <div className="table-wrap">
              <table className={styles.tableauMetrics}>
                <thead>
                  <tr>
                    <th scope="col">Jeton</th>
                    <th scope="col">Valeur</th>
                    <th scope="col">Piste (1 px = 1 px)</th>
                    <th scope="col">Usage</th>
                  </tr>
                </thead>
                <tbody>
                  {ESPACEMENTS.map((jeton) => (
                    <tr key={jeton.nom}>
                      <td>
                        <code>--{jeton.nom}{jeton.doublonUi ? " *" : ""}</code>
                      </td>
                      <td>
                        <code>{jeton.valeur}</code>
                      </td>
                      <td>
                        {jeton.valeur.endsWith("px") ? (
                          <span className={styles.pisteEspace} aria-hidden="true">
                            <span className={styles.barreEspace} style={{ width: jeton.valeur }} />
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="muted">{jeton.usage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className={styles.sousTitre}>Rayons</h3>
            <div className="table-wrap">
              <table className={styles.tableauMetrics}>
                <thead>
                  <tr>
                    <th scope="col">Jeton</th>
                    <th scope="col">Valeur</th>
                    <th scope="col">Aperçu</th>
                    <th scope="col">Usage</th>
                  </tr>
                </thead>
                <tbody>
                  {RAYONS.map((jeton) => (
                    <tr key={jeton.nom}>
                      <td>
                        <code>--{jeton.nom}</code>
                      </td>
                      <td>
                        <code>{jeton.valeur}</code>
                      </td>
                      <td>
                        <span
                          className={styles.demoRayon}
                          style={{ borderRadius: `var(--${jeton.nom})` }}
                          aria-hidden="true">
                          {jeton.valeur}
                        </span>
                      </td>
                      <td className="muted">{jeton.usage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className={styles.sousTitre}>Dimensions des cartes</h3>
            <div className="table-wrap">
              <table className={styles.tableauMetrics}>
                <thead>
                  <tr>
                    <th scope="col">Jeton</th>
                    <th scope="col">Valeur</th>
                    <th scope="col">Usage</th>
                  </tr>
                </thead>
                <tbody>
                  {DIMENSIONS_CARTES.map((jeton) => (
                    <tr key={jeton.nom}>
                      <td>
                        <code>--{jeton.nom}</code>
                      </td>
                      <td>
                        <code>{jeton.valeur}</code>
                      </td>
                      <td className="muted">{jeton.usage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className={styles.sousTitre}>Ombres et mouvement</h3>
            <div className="table-wrap">
              <table className={styles.tableauJetons}>
                <thead>
                  <tr>
                    <th scope="col">Jeton</th>
                    <th scope="col">Aperçu</th>
                    <th scope="col">Sombre</th>
                    <th scope="col">Clair</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {OMBRES.map((jeton) => (
                    <tr key={jeton.nom}>
                      <td>
                        <code>--{jeton.nom}</code>
                      </td>
                      <td>
                        {/ombre|lueur|glow/.test(jeton.nom) ? (
                          <span
                            className={styles.apercuOmbre}
                            style={{ boxShadow: `var(--${jeton.nom})` }}
                            role="img"
                            aria-label={`Aperçu --${jeton.nom}`}
                          />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <code>{jeton.sombre}</code>
                      </td>
                      <td>
                        <code>{jeton.clair ?? "hérité"}</code>
                      </td>
                      <td className="muted">{jeton.note ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ---------------------------------------------------- Typo */}
          <section className={styles.section} id="typographie" aria-labelledby="titre-typographie">
            <h2 id="titre-typographie">Typographie</h2>
            <p className={styles.sectionRef}>components/ui/tokens.css · app/globals.css</p>
            <p className="muted">
              Montserrat porte l’interface, Bodoni Moda les affichages, Geist Mono les valeurs techniques
              (<code>--font-sans</code>, <code>--font-mono</code>). L’échelle est fixe : huit pas,
              jamais de taille libre. Corps de texte par défaut à 14 px, interligne 1.55.
            </p>
            <div className="table-wrap">
              <table className={styles.tableauMetrics}>
                <thead>
                  <tr>
                    <th scope="col">Jeton</th>
                    <th scope="col">Taille</th>
                    <th scope="col">Emploi</th>
                  </tr>
                </thead>
                <tbody>
                  {TYPOGRAPHIE.map((jeton) => (
                    <tr key={jeton.nom}>
                      <td>
                        <code>--{jeton.nom}</code>
                      </td>
                      <td>
                        <code>{jeton.taille}</code>
                      </td>
                      <td className="muted">{jeton.usage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className={styles.sousTitre}>Échantillons</h3>
            <div className={styles.scene}>
              <div className={styles.specimen}>
                <span className={styles.specimenNom}>--ui-text-small · 12px</span>
                <span style={{ fontSize: "var(--ui-text-small)" }}>{PANGAM}</span>
              </div>
              <div className={styles.specimen}>
                <span className={styles.specimenNom}>--ui-text-body · 14px</span>
                <span style={{ fontSize: "var(--ui-text-body)" }}>{PANGAM}</span>
              </div>
              <div className={styles.specimen}>
                <span className={styles.specimenNom}>--ui-text-section-heading · 20px</span>
                <span style={{ fontSize: "var(--ui-text-section-heading)", fontWeight: 600 }}>{PANGAM}</span>
              </div>
              <div className={styles.specimen}>
                <span className={styles.specimenNom}>--ui-text-page-heading · 24px</span>
                <span style={{ fontSize: "var(--ui-text-page-heading)", fontWeight: 600, letterSpacing: "-0.02em" }}>{PANGAM}</span>
              </div>
            </div>

            <h3 className={styles.sousTitre}>Graisses</h3>
            <div className={styles.scene}>
              {[
                { graisse: 400, libelle: "400 — régulier" },
                { graisse: 500, libelle: "500 — moyen" },
                { graisse: 600, libelle: "600 — demi-gras" },
                { graisse: 700, libelle: "700 — gras" },
              ].map(({ graisse, libelle }) => (
                <div className={styles.specimen} key={graisse}>
                  <span className={styles.specimenNom}>{libelle}</span>
                  <span style={{ fontSize: "var(--ui-text-emphasis)", fontWeight: graisse }}>{PANGAM}</span>
                </div>
              ))}
            </div>
          </section>

          {/* -------------------------------------------------- Boutons */}
          <section className={styles.section} id="boutons" aria-labelledby="titre-boutons">
            <h2 id="titre-boutons">Boutons</h2>
            <p className={styles.sectionRef}>components/ui/bouton.tsx</p>
            <p className="muted">
              Une seule primitive, cinq variantes. <code>principal</code> porte l’action attendue de
              l’écran ; <code>secondaire</code> l’action voisine ; <code>danger</code> une action
              destructrice confirmée ; <code>fantome</code> une action discrète dans un groupe ;{" "}
              <code>texte</code> un lien d’action. <code>chargement</code> remplace l’icône par un
              indicateur et interdit l’activation.
            </p>
            <div className={styles.scene}>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>principal</span>
                <Bouton>Enregistrer le rapport</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>secondaire</span>
                <Bouton variante="secondary">Exporter</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>danger</span>
                <Bouton variante="danger">Supprimer la clé</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>fantome</span>
                <Bouton variante="ghost">Annuler</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>texte</span>
                <Bouton variante="text">Voir le journal</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>désactivé</span>
                <Bouton desactive>Indisponible</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>désactivé danger</span>
                <Bouton variante="danger" desactive>
                  Supprimer
                </Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>chargement</span>
                <Bouton chargement>Enregistrement…</Bouton>
              </div>
            </div>
            <div className={styles.scene}>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>taille small</span>
                <Bouton taille="small">Appliquer</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>taille default</span>
                <Bouton>Appliquer</Bouton>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>taille large</span>
                <Bouton taille="large">Déployer le site</Bouton>
              </div>
            </div>
          </section>

          {/* ---------------------------------------------------- Badges */}
          <section className={styles.section} id="badges" aria-labelledby="titre-badges">
            <h2 id="titre-badges">Badges</h2>
            <p className={styles.sectionRef}>components/ui/badge.tsx</p>
            <p className="muted">
              Pastille de statut à tonalité MGS. Un badge porte toujours un libellé lisible : la
              couleur accompagne le texte, elle ne le remplace jamais.
            </p>
            <div className={styles.scene}>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>neutre</span>
                <Badge ton="neutre">Brouillon</Badge>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>vert</span>
                <Badge ton="vert">En ligne</Badge>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>orange</span>
                <Badge ton="orange">En attente</Badge>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>rouge</span>
                <Badge ton="rouge">En échec</Badge>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>bleu</span>
                <Badge ton="bleu">Information</Badge>
              </div>
            </div>
          </section>

          {/* ---------------------------------------------------- Cartes */}
          <section className={styles.section} id="cartes" aria-labelledby="titre-cartes">
            <h2 id="titre-cartes">Cartes</h2>
            <p className={styles.sectionRef}>components/ui/carte.tsx</p>
            <p className="muted">
              Conteneur neutre : en-tête optionnelle avec titre et action, corps libre. Le fond des
              cartes est un cran au-dessus de la surface (<code>--carte</code>), la séparation se
              fait par le filet <code>--carte-border</code> et l’ombre <code>--carte-ombre</code>.
            </p>
            <div className={styles.sceneCartes}>
              <Carte titre="Sites en échec" action={<Bouton variante="text">Tout voir</Bouton>}>
                <p className="muted">2 sites ne répondent pas aux sondes depuis 10 minutes.</p>
                <div className="actions">
                  <Bouton taille="small">Relancer les sondes</Bouton>
                </div>
              </Carte>
              <Carte>
                <p className="muted">Carte sans en-tête : corps seul, pour un contenu qui se suffit à lui-même.</p>
              </Carte>
            </div>
          </section>

          {/* ---------------------------------------------------- Champs */}
          <section className={styles.section} id="champs" aria-labelledby="titre-champs">
            <h2 id="titre-champs">Champs texte</h2>
            <p className={styles.sectionRef}>components/ui/champ.tsx</p>
            <p className="muted">
              <code>Champ</code> associe un libellé en capitales, une aide, et une erreur qui
              remplace l’aide. Le contrôle enfant porte l’apparence console (filet, fond{" "}
              <code>--surface-2</code>, focus en accent) ; en état d’erreur, la bordure passe en{" "}
              <code>--danger</code> et le message se lit sous le champ.
            </p>
            <div className={styles.scene}>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>normal + aide</span>
                <Champ libelle="Adresse email" aide="Adresse du compte plateforme">
                  <input className={styles.champConsole} type="email" placeholder="vous@agence.fr" />
                </Champ>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>focus</span>
                <DemoChampFocus />
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>erreur</span>
                <Champ libelle="Code personnel" erreur="Le code doit comporter 6 chiffres">
                  <input
                    className={`${styles.champConsole} ${styles.champInvalide}`}
                    defaultValue="12ab"
                    aria-invalid="true"
                  />
                </Champ>
              </div>
              <div className={styles.variante}>
                <span className={styles.varianteNom}>désactivé</span>
                <Champ libelle="Identifiant client" aide="Renseigné automatiquement">
                  <input className={styles.champConsole} defaultValue="C48291" disabled />
                </Champ>
              </div>
            </div>
          </section>

          {/* ------------------------------------------- Liste deroulante */}
          <section
            className={styles.section}
            id="liste-deroulante"
            aria-labelledby="titre-liste-deroulante">
            <h2 id="titre-liste-deroulante">Liste déroulante</h2>
            <p className={styles.sectionRef}>components/ui/liste-deroulante.tsx</p>
            <p className="muted">
              Composant contrôlé : <code>valeur</code> et <code>onChange</code> sont obligatoires.
              Le libellé est associé au <code>&lt;select&gt;</code> par l’élément englobant.
            </p>
            <div className={styles.scene}>
              <DemoListeDeroulante />
            </div>
          </section>

          {/* ------------------------------------------------ Interrupteur */}
          <section
            className={styles.section}
            id="interrupteur"
            aria-labelledby="titre-interrupteur">
            <h2 id="titre-interrupteur">Interrupteur</h2>
            <p className={styles.sectionRef}>components/ui/interrupteur.tsx</p>
            <p className="muted">
              Case à cocher de la console : un bouton <code>role=&quot;switch&quot;</code> avec{" "}
              <code>aria-checked</code>, dont le libellé est lu par lecteur d’écran. L’état actif se
              lit dans le curseur et dans la position, pas seulement dans la couleur.
            </p>
            <div className={styles.scene}>
              <DemoInterrupteur />
            </div>
          </section>

          {/* ----------------------------------------------------- Onglets */}
          <section className={styles.section} id="onglets" aria-labelledby="titre-onglets">
            <h2 id="titre-onglets">Onglets</h2>
            <p className={styles.sectionRef}>components/ui/tabs.tsx</p>
            <p className="muted">
              Liste <code>role=&quot;tablist&quot;</code> avec navigation clavier (flèches, Home,
              End). L’onglet actif porte <code>aria-selected</code> et un filet accent sous le
              libellé ; le panneau est annoncé par <code>role=&quot;tabpanel&quot;</code>.
            </p>
            <div className={styles.scene}>
              <DemoOnglets />
            </div>
          </section>

          {/* ------------------------------------------------- Pagination */}
          <section className={styles.section} id="pagination" aria-labelledby="titre-pagination">
            <h2 id="titre-pagination">Pagination</h2>
            <p className={styles.sectionRef}>components/ui/pagination.tsx</p>
            <p className="muted">
              Fenêtre glissante autour de la page courante, résumé annoncé par{" "}
              <code>role=&quot;status&quot;</code>, accès direct dès que les numéros ne tiennent
              plus à l’écran. La taille de page est pilotable si <code>onTaille</code> est fourni.
            </p>
            <div className={styles.scene}>
              <DemoPagination />
            </div>
          </section>

          {/* ------------------------------------------------- Etats vides */}
          <section className={styles.section} id="etats-vides" aria-labelledby="titre-etats-vides">
            <h2 id="titre-etats-vides">États vides</h2>
            <p className={styles.sectionRef}>components/ui/etat-vide.tsx</p>
            <p className="muted">
              L’absence est nommée : un titre dit ce qui manque, une description précise, et un
              enfant apporte l’action qui résout l’absence.
            </p>
            <div className={styles.scene}>
              <EtatVide
                titre="Aucun site en échec"
                description="Tous les sites répondent aux sondes depuis la dernière vérification.">
                <Bouton variante="secondary">Relancer les sondes</Bouton>
              </EtatVide>
              <EtatVide
                titre="Aucun résultat pour « nord »"
                description="Modifiez la recherche ou réinitialisez les filtres.">
                <Bouton variante="ghost">Effacer les filtres</Bouton>
              </EtatVide>
            </div>
          </section>

          {/* ------------------------------------------------- Squelettes */}
          <section className={styles.section} id="squelettes" aria-labelledby="titre-squelettes">
            <h2 id="titre-squelettes">Squelettes</h2>
            <p className={styles.sectionRef}>components/ui/squelette.tsx</p>
            <p className="muted">
              Chargement en cours : la grille reprend le nombre de lignes et de colonnes attendu, et
              un texte réservé aux lecteurs d’écran annonce le chargement (<code>aria-busy</code>).
            </p>
            <div className={styles.scene}>
              <div style={{ width: "100%", maxWidth: 560 }}>
                <Squelette lignes={4} colonnes={4} titre="Chargement du tableau" />
              </div>
            </div>
          </section>

          {/* ------------------------------------------------------ Toasts */}
          <section className={styles.section} id="toasts" aria-labelledby="titre-toasts">
            <h2 id="titre-toasts">Toasts</h2>
            <p className={styles.sectionRef}>
              components/ui/bandeau.tsx · components/ui/toast-provider.tsx
            </p>
            <p className="muted">
              File de messages en bas à droite. Un message qu’on peut rater disparaît ; un message
              d’erreur reste jusqu’à ce que quelqu’un le lise. Trois durées : 4 s (neutre, vert,
              bleu), 6 s (orange), jamais (rouge, <code>role=&quot;alert&quot;</code>).
            </p>
            <div className="table-wrap">
              <table className={styles.tableauMetrics}>
                <thead>
                  <tr>
                    <th scope="col">Ton</th>
                    <th scope="col">Rôle ARIA</th>
                    <th scope="col">Durée</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td><code>neutre</code></td><td>status</td><td>4 s</td></tr>
                  <tr><td><code>vert</code></td><td>status</td><td>4 s</td></tr>
                  <tr><td><code>bleu</code></td><td>status</td><td>4 s</td></tr>
                  <tr><td><code>orange</code></td><td>status</td><td>6 s</td></tr>
                  <tr><td><code>rouge</code></td><td>alert</td><td>reste affiché</td></tr>
                </tbody>
              </table>
            </div>
            <div className={styles.scene}>
              <DemoToasts />
            </div>
          </section>

          {/* ------------------------------------------------- Progression */}
          <section className={styles.section} id="progression" aria-labelledby="titre-progression">
            <h2 id="titre-progression">Progression</h2>
            <p className={styles.sectionRef}>components/ui/progression.tsx</p>
            <p className="muted">
              Barre <code>role=&quot;progressbar&quot;</code> avec libellé pour lecteur d’écran. La
              valeur pince entre 0 et le maximum.
            </p>
            <div className={styles.scene}>
              {[
                { valeur: 0, libelle: "0 %" },
                { valeur: 34, libelle: "34 %" },
                { valeur: 72, libelle: "72 %" },
                { valeur: 100, libelle: "100 %" },
              ].map(({ valeur, libelle }) => (
                <div className={styles.variante} key={valeur}>
                  <span className={styles.varianteNom}>{libelle}</span>
                  <div style={{ width: 220 }}>
                    <Progression valeur={valeur} libelle={`Progression ${libelle}`} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* ---------------------------------------------------- Timeline */}
          <section className={styles.section} id="timeline" aria-labelledby="titre-timeline">
            <h2 id="titre-timeline">Timeline</h2>
            <p className={styles.sectionRef}>components/ui/timeline.tsx</p>
            <p className="muted">
              Journal vertical d’événements, marqueur coloré selon le ton. Les dates sont formatées
              en français (<code>fr-FR</code>, date et heure).
            </p>
            <div className={styles.scene}>
              <Timeline items={ENTREES_TIMELINE} label="Historique du site boutique-nord" />
            </div>
          </section>

          {/* ------------------------------------------------------ Divers */}
          <section className={styles.section} id="divers" aria-labelledby="titre-divers">
            <h2 id="titre-divers">Divers</h2>
            <p className={styles.sectionRef}>
              components/ui/alerte.tsx · components/ui/puce.tsx · components/ui/separateur.tsx ·
              components/ui/spinner.tsx
            </p>

            <h3 className={styles.sousTitre}>Alertes</h3>
            <div className={styles.scene}>
              <Alerte ton="neutre" titre="Note">
                Message d’information général.
              </Alerte>
              <Alerte ton="vert" titre="Succès">
                L’opération s’est déroulée normalement.
              </Alerte>
              <Alerte ton="orange" titre="Attention">
                Une vérification est nécessaire.
              </Alerte>
              <Alerte ton="rouge" titre="Échec">
                L’opération n’a pas abouti.
              </Alerte>
              <Alerte ton="bleu" titre="Information">
                Une information utile au contexte.
              </Alerte>
            </div>

            <h3 className={styles.sousTitre}>Puces</h3>
            <div className={styles.scene}>
              <Puce libelle="Lecture seule" />
              <DemoPuces />
            </div>

            <h3 className={styles.sousTitre}>Séparateur</h3>
            <div className={styles.scene} style={{ flexDirection: "column", alignItems: "stretch" }}>
              <Separateur />
              <Separateur libelle="Section suivante" />
            </div>

            <h3 className={styles.sousTitre}>Spinners</h3>
            <div className={styles.scene}>
              {[
                { taille: 16, libelle: "16 px" },
                { taille: 24, libelle: "24 px" },
                { taille: 32, libelle: "32 px" },
              ].map(({ taille, libelle }) => (
                <div className={styles.variante} key={taille}>
                  <span className={styles.varianteNom}>{libelle}</span>
                  <Spinner taille={taille} libelle="Chargement" />
                </div>
              ))}
            </div>
          </section>

          <p className="muted">
            Cette page ne lit ni n’écrit aucune donnée métier. Pour modifier un jeton, éditez{" "}
            <code>app/globals.css</code> (ou <code>components/ui/tokens.css</code>), puis reportez la
            valeur dans <code>app/design-system/jetons.ts</code> — le test{" "}
            <code>tests/design-system-page.test.mjs</code> échoue si les deux divergent.
          </p>
        </div>
      </div>
    </main>
  );
}
