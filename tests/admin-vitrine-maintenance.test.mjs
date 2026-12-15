import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const editeur = await readFile(
  new URL("../components/admin-vitrine.tsx", import.meta.url),
  "utf8",
);
const styles = await readFile(
  new URL("../components/admin-vitrine.module.css", import.meta.url),
  "utf8",
);
const routeConfig = await readFile(
  new URL("../app/api/admin/agency/config/route.ts", import.meta.url),
  "utf8",
);
const interrupteur = await readFile(
  new URL("../components/ui/interrupteur.tsx", import.meta.url),
  "utf8",
);
const consoleCss = await readFile(
  new URL("../app/console.css", import.meta.url),
  "utf8",
);

test("la carte maintenance vit dans le panneau Vitrine, sans nouvel onglet", () => {
  assert.match(editeur, /function CarteMaintenanceVitrine\(/);
  assert.match(editeur, /titre="Mode maintenance du site vitrine"/);
  assert.match(editeur, /<CarteMaintenanceVitrine\s+chargee=\{maintenanceLue\}/);
  assert.match(editeur, /serveur=\{maintenanceServeur\}/);
  assert.doesNotMatch(editeur, /id: "maintenance"/);
});

test("l'interrupteur reflete l'etat relu, avec cible tactile pleine", () => {
  assert.match(editeur, /import \{[^}]*Interrupteur[^}]*\} from "@\/components\/ui"/);
  assert.match(editeur, /<Interrupteur\s+coche=\{actif\}/);
  assert.match(interrupteur, /role="switch"/);
  assert.match(interrupteur, /aria-checked=\{coche\}/);
  assert.match(consoleCss, /\.ui-interrupteur-controle\s*\{[^}]*width: var\(--ui-target\)/);
  assert.match(consoleCss, /\.ui-interrupteur-controle\s*\{[^}]*height: var\(--ui-target\)/);
  assert.ok(styles.includes(".maintenanceLigne"));
});

test("le contrat est consomme defensivement : booleen explicite ou indisponible", () => {
  assert.match(editeur, /configuration\?\.maintenance_enabled \?\? reponse\.maintenance_enabled/);
  assert.match(editeur, /configuration\?\.maintenance_message \?\? reponse\.maintenance_message/);
  assert.match(editeur, /typeof actifBrut !== "boolean"\) return null/);
  assert.match(editeur, /const indisponible = chargee && !serveur/);
  assert.match(editeur, /Indisponible tant que le backend n’est pas à jour\./);
});

test("l'enregistrement passe par le step-up existant sur la route agency/config", () => {
  assert.match(
    editeur,
    /fetchAvecReauthentification\("\/api\/admin\/agency\/config", \{\s*method: "PATCH"/,
  );
  assert.match(editeur, /maintenance_enabled: maintenanceActif/);
  assert.match(editeur, /maintenance_message: messageNettoye === "" \? null : messageNettoye/);
  assert.match(editeur, /if \(estAnnulationStepUp\(response\)\)/);
  // Le relais existant couvre deja GET/PATCH : permission + code personnel
  // cote serveur, corps relaie tel quel vers mgs-vps.
  assert.match(routeConfig, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(routeConfig, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.equal(
    (routeConfig.match(/chemin: "\/v1\/admin\/agency\/config"/g) ?? []).length,
    2,
  );
});

test("l'echec relit l'etat serveur et conserve le message saisi", () => {
  assert.match(editeur, /const relireMaintenance = useCallback/);
  assert.match(editeur, /setMaintenanceActif\(lue\?\.actif \?\? maintenanceServeur\.actif\)/);
  assert.match(editeur, /setMaintenanceActif\(maintenanceServeur\.actif\)/);
  // Le message local n'est ecrase que par une relecture apres succes.
  assert.match(editeur, /const lue = await relireMaintenance\(\);\s*if \(lue\) \{\s*setMaintenanceActif\(lue\.actif\);\s*setMaintenanceMessage\(lue\.message\);/);
  assert.match(editeur, /ajouter\(\s*"rouge",/);
  assert.match(editeur, /ajouter\(\s*"vert",/);
});

test("la relecture post-ecriture en 401 porte la phrase session expiree dans la carte, liee a Se reconnecter", () => {
  const relire = editeur.slice(
    editeur.indexOf("const relireMaintenance = useCallback"),
    editeur.indexOf("async function enregistrerMaintenance"),
  );
  // Le 401 est distingue avant le repli generique des autres echecs.
  const statut401 = relire.indexOf("response.status === 401");
  const echecGenerique = relire.indexOf("if (!response.ok) return null;");
  assert.ok(statut401 >= 0 && echecGenerique > statut401);
  assert.match(relire, /setErreurMaintenance\(MESSAGE_SESSION_EXPIREE\)/);
  // Nouvel enregistrement : l'ancienne notice n'est pas conservee telle quelle.
  const enregistrement = editeur.slice(
    editeur.indexOf("async function enregistrerMaintenance"),
    editeur.indexOf("async function enregistrerBrouillon"),
  );
  assert.match(enregistrement, /setErreurMaintenance\(null\)/);
  assert.match(enregistrement, /ajouter\(\s*"orange",/);
  // Notice de la carte maintenance, meme patron que erreurLien au chargement.
  const carte = editeur.slice(
    editeur.indexOf("function CarteMaintenanceVitrine("),
    editeur.indexOf("export function AdminVitrine("),
  );
  assert.match(carte, /erreur === MESSAGE_SESSION_EXPIREE/);
  assert.match(carte, /href="\/connexion"/);
  assert.match(carte, /Se reconnecter/);
  assert.match(editeur, /erreur=\{erreurMaintenance\}/);
});

test("le message est borne a 280 caracteres et la consequence est dite aux visiteurs", () => {
  assert.match(editeur, /maxLength=\{280\}/);
  assert.match(editeur, /\{message\.length\} \/ 280 caractères/);
  assert.match(editeur, /les visiteurs voient la page de maintenance/);
  assert.match(editeur, /le centre de contrôle et l’API restent actifs/);
  assert.match(editeur, /enregistrement \? "Enregistrement…" : "Enregistrer"/);
});
