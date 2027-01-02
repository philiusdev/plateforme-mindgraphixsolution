"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useToast, toast } from "@/components/ui/v2/toast";
import { PageShell } from "@/components/admin/layout";
import { type UtilisateurPlateforme } from "@/lib/platform-admin-auth-client";
import {
  IconeMaison,
  IconeTableau,
  IconeUtilisateurs,
  IconeEtoile,
  IconeFacture,
  IconeBouclier,
  IconeCode,
  IconeParametres,
  IconeCle,
  IconeAide,
  IconeDocumentation,
  IconeSupport,
  IconeCloche,
  IconePlus,
  IconeActualiser,
} from "@/components/admin/console-ui";
import {
  type Tab,
  TABS,
  ongletsPrimaires,
  famillesVisibles,
  FAMILLES_NAVIGATION,
  type Dashboard,
  type Section,
  SECTIONS_PAR_ONGLET,
  TOUTES_SECTIONS,
  PERMISSION_PAR_ONGLET,
  FILTRES_SITES_DEFAUT,
  FILTRES_ESPACES_DEFAUT,
  FILTRES_DEMANDES_DEFAUT,
  type EtatFacturation,
} from "@/components/admin/contrat";
import { demanderSections, bornerPage } from "@/components/admin/donnees";
import { ongletsVisibles } from "@/components/admin/navigation-onglets";
import { raisonDepuisErreur } from "@/components/admin/raison-erreur";
import { patcherFiltres } from "@/components/admin/etats";
import { useEnLigne } from "@/components/admin/reseau";
import { lireEtatVueSites, ecrireEtatVueSites } from "@/components/admin/etat-vue";
import { type FiltresDevis, type FiltresTickets } from "@/components/admin/contrat";
import { EmptyState } from "@/components/admin";

const chargementPanneau = () => (
  <div className="panneau-chargement" role="status" aria-live="polite">
    <div className="spinner" aria-hidden="true" />
    <span>Chargement du panneau…</span>
  </div>
);

// Panneau placeholder pour onglets non encore implémentés
function PanneauPlaceholder({ titre, description }: { titre: string; description: string }) {
  return (
    <EmptyState
      variant="default"
      titre={titre}
      description={description}
      taille="lg"
    />
  );
}

// Import dynamique des panneaux existants (code-splitting)
const PanneauResumeExecutif = dynamic(
  () => import("@/components/admin/panels/executive-panel").then((m) => m.ExecutivePanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauSites = dynamic(
  () => import("@/components/admin/panels/sites-panel").then((m) => m.SitesPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauClients = dynamic(
  () => import("@/components/admin/panels/clients-panel").then((m) => m.ClientsPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauFacturation = dynamic(
  () => import("@/components/admin/panels/billing-panel").then((m) => m.BillingPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauDemandes = dynamic(
  () => import("@/components/admin/panels/requests-panel").then((m) => m.RequestsPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauSecurite = dynamic(
  () => import("@/components/admin/panels/security-panel").then((m) => m.SecurityPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauDeveloppement = dynamic(
  () => import("@/components/admin/panels/development-panel").then((m) => m.DevelopmentPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauAgenceConfig = dynamic(
  () => import("@/components/admin/panels/agency-config-panel").then((m) => m.AgencyConfigPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauRegistreAdmins = dynamic(
  () => import("@/components/admin/panels/admin-registry-panel").then((m) => m.AdminRegistryPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauRealisations = dynamic(
  () => import("@/components/admin/panels/realisations-panel").then((m) => m.RealisationsPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauPropositions = dynamic(
  () => import("@/components/admin/panels/propositions-panel").then((m) => m.PropositionsPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauAnnonces = dynamic(
  () => import("@/components/admin/panels/announcements-panel").then((m) => m.AnnouncementsPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauVitrine = dynamic(
  () => import("@/components/admin/panels/vitrine-panel").then((m) => m.VitrinePanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauActiviteClients = dynamic(
  () => import("@/components/admin/panels/client-activity-panel").then((m) => m.ClientActivityPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauJournal = dynamic(
  () => import("@/components/admin/panels/journal-panel").then((m) => m.JournalPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauGuide = dynamic(
  () => import("@/components/admin/panels/guide-panel").then((m) => m.GuidePanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauResume = dynamic(
  () => import("@/components/admin/panels/resume-panel").then((m) => m.ResumePanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauAdmins = dynamic(
  () => import("@/components/admin/panels/admins-panel").then((m) => m.AdminsPanel),
  { ssr: false, loading: chargementPanneau },
);
const PanneauCommerce = dynamic(
  () => import("@/components/admin/panels/commerce-panel").then((m) => m.CommercePanel),
  { ssr: false, loading: chargementPanneau },
);

// Mapping des panneaux par onglet
const PANNEAU_PAR_ONGLET: Record<Tab, React.ComponentType<{ relecture?: number; [key: string]: unknown }>> = {
  home: PanneauResumeExecutif,
  sites: PanneauSites,
  clients: PanneauClients,
  billing: PanneauFacturation,
  support: PanneauDemandes,
  security: PanneauSecurite,
  development: PanneauDeveloppement,
  agency: PanneauAgenceConfig,
  registre: PanneauRegistreAdmins,
  realisations: PanneauRealisations,
  propositions: PanneauPropositions,
  announcements: PanneauAnnonces,
  vitrine: PanneauVitrine,
  client_activity: PanneauActiviteClients,
  journal: PanneauJournal,
  guide: PanneauGuide,
  resume: PanneauResume,
  admins: PanneauAdmins,
  commerce: PanneauCommerce,
};

const ICONE_PAR_ONGLET: Record<Tab, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
  home: IconeMaison,
  sites: IconeTableau,
  clients: IconeUtilisateurs,
  billing: IconeFacture,
  support: IconeSupport,
  security: IconeBouclier,
  development: IconeCode,
  agency: IconeParametres,
  registre: IconeCle,
  realisations: IconeEtoile,
  propositions: IconeDocumentation,
  announcements: IconeCloche,
  vitrine: IconeEtoile,
  client_activity: IconeUtilisateurs,
  journal: IconeDocumentation,
  guide: IconeAide,
  resume: IconeMaison,
  admins: IconeUtilisateurs,
  commerce: IconePlus,
};

interface OngletNav {
  id: Tab;
  label: string;
  icone: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  famille?: string;
}

export function DashboardRouter({ debutSessionMs }: { debutSessionMs?: number | null }) {
  const router = useRouter();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [charge, setCharge] = useState(true);
  const [expiree, setExpiree] = useState(false);
  const [derniereActiviteMs, setDerniereActiviteMs] = useState<number | null>(null);
  const [erreurInitiale, setErreurInitiale] = useState<string | null>(null);
  const [relectureSecurite, setRelectureSecurite] = useState(0);
  const [relecturePanneau, setRelecturePanneau] = useState(0);
  const [tab, setTab] = useState<Tab>(() =>
    typeof window !== "undefined" ? (window.location.hash.slice(1) as Tab) || "home" : "home"
  );
  const [rafraichit, setRafraichit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [autoActif, setAutoActif] = useState(false);
  const [intervalleAuto, setIntervalleAuto] = useState(60);
  const [sonActif, setSonActif] = useState(false);
  const [latenceMs, setLatenceMs] = useState<number | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [densite, setDensite] = useState<"confort" | "compact">("confort");
  const [navigationRepliee, setNavigationRepliee] = useState(false);
  const [notificationsNonLues, setNotificationsNonLues] = useState(0);
  const [lues, setLues] = useState<Set<Section>>(new Set());
  const [echecOnglet, setEchecOnglet] = useState<Tab | null>(null);
  const [filtresSites, setFiltresSites] = useState(FILTRES_SITES_DEFAUT);
  const [filtresEspaces, setFiltresEspaces] = useState(FILTRES_ESPACES_DEFAUT);
  const [filtresDemandes, setFiltresDemandes] = useState(FILTRES_DEMANDES_DEFAUT);
  const [vueSupport, setVueSupport] = useState<"demandes" | "tickets" | "agence">("agence");
  const [demandeAgenceRechercheId, setDemandeAgenceRechercheId] = useState<string | null>(null);
  const [demandeAgenceAttenteNonce, setDemandeAgenceAttenteNonce] = useState(0);
  const [devisAgenceAOuvrir, setDevisAgenceAOuvrir] = useState<string | null>(null);
  const [sectionSiteRecherche, setSectionSiteRecherche] = useState<"development" | null>(null);
  const [clientCible, setClientCible] = useState<{ userId: string; libelle?: string } | null>(null);
  const [termeActiviteRecherche, setTermeActiviteRecherche] = useState("");
  const [factureRechercheEpinglee, setFactureRechercheEpinglee] = useState<{ id: string; numero?: string; espaceNom?: string } | null>(null);
  const [siteRechercheId, setSiteRechercheId] = useState<string | null>(null);
  const [espaceRechercheId, setEspaceRechercheId] = useState<string | null>(null);
  const [selectionDemandeRecherche, setSelectionDemandeRecherche] = useState<{ famille: "devis" | "tickets"; ligne: unknown } | null>(null);

  const enLigne = useEnLigne();
  const { ajouter } = useToast();

  const sequence = useRef(0);
  const annulation = useRef<AbortController | null>(null);
  const lireRef = useRef<((sections?: Section[]) => Promise<boolean>) | null>(null);
  const rafraichirRef = useRef<() => void>(() => {});

  // Lecture des données
  const lire = useCallback(async (sections?: Section[]) => {
    const maSequence = (sequence.current += 1);
    annulation.current?.abort();
    const controleur = new AbortController();
    annulation.current = controleur;
    setRafraichit(true);

    const debut = performance.now();
    try {
      const filtresActuels = {
        sites: filtresSites,
        espaces: filtresEspaces,
        leads: filtresDemandes.leads,
        tickets: filtresDemandes.tickets,
      };

      const reponse = await demanderSections(filtresActuels, sections, controleur.signal);
      const fin = performance.now();
      setLatenceMs(Math.round(fin - debut));

      if (maSequence !== sequence.current) return true;

      if (!reponse.ok) {
        if (reponse.sessionExpiree) {
          setExpiree(true);
          setDashboard(null);
        } else {
          setErreurInitiale(reponse.message);
          ajouter(toast.erreur(reponse.message));
        }
        return false;
      }

      setExpiree(false);
      setErreurInitiale(null);
      setDerniereActiviteMs(Date.now());

      setDashboard((actuel) => {
        if (!actuel) return reponse.corps as Dashboard;
        return { ...actuel, ...reponse.corps };
      });

      setLues((actuelles) => {
        const reunies = new Set(actuelles);
        for (const section of TOUTES_SECTIONS) {
          if (section in reponse.corps) reunies.add(section);
        }
        return reunies;
      });

      // Gestion pagination
      const sitesRecus = reponse.corps.sites?.pagination;
      if (sitesRecus && sitesRecus.page > sitesRecus.pages) {
        const page = bornerPage(sitesRecus.page, sitesRecus.pages);
        const filtres = { ...filtresSites, page };
        setFiltresSites(filtres);
        ecrireEtatVueSites(filtres);
      }

      return true;
    } catch (erreur) {
      if (erreur instanceof DOMException && erreur.name === "AbortError") return true;
      const message = raisonDepuisErreur(erreur, "Chargement impossible.");
      setErreurInitiale(message);
      ajouter(toast.erreur(message));
      return false;
    } finally {
      if (maSequence === sequence.current) setRafraichit(false);
    }
  }, [filtresSites, filtresEspaces, filtresDemandes, ajouter]);

  useEffect(() => {
    lireRef.current = lire;
  }, [lire]);

  useEffect(() => {
    return () => annulation.current?.abort();
  }, []);

  // Chargement initial
  useEffect(() => {
    let active = true;
    const charger = async () => {
      try {
        await lire(["metrics"]);
      } finally {
        if (active) setCharge(false);
      }
    };
    void charger();
    return () => { active = false; };
  }, [lire]);

  // Lecture onglet
  const role = dashboard?.admin_role ?? "read_only";
  const etatFacturation: EtatFacturation = !dashboard ? "configuree" : !lues.has("billing") ? "inconnue" : dashboard.billing === null ? "absente" : "configuree";
  const visibles = useMemo(() => ongletsVisibles(etatFacturation, role), [role, etatFacturation]);
  const familles = useMemo(() => famillesVisibles(visibles), [visibles]);
  const onglet = visibles.some((v) => v.id === tab) ? tab : visibles[0]?.id ?? "home";

  // Obtenir les onglets primaires avec leurs labels pour la navigation
  const ongletsPrimairesData = useMemo(() => ongletsPrimaires(visibles), [visibles]);

  const ongletChargeRef = useRef<{ onglet: Tab; lues: Set<Section> }>({ onglet: "home", lues: new Set() });

  useEffect(() => {
    ongletChargeRef.current = { onglet, lues };
  }, [onglet, lues]);

  useEffect(() => {
    if (charge) return;
    const { onglet: ongletActuel, lues: luesActuelles } = ongletChargeRef.current;
    const sections = SECTIONS_PAR_ONGLET[ongletActuel]?.filter((s) => !luesActuelles.has(s)) ?? [];
    if (!sections.length) return;

    let actif = true;
    void lire(sections).then((reussie) => {
      if (!actif) return;
      setEchecOnglet((actuel) => (reussie ? (actuel === ongletActuel ? null : actuel) : ongletActuel));
    });
    return () => { actif = false; };
  }, [charge, lire]);

  // Navigation
  const naviguerVersOnglet = useCallback((cible: Tab, vue: "demandes" | "tickets" | "agence" = "agence") => {
    const fragment = `#${cible}`;
    if (window.location.hash !== fragment) {
      window.history.replaceState(null, "", fragment);
    }
    setVueSupport(vue);
    setTab(cible);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById(`panneau-${cible}`)?.focus({ preventScroll: true });
    });
  }, []);

  // Raccourcis clavier
  useEffect(() => {
    function surTouche(e: KeyboardEvent) {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        // Ouvrir palette commandes - sera géré par PageShell
      }
      if (e.key === "r" && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        if ((e.target as HTMLElement)?.tagName === "INPUT") return;
        if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
        if ((e.target as HTMLElement)?.isContentEditable) return;
        e.preventDefault();
        // rafraichir is declared later, use a ref to avoid temporal dead zone
        rafraichirRef.current?.();
      }
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, []);

  // Synchronisation URL
  useEffect(() => {
    const fragment = `#${onglet}`;
    if (window.location.hash !== fragment) {
      window.history.replaceState(null, "", fragment);
    }
  }, [onglet]);

  useEffect(() => {
    function surHashChange() {
      const cible = window.location.hash.slice(1) as Tab;
      if (cible && visibles.some((v) => v.id === cible)) {
        setTab(cible);
        requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: "instant" });
          document.getElementById(`panneau-${cible}`)?.focus({ preventScroll: true });
        });
      }
    }
    window.addEventListener("hashchange", surHashChange);
    return () => window.removeEventListener("hashchange", surHashChange);
  }, [visibles]);

  const rafraichir = useCallback(() => {
    if (onglet === "security") {
      setRelectureSecurite((n) => n + 1);
      return;
    }
    const ongletsRoutePropre: Tab[] = ["clients", "vitrine", "journal", "client_activity", "propositions", "registre", "realisations"];
    if (ongletsRoutePropre.includes(onglet)) {
      setRelecturePanneau((n) => n + 1);
    }
    void lire([...SECTIONS_PAR_ONGLET[onglet], "metrics"]);
  }, [lire, onglet]);

  // Keep ref in sync for event handlers
  useEffect(() => {
    rafraichirRef.current = rafraichir;
  }, [rafraichir]);

  // Construction navigation pour Sidebar
  const navigation = useMemo((): OngletNav[] => {
    return ongletsPrimairesData.map((item) => ({
      id: item.id,
      label: TABS.find((t) => t.id === item.id)?.label ?? item.id,
      icone: ICONE_PAR_ONGLET[item.id] || IconeMaison,
      famille: FAMILLES_NAVIGATION.find((f) => f.membres.includes(item.id))?.label,
    }));
  }, [ongletsPrimairesData]);

  if (charge) {
    return (
      <div className="dashboard-chargement" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
        <p>Chargement du centre de contrôle…</p>
      </div>
    );
  }

  if (expiree) {
    return (
      <div className="dashboard-expire" role="alert">
        <h2>Session expirée</h2>
        <p>Votre session a expiré. Veuillez vous reconnecter.</p>
        <button onClick={() => router.push("/connexion")}>Se reconnecter</button>
      </div>
    );
  }

  const PanneauActif = PANNEAU_PAR_ONGLET[onglet];
  const iconeOnglet = ICONE_PAR_ONGLET[onglet] || IconeMaison;
  const libelleOnglet = familles.find((f) => f.membres.includes(onglet))?.label ?? "Centre de contrôle";
  const titrePage = TABS.find((t) => t.id === onglet)?.label ?? "Centre de contrôle";

  // Construire l'utilisateur pour PageShell
  const utilisateur: UtilisateurPlateforme | null = dashboard ? {
    email: dashboard.admin_email,
    nom: dashboard.admin_email,
    role: dashboard.admin_role,
  } : null;

  const filAriane = [
    { label: "Tableau de bord", href: "/console" },
    { label: titrePage },
  ];

  const panelContent = (
    <>
      {echecOnglet === onglet && (
        <div className="onglet-echec" role="alert">
          <p>Échec du chargement de cet onglet.</p>
          <button onClick={() => { setEchecOnglet(null); void lire(SECTIONS_PAR_ONGLET[onglet]); }}>
            Réessayer
          </button>
        </div>
      )}
      <PanneauActif
        relecture={onglet === "security" ? relectureSecurite : relecturePanneau}
        dashboard={dashboard}
        filtresSites={filtresSites}
        setFiltresSites={setFiltresSites}
        filtresEspaces={filtresEspaces}
        setFiltresEspaces={setFiltresEspaces}
        filtresDemandes={filtresDemandes}
        setFiltresDemandes={setFiltresDemandes}
        vueSupport={vueSupport}
        setVueSupport={setVueSupport}
        demandeAgenceRechercheId={demandeAgenceRechercheId}
        setDemandeAgenceRechercheId={setDemandeAgenceRechercheId}
        demandeAgenceAttenteNonce={demandeAgenceAttenteNonce}
        setDemandeAgenceAttenteNonce={setDemandeAgenceAttenteNonce}
        devisAgenceAOuvrir={devisAgenceAOuvrir}
        setDevisAgenceAOuvrir={setDevisAgenceAOuvrir}
        sectionSiteRecherche={sectionSiteRecherche}
        setSectionSiteRecherche={setSectionSiteRecherche}
        clientCible={clientCible}
        setClientCible={setClientCible}
        termeActiviteRecherche={termeActiviteRecherche}
        setTermeActiviteRecherche={setTermeActiviteRecherche}
        factureRechercheEpinglee={factureRechercheEpinglee}
        setFactureRechercheEpinglee={setFactureRechercheEpinglee}
        siteRechercheId={siteRechercheId}
        setSiteRechercheId={setSiteRechercheId}
        espaceRechercheId={espaceRechercheId}
        setEspaceRechercheId={setEspaceRechercheId}
        selectionDemandeRecherche={selectionDemandeRecherche}
        setSelectionDemandeRecherche={setSelectionDemandeRecherche}
        naviguerVersOnglet={naviguerVersOnglet}
        rafraichir={rafraichir}
        actualisationEnCours={rafraichit}
        ajouter={ajouter}
        role={role}
        theme={theme}
        setTheme={setTheme}
        densite={densite}
        setDensite={setDensite}
        autoActif={autoActif}
        setAutoActif={setAutoActif}
        intervalleAuto={intervalleAuto}
        setIntervalleAuto={setIntervalleAuto}
        sonActif={sonActif}
        setSonActif={setSonActif}
        notificationsNonLues={notificationsNonLues}
        setNotificationsNonLues={setNotificationsNonLues}
        enLigne={enLigne}
        busy={busy}
        setBusy={setBusy}
        navigationRepliee={navigationRepliee}
        setNavigationRepliee={setNavigationRepliee}
        lues={lues}
        setLues={setLues}
        lire={lire}
        // ecrire: mutation generique PATCH vers /api/admin
        ecrire={async (kind: string, donnees: Record<string, unknown>) => {
          try {
            const reponse = await fetch("/api/admin", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind, ...donnees }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Erreur lors de la modification" });
              return { ok: false, corps, rafraichie: false };
            }
            await lire(["metrics"]);
            return { ok: true, corps, rafraichie: true };
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return { ok: false, corps: null, rafraichie: false };
          }
        }}
        // ecrireSimple: mutation PATCH simple sans rafraichissement force
        ecrireSimple={async (kind: string, donnees: Record<string, unknown>) => {
          try {
            const reponse = await fetch("/api/admin", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind, ...donnees }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Erreur lors de la modification" });
              return false;
            }
            return true;
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return false;
          }
        }}
        // renouvelerCles: rotation des identifiants site
        renouvelerCles={async (site: { id: string; name: string }) => {
          try {
            const reponse = await fetch("/api/admin/sites/credential", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ site_id: site.id }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Échec du renouvellement des clés" });
              return null;
            }
            ajouter?.({ ton: "vert", message: `Clés renouvelées pour ${site.name}` });
            return corps;
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return null;
          }
        }}
        // creerProjet: creation GitHub + Vercel pour un site
        creerProjet={async (site: { id: string; name: string }) => {
          try {
            const reponse = await fetch("/api/admin/sites/deploy", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ site_id: site.id }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Échec de la création du projet" });
              return null;
            }
            ajouter?.({ ton: "vert", message: `Projet créé pour ${site.name}` });
            await lire(["sites", "tenants", "metrics"]);
            return corps;
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return null;
          }
        }}
        // changerArchiveSite: archiver/restaurer un site
        changerArchiveSite={async (siteId: string, action: "archiver" | "restaurer", raison?: string, commentaire?: string) => {
          try {
            const reponse = await fetch("/api/admin/sites/archive", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ site_id: siteId, action, raison, commentaire }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Échec de l'archivage/restauration" });
              return false;
            }
            ajouter?.({ ton: "vert", message: action === "archiver" ? "Site archivé" : "Site restauré" });
            await lire(["sites", "tenants", "metrics"]);
            return true;
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return false;
          }
        }}
        // supprimerEspaceClient: suppression definitive d'un espace (tenant)
        supprimerEspaceClient={async (tenantId: string, confirmation: string, portee: "site" | "espace" = "espace") => {
          try {
            const reponse = await fetch("/api/admin/sites/suppression", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ site_id: tenantId, confirmation, portee }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Échec de la suppression" });
              return false;
            }
            ajouter?.({ ton: "vert", message: "Espace client supprimé" });
            await lire(["sites", "tenants", "metrics"]);
            return true;
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return false;
          }
        }}
        // supprimerSite: suppression definitive d'un site
        supprimerSite={async (siteId: string, confirmation: string, portee: "site" | "espace" = "site") => {
          try {
            const reponse = await fetch("/api/admin/sites/suppression", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ site_id: siteId, confirmation, portee }),
            });
            const corps = await reponse.json().catch(() => null);
            if (!reponse.ok) {
              ajouter?.({ ton: "rouge", message: corps?.error || "Échec de la suppression" });
              return false;
            }
            ajouter?.({ ton: "vert", message: "Site supprimé" });
            await lire(["sites", "tenants", "metrics"]);
            return true;
          } catch {
            ajouter?.({ ton: "rouge", message: "Erreur réseau" });
            return false;
          }
        }}
      />
    </>
  );

  return (
    <PageShell
      utilisateur={utilisateur}
      titrePage={titrePage}
      filAriane={filAriane}
      ongletActif={onglet}
      enfants={panelContent}
      etatFacturation={etatFacturation}
    />
  );
}