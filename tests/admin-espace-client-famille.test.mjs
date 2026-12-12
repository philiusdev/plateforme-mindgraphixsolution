import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const contrat = readFileSync(new URL("../components/admin/contrat.ts", import.meta.url), "utf8");
const liste = readFileSync(new URL("../components/admin/liste-espaces.tsx", import.meta.url), "utf8");
const panneauSites = readFileSync(
  new URL("../components/admin/tableau-sites.tsx", import.meta.url),
  "utf8",
);

test("le contrat Tenant porte les champs additifs optionnels du backend enrichi", () => {
  assert.match(contrat, /export type ResponsableEspace = \{[\s\S]*user_id: string;[\s\S]*email: string;[\s\S]*nom: string \| null;[\s\S]*role: "proprietaire" \| "admin" \| "membre";/);
  assert.match(contrat, /export type SiteEspace = \{[\s\S]*id: string;[\s\S]*name: string;[\s\S]*slug: string;[\s\S]*url: string \| null;[\s\S]*status: string;[\s\S]*type: string;[\s\S]*github_repository: string \| null;[\s\S]*vercel_project_id: string \| null;/);
  assert.match(contrat, /responsable\?: ResponsableEspace \| null;/);
  assert.match(contrat, /membres_total\?: number;/);
  assert.match(contrat, /sites\?: SiteEspace\[\];/);
  // La ligne de base reste intacte : les champs enrichis sont additifs.
  assert.match(contrat, /status: "active" \| "suspended";/);
  assert.match(contrat, /created_at: string;/);
});

test("le responsable rattache est nomme avec son role et sa fiche s'ouvre", () => {
  assert.match(liste, /\{libellePrefixeResponsable\(responsable\.role\)\} : \{libelleResponsable\} · \{libelleRoleResponsable\(responsable\.role\)\}/);
  // Nom d'abord, adresse sinon : jamais un nom fabrique a partir de l'adresse.
  assert.match(liste, /function nomResponsable\(responsable: ResponsableEspace\): string \{[\s\S]*responsable\.nom[\s\S]*responsable\.email/);
  // Role via la seule map partagee : `membre` rend « Membre », jamais
  // « Client », qui designe la personne responsable elle-meme.
  assert.match(liste, /libelleRoleEspace\(role\)/);
  assert.doesNotMatch(liste, /return "Client"/);
  assert.match(liste, /onClick=\{\(\) =>\s*onVoirFicheResponsable\(\{ userId: responsable\.user_id, libelle: libelleResponsable \?\? undefined \}\)\s*\}>/);
  assert.match(liste, /aria-label=\{`Voir la fiche du responsable de \$\{espace\.name\}`\}/);
  assert.match(liste, />\s*Fiche du responsable\s*</);
});

test("aucun responsable rattache est explicite, distinct d'une absence de lecture", () => {
  assert.match(liste, /responsable === undefined \? \(\s*<small>Responsable : Non renseigné<\/small>/);
  assert.match(liste, /responsable === null \? \(\s*<small>Aucun responsable rattaché<\/small>/);
});

test("les sites lies affichent nom, adresse et infos, avec les badges de liaison", () => {
  assert.match(liste, /cle: "sites",\s*titre: "Sites liés"/);
  assert.match(liste, /if \(!espace\.sites\.length\) return "Aucun site";/);
  assert.match(liste, /function ligneSiteLie\(site: SiteEspace\)/);
  assert.match(liste, /site\.slug && site\.slug !== nom \? <small>\{site\.slug\}<\/small>/);
  // Statut et type seulement quand ils se lisent.
  assert.match(liste, /const statut = libelleStatutSiteLie\(site\.status\);/);
  assert.match(liste, /type \? <Badge ton="bleu">\{libelleTypeSite\(type\)\}<\/Badge> : null/);
  assert.match(liste, /badgeLiaison\("GitHub", site\.github_repository\)/);
  assert.match(liste, /badgeLiaison\("Vercel", site\.vercel_project_id\)/);
  assert.match(liste, /function badgeLiaison\(service: "GitHub" \| "Vercel", valeur: string \| null \| undefined\)/);
  assert.match(liste, /<Badge ton="vert">\{service\} lié<\/Badge>/);
  assert.match(liste, /<Badge>\{service\} non lié<\/Badge>/);
});

test("une URL reelle est un lien et une adresse .invalid reste du texte, jamais un lien", () => {
  // Meme garde que la fiche site : le controle .invalid precede urlHttpExterne.
  assert.match(liste, /function lienSiteExterne\(url: string \| null \| undefined\): string \| null \{[\s\S]*adressePubliqueInvalide\(url\)\) return null;[\s\S]*return urlHttpExterne\(url\);/);
  assert.match(liste, /const lien = lienSiteExterne\(site\.url\);/);
  assert.match(liste, /lien \? \(\s*<a href=\{lien\} target="_blank" rel="noreferrer noopener">/);
  assert.match(liste, /: adresse \?\? "Non renseigné"/);
});

test("les membres affichent le total du contrat, sans repartition inventee", () => {
  assert.match(liste, /cle: "membres",\s*titre: "Membres"/);
  assert.match(liste, /typeof espace\.membres_total === "number" && Number\.isFinite\(espace\.membres_total\)/);
  assert.match(liste, /compter\(espace\.membres_total, "membre", "membres"\)/);
  // Le contrat ne renvoie aucune repartition par role : ne pas l'inventer.
  assert.doesNotMatch(liste, /membres_par_role|par_role|repartitionParRole/);
});

test("sans backend enrichi, les cellules degradent en Non renseigne sans casser la vue", () => {
  // Accord sur le nom affiche, via le helper unique : pluriels masculins.
  assert.match(liste, /espace\.sites === undefined\) return nonRenseigneAccorde\("Sites"\);/);
  assert.match(liste, /Number\.isFinite\(espace\.membres_total\)\s*\? compter\(espace\.membres_total, "membre", "membres"\)\s*: nonRenseigneAccorde\("Membres"\)/);
  assert.match(liste, /responsable === undefined \? \(\s*<small>Responsable : Non renseigné<\/small>/);
});

test("la fiche du responsable reutilise la FicheClient du panneau, sans drawer duplique", () => {
  assert.match(panneauSites, /import \{ FicheClient, type CibleFicheClient \} from "\.\/fiche-client";/);
  assert.match(panneauSites, /const \[ficheClientResponsable, setFicheClientResponsable\] = useState<CibleFicheClient \| null>\(null\);/);
  assert.match(panneauSites, /onVoirFicheResponsable=\{\(cible\) => setFicheClientResponsable\(cible\)\}/);
  assert.match(panneauSites, /<FicheClient client=\{ficheClientResponsable\} onClose=\{\(\) => setFicheClientResponsable\(null\)\} \/>/);
  assert.equal((panneauSites.match(/<FicheClient/g) ?? []).length, 1);
  // La liste ne monte pas la fiche : elle demande au panneau de l'ouvrir.
  assert.doesNotMatch(liste, /<FicheClient[\s>]/);
});

test("les actions d'espace, le suivi et le tri restent inchanges", () => {
  assert.match(liste, /peutGerer \? \(/);
  assert.match(liste, /confirmer\(suspendre\(espace, onStatut\)\)/);
  assert.match(liste, /confirmer\(securiserLiensPublics\(espace, onStatut\)\)/);
  assert.match(liste, /confirmer\(reactiver\(espace, onStatut\)\)/);
  assert.match(liste, /<SelecteurSuivi id=\{espace\.id\} libelle=\{`l’espace \$\{espace\.name\}`\} lectureSeule=\{!peutGerer\} aide=\{TITRE_SUIVI_INTERNE_DOSSIER\} \/>/);
  assert.match(liste, /onTri: \(\) => onFiltres\(prochainTri\(filtres\.tri, filtres\.sens, "name", "name"\)\)/);
  assert.match(liste, /onTri: \(\) => onFiltres\(prochainTri\(filtres\.tri, filtres\.sens, "created_at", "name"\)\)/);
  // Ordre final : Espace, Membres, Sites lies, Cree le, Etat, actions.
  const ordre = ['cle: "espace"', 'cle: "membres"', 'cle: "sites"', 'cle: "cree"', 'cle: "etat"', 'cle: "action"']
    .map((cle) => liste.indexOf(cle));
  assert.ok(ordre.every((position) => position >= 0));
  assert.deepEqual([...ordre].sort((a, b) => a - b), ordre);
});
