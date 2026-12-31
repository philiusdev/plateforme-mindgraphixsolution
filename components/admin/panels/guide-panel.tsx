"use client";

import { useState } from "react";
import { SectionHeader } from "@/components/admin/section-header";
import { Panel } from "@/components/admin/panel";
import { KpiGrid, KpiCard } from "@/components/admin/kpi-grid";
import { Bouton } from "@/components/ui/v2/bouton";
import { Badge } from "@/components/ui/v2/badge";
import { Tabs, TabList, Tab, TabPanels, TabPanel } from "@/components/ui/v2/tabs";
import { IconeAide, IconeDocumentation, IconeCloche, IconeCle, IconeBouclier, IconeCode, IconeActualiser, IconeLoupe, IconeX, IconeChevronBas, IconeChevronHaut } from "@/components/admin/console-ui";

const RACCOURCIS = [
  { touche: "⌘K", description: "Ouvrir la palette de commandes" },
  { touche: "R", description: "Actualiser les données de l&#39;onglet courant" },
  { touche: "⌘/", description: "Focus sur la recherche globale" },
  { touche: "Échap", description: "Fermer modal / menu / palette" },
  { touche: "Alt + 1…7", description: "Navigation rapide par famille" },
  { touche: "Tab / Shift+Tab", description: "Naviguer dans les tableaux" },
  { touche: "Entrée", description: "Ouvrir la ligne sélectionnée" },
  { touche: "Flèches", description: "Se déplacer dans les listes" },
];

const SECTIONS_AIDE = [
  {
    id: "demarrage",
    titre: "Prise en main",
    icone: <IconeDocumentation />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>Bienvenue dans le Centre de contrôle Mindgraphix</h4>
        <p style={{ color: "var(--console-doux)", margin: 0, lineHeight: 1.6 }}>
          Cette console vous permet de gérer l&#39;ensemble de la plateforme : sites clients, facturation, déploiements, sécurité et configuration de l&#39;agence.
        </p>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Navigation principale</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li><strong>Aujourd&#39;hui :</strong> Vue d&#39;ensemble ejecutivoire avec KPIs, santé de la plateforme et actions rapides.</li>
          <li><strong>Sites :</strong> Gestion des sites (création, surveillance, déploiement, identifiants).</li>
          <li><strong>Réalisations :</strong> Portfolio des projets livrés présenté sur la vitrine.</li>
          <li><strong>Clients :</strong> Liste des espaces clients, facturation, accès boutiques.</li>
          <li><strong>Messages :</strong> Demandes de devis, tickets support, messages agence.</li>
          <li><strong>Argent :</strong> Factures d&#39;abonnement, devis et prestations de l&#39;agence.</li>
          <li><strong>Réglages :</strong> Vitrine, annonces, activité, journal, sécurité, équipe, suggestions, aide.</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Raccourcis clavier globaux</h5>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--ui-text-body)" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--console-trait)" }}>
              <th style={{ padding: "var(--espace-2) var(--espace-3)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)" }}>Raccourci</th>
              <th style={{ padding: "var(--espace-2) var(--espace-3)", textAlign: "left", fontWeight: 600, color: "var(--console-doux)" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {RACCOURCIS.map((r, i) => (
              <tr key={i} style={{ borderBottom: "1px solid var(--console-trait)" }}>
                <td style={{ padding: "var(--espace-2) var(--espace-3)", fontFamily: "monospace", fontSize: "var(--ui-text-small)" }}><kbd>{r.touche}</kbd></td>
                <td style={{ padding: "var(--espace-2) var(--espace-3)", color: "var(--console-encre)" }}>{r.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
  },
  {
    id: "sites",
    titre: "Gestion des sites",
    icone: <IconeCode />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>Gérer les sites clients</h4>
        <p style={{ color: "var(--console-doux)", margin: 0, lineHeight: 1.6 }}>
          L&#39;onglet Sites liste tous les sites de la plateforme avec leur état de santé, leur liaison GitHub/Vercel et leurs identifiants API.
        </p>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Actions principales</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li><strong>Créer un site :</strong> Bouton « Nouveau site » dans la palette de commandes (⌘K).</li>
          <li><strong>Surveiller :</strong> L&#39;indicateur « Joignable » (vert/orange/rouge) montre l&#39;état en temps réel.</li>
          <li><strong>Déployer :</strong> Onglet « Déploiements » pour suivre les builds Vercel et synchroniser GitHub.</li>
          <li><strong>Identifiants :</strong> Clic sur « Identifiants » dans le tiroir du site pour voir/copier la clé API et le secret.</li>
          <li><strong>Renouveler les clés :</strong> Génère une nouvelle paire clé/secret (l&#39;ancienne est révoquée immédiatement).</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Filtres utiles</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li><strong>Type :</strong> boutique, vitrine, application, custom.</li>
          <li><strong>Liaison :</strong> « Lié » (GitHub + Vercel) ou « Non lié » pour identifier les sites à configurer.</li>
          <li><strong>Archives :</strong> Basculer entre sites actifs, archivés ou tous.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "facturation",
    titre: "Facturation & Devis",
    icone: <IconeCloche />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>Facturation abonnements & Prestations agence</h4>
        <p style={{ color: "var(--console-doux)", margin: 0, lineHeight: 1.6 }}>
          Deux espaces distincts : les factures d&#39;abonnement mensuel (onglet « Factures d&#39;abonnement ») et les devis/prestations ponctuelles (onglet « Devis et prestations »).
        </p>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Factures d&#39;abonnement</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li>Générées automatiquement chaque mois selon la formule du client.</li>
          <li>Paiement via Wave / Orange Money (webhook de notification).</li>
          <li>Relances automatiques configurables (J+7, J+14, J+30).</li>
          <li>Preuves de paiement : upload manuel ou détection automatique via webhook.</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Devis & Prestations</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li>Création de devis avec lignes (description, quantité, prix unitaire).</li>
          <li>Workflow : Brouillon → Envoyé → Accepté / Refusé → Converti en contrat.</li>
          <li>Signature électronique possible (lien unique envoyé au client).</li>
          <li>Facturation à l&#39;acceptation ou selon échéancier.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "securite",
    titre: "Sécurité & Équipe",
    icone: <IconeBouclier />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>Sécurité de la plateforme & Gestion des administrateurs</h4>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Onglet Sécurité</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li><strong>Sessions actives :</strong> Voir qui est connecté, depuis où, révoquer si nécessaire.</li>
          <li><strong>Journal d&#39;audit :</strong> Traçabilité complète des actions admin (création, modification, suppression).</li>
          <li><strong>Taux limites :</strong> Surveillance des quotas API par endpoint.</li>
          <li><strong>2FA :</strong> Configuration de l&#39;authentification à deux facteurs obligatoire pour les admins.</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Registre des administrateurs</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li>Rôles : <code>owner</code> (code maître), <code>administrator</code>, <code>read_only</code>.</li>
          <li>Invitation par email avec lien d&#39;activation (expire 7 jours).</li>
          <li>Réinitialisation TOTP possible par un <code>owner</code>.</li>
          <li>Verrouillage automatique après 5 échecs de connexion.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "deploiement",
    titre: "Développement & Déploiements",
    icone: <IconeCode />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>Suivi des déploiements & Métriques système</h4>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Déploiements</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li>Liste des déploiements Vercel récents avec statut (building, ready, error).</li>
          <li>Liaison GitHub : synchronisation automatique des dépôts.</li>
          <li>Logs de build accessibles pour diagnostiquer les échecs.</li>
          <li>Redéploiement manuel possible depuis l&#39;interface.</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Tâches planifiées (Cron)</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li>Vérification de joignabilité des sites (toutes les 5 min).</li>
          <li>Relances factures impayées (quotidien).</li>
          <li>Nettoyage sessions expirées, purge logs anciens.</li>
          <li>État d&#39;exécution : dernier run, prochain run, succès/échec.</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Métriques système</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li>Utilisation CPU, RAM, disque de l&#39;API mgs-vps.</li>
          <li>Latence API, taux d&#39;erreur, débit requêtes.</li>
          <li>Santé base de données (connexions, taille, requêtes lentes).</li>
        </ul>
      </div>
    ),
  },
  {
    id: "configuration",
    titre: "Configuration agence",
    icone: <IconeCle />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>Configuration globale de l&#39;agence</h4>
        <p style={{ color: "var(--console-doux)", margin: 0, lineHeight: 1.6 }}>
          Accessible via l&#39;onglet « Configuration agence » (Réglages) ou le bouton flottant de la palette de commandes.
        </p>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Onglets disponibles</h5>
        <ul style={{ margin: 0, paddingLeft: "var(--espace-5)", color: "var(--console-encre)", lineHeight: 1.8 }}>
          <li><strong>Identité :</strong> Nom, slogan, logo, description, contact, réseaux sociaux (affichés sur la vitrine).</li>
          <li><strong>Bouton flottant :</strong> Activation, position, pages exclues, texte personnalisé.</li>
          <li><strong>Services :</strong> Liste des services proposés avec tarifs (affichés sur la vitrine et dans les devis).</li>
          <li><strong>Tarification :</strong> Formules d&#39;abonnement mensuel (prix, fonctionnalités, limite sites).</li>
          <li><strong>Mentions légales :</strong> CGU, CGV, politique de confidentialité, mentions légales.</li>
        </ul>
        <h5 style={{ margin: "var(--espace-3) 0 var(--espace-2)", fontSize: "var(--ui-text-body)" }}>Contrat partagé</h5>
        <p style={{ color: "var(--console-doux)", margin: 0, lineHeight: 1.6 }}>
          Les modifications ici sont propagées aux sites clients via le module <code>mgs-agency-connector</code> (copie verbatim).
          Les sites lisent le contrat au build ou via l&#39;API <code>/v1/site-content</code>.
        </p>
      </div>
    ),
  },
  {
    id: "faq",
    titre: "Questions fréquentes",
    icone: <IconeAide />,
    contenu: (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--espace-4)" }}>
        <h4 style={{ margin: 0, fontSize: "var(--ui-text-heading)" }}>FAQ</h4>
        <details style={{ border: "1px solid var(--console-trait)", borderRadius: "var(--ui-radius)", overflow: "hidden" }}>
          <summary style={{ padding: "var(--espace-3) var(--espace-4)", fontWeight: 600, cursor: "pointer", background: "var(--console-surface)" }}>
            Comment ajouter un nouveau site client ?
          </summary>
          <div style={{ padding: "var(--espace-3) var(--espace-4)", color: "var(--console-encre)" }}>
            Ouvrez la palette de commandes (⌘K), tapez « Nouveau site », remplissez le formulaire (nom, slug, type, client).
            Le site est créé avec une clé API générée automatiquement. Liez ensuite GitHub et Vercel depuis l&#39;onglet Déploiements.
          </div>
        </details>
        <details style={{ border: "1px solid var(--console-trait)", borderRadius: "var(--ui-radius)", overflow: "hidden" }}>
          <summary style={{ padding: "var(--espace-3) var(--espace-4)", fontWeight: 600, cursor: "pointer", background: "var(--console-surface)" }}>
            Un site affiche « Injoignable » alors qu&#39;il fonctionne ?
          </summary>
          <div style={{ padding: "var(--espace-3) var(--espace-4)", color: "var(--console-encre)" }}>
            La sonde vérifie l&#39;endpoint <code>/api/health</code> du site toutes les 5 minutes.
            Vérifiez que le site répond en {"<"}200ms{" "} et renvoie un status 200. Les timeouts réseau ou une maintenance Vercel peuvent causer des faux positifs temporaires.
          </div>
        </details>
        <details style={{ border: "1px solid var(--console-trait)", borderRadius: "var(--ui-radius)", overflow: "hidden" }}>
          <summary style={{ padding: "var(--espace-3) var(--espace-4)", fontWeight: 600, cursor: "pointer", background: "var(--console-surface)" }}>
            Comment réinitialiser la 2FA d&#39;un administrateur ?
          </summary>
          <div style={{ padding: "var(--espace-3) var(--espace-4)", color: "var(--console-encre)" }}>
            Seul un compte <code>owner</code> peut le faire. Allez dans l&#39;onglet « Équipe » (Registre administrateurs),
            cliquez sur l&#39;admin concerné, puis « Réinitialiser TOTP ». L&#39;admin devra re-scanner le QR code à sa prochaine connexion.
          </div>
        </details>
        <details style={{ border: "1px solid var(--console-trait)", borderRadius: "var(--ui-radius)", overflow: "hidden" }}>
          <summary style={{ padding: "var(--espace-3) var(--espace-4)", fontWeight: 600, cursor: "pointer", background: "var(--console-surface)" }}>
            Pourquoi une facture n&#39;apparaît-elle pas comme payée après un paiement Wave ?
          </summary>
          <div style={{ padding: "var(--espace-3) var(--espace-4)", color: "var(--console-encre)" }}>
            Le webhook Wave doit être configuré et accessible. Vérifiez : (1) <code>WAVE_WEBHOOK_SECRET</code> correspond, (2) l&#39;URL <code>/api/v1/billing/notification</code> est publique, (3) les logs du webhook dans mgs-vps ne montrent pas d&#39;erreur.
            En attendant, vous pouvez marquer la facture comme payée manuellement depuis l&#39;onglet Facturation.
          </div>
        </details>
        <details style={{ border: "1px solid var(--console-trait)", borderRadius: "var(--ui-radius)", overflow: "hidden" }}>
          <summary style={{ padding: "var(--espace-3) var(--espace-4)", fontWeight: 600, cursor: "pointer", background: "var(--console-surface)" }}>
            Comment modifier les tarifs affichés sur la vitrine ?
          </summary>
          <div style={{ padding: "var(--espace-3) var(--espace-4)", color: "var(--console-encre)" }}>
            Onglet « Configuration agence » → « Services » pour les prestations ponctuelles, ou « Tarification » pour les formules d&#39;abonnement.
            Les changements sont propagés aux sites clients via le contrat partagé (rebuild ou rechargement API nécessaire côté sites).
          </div>
        </details>
      </div>
    ),
  },
];

export function GuidePanel({ relecture }: { relecture?: number }) {
  const [ongletActif, setOngletActif] = useState(SECTIONS_AIDE[0].id);

  return (
    <>
      <SectionHeader
        categorie="Réglages"
        titre="Aide & Documentation"
        description="Guide d&#39;utilisation, raccourcis clavier et réponses aux questions fréquentes du Centre de contrôle."
      />
      <Tabs valeur={ongletActif} surChangement={setOngletActif}>
        <TabList>
          {SECTIONS_AIDE.map((s) => (
            <Tab key={s.id} valeur={s.id}>
              {s.icone} {s.titre}
            </Tab>
          ))}
        </TabList>
        <TabPanels>
          {SECTIONS_AIDE.map((s) => (
            <TabPanel key={s.id} valeur={s.id}>
              <Panel>{s.contenu}</Panel>
            </TabPanel>
          ))}
        </TabPanels>
      </Tabs>
    </>
  );
}