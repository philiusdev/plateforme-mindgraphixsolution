#!/usr/bin/env node
/**
 * Configuration Resend -> Supabase pour l'envoi d'emails MGS.
 *
 * Sans SMTP, le projet commun refuse d'envoyer le lien de connexion ET refuse
 * toute inscription : personne ne peut creer de compte. Ce script enleve ce
 * blocage en trois temps : ajouter le domaine dans Resend, dire quoi poser dans
 * le DNS, puis attendre que la verification passe.
 *
 * Usage :
 *   RESEND_API_KEY=re_xxx node scripts/configurer-resend.mjs [--domaine mindgraphix.bf]
 *
 * La cle n'est jamais ecrite dans un fichier ni affichee.
 */

const API = "https://api.resend.com";

const argDomaine = (() => {
  const i = process.argv.indexOf("--domaine");
  return i !== -1 ? process.argv[i + 1] : "mindgraphix.bf";
})();

const cle = process.env.RESEND_API_KEY;
if (!cle) {
  console.error(
    "Cle Resend absente. Récupère-la sur resend.com/dashboard → API Keys, puis :\n" +
      '  RESEND_API_KEY=re_xxx node scripts/configurer-resend.mjs',
  );
  process.exit(1);
}

async function api(chemin, options = {}) {
  const reponse = await fetch(API + chemin, {
    ...options,
    headers: {
      Authorization: `Bearer ${cle}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const texte = await reponse.text();
  let corps = null;
  try {
    corps = texte ? JSON.parse(texte) : null;
  } catch {
    corps = texte;
  }
  return { ok: reponse.ok, statut: reponse.status, corps };
}

function ligne(etape, texte, detail = "") {
  console.log(`\n${etape} ${texte}`);
  if (detail) console.log(detail);
}

// ---------------------------------------------------------------- verification de la cle

const moi = await api("/domains");
if (!moi.ok) {
  // Resend répond 400 sur une clé invalide, 401/403 sur une clé révoquée ou
  // expirée : les deux cas méritent le même message.
  if ([400, 401, 403].includes(moi.statut)) {
    console.error(
      `Cle refusée par Resend (HTTP ${moi.statut} : ${moi.corps?.message ?? "clé invalide"}).\n` +
        "Vérifie qu'elle est complète, qu'elle n'est pas expirée, et que le compte\n" +
        "n'a pas atteint sa limite d'envoi.",
    );
    process.exit(1);
  }
  console.error(`Resend a répondu en erreur (HTTP ${moi.statut}) :`, moi.corps);
  process.exit(1);
}
ligne("1.", `Cle acceptée par Resend.`);

// ---------------------------------------------------------------- domaine deja connu ?

const domaines = Array.isArray(moi.corps?.data) ? moi.corps.data : [];
const existant = domaines.find((d) => d.name === argDomaine);

if (existant) {
  ligne("2.", `Domaine ${argDomaine} déjà présent dans Resend (identifiant ${existant.id}).`);
} else {
  const ajout = await api("/domains", {
    method: "POST",
    body: JSON.stringify({ name: argDomaine }),
  });
  if (!ajout.ok) {
    console.error(`Resend a refusé le domaine (HTTP ${ajout.statut}) :`, ajout.corps);
    process.exit(1);
  }
  ligne("2.", `Domaine ${argDomaine} ajouté dans Resend.`);
}

// ---------------------------------------------------------------- etat et enregistrements DNS

// Le domaine vient peut-être d'être ajouté : Resend génère ses enregistrements
// de façon asynchrone, et l'objet renvoyé par le POST n'a pas toujours les
// bons. On relit donc la liste pour récupérer l'identifiant, puis le détail.
//
// Attention aux deux formes de réponse, qui diffèrent : la liste enveloppe
// dans `data`, le détail renvoie l'objet du domaine directement, avec
// `records` au premier niveau.
async function relireDomaine() {
  const liste = await api("/domains");
  if (!liste.ok) return null;
  const trouve = (Array.isArray(liste.corps?.data) ? liste.corps.data : []).find(
    (d) => d.name === argDomaine,
  );
  if (!trouve) return null;

  const detail = await api(`/domains/${trouve.id}`);
  if (!detail.ok) return trouve;
  const domaine = detail.corps?.data?.records ? detail.corps.data : detail.corps;
  return domaine?.name ? domaine : trouve;
}

const infos = await relireDomaine();
const enregistrement = infos?.records ?? [];

if (infos?.status === "verified") {
  ligne("3.", "Domaine déjà vérifié. Tu peux sauter la partie DNS.");
} else if (enregistrement.length === 0) {
  // Resend génère les enregistrements de façon asynchrone juste après l'ajout.
  // not_started avec des enregistrements vides, c'est ça en cours.
  ligne("3.", "Resend est en train de générer les enregistrements DNS pour ce domaine.");
  console.log(
    "\n  C'est quelques secondes. Relance dans un instant :\n" +
      "  node scripts/configurer-resend.mjs",
  );
} else {
  // not_started avec des enregistrements présents : ce n'est pas encore vérifié,
  // mais les enregistrements sont utilisables. Il ne faut pas les cacher.
  ligne(
    "3.",
    `À poser dans le DNS de ${argDomaine} — c'est la seule étape que je ne peux pas faire, ` +
      "elle est chez ton registrar :",
  );

  for (const r of enregistrement) {
    console.log(`\n  ${r.type}  ${r.name}`);
    console.log(`  ${r.value}`);
    if (r.priority !== null && r.priority !== undefined) console.log(`  priorité : ${r.priority}`);
  }

  console.log(
    "\n  Une fois posés, attends que Resend passe le domaine à « Verified », puis :\n" +
      "  node scripts/configurer-resend.mjs\n" +
      "\n  Astuce : un seul enregistrement MX suffit souvent, avec la racine du domaine\n" +
      "  comme nom, si ton registrar ne permet pas le sous-domaine du type _resend.",
  );
}

// ---------------------------------------------------------------- ce qui suit

console.log(
  [
    "",
    "────────────────────────────────────────────────────────────",
    "Ensuite :",
    "",
    "1. Attends que Resend affiche le domaine « Verified ». Relance :",
    "   node scripts/configurer-resend.mjs",
    "",
    "2. Ajoute ces secrets dans le dépôt plateforme-mindgraphixsolution",
    "   (Settings → Secrets and variables → Actions → New repository secret) :",
    "",
    "   RESEND_API_KEY        la clé que tu as utilisée ici",
    "   SUPABASE_SMTP_HOST    smtp.resend.com",
    "   SUPABASE_SMTP_PORT    465",
    "   SUPABASE_SMTP_USER    resend",
    "   SUPABASE_SMTP_PASS    la même clé Resend",
    `   SUPABASE_SMTP_ADMIN_EMAIL  ce que tu veux comme expéditeur, sur ${argDomaine}`,
    "",
    "3. Lance le workflow : Actions → Base de données MGS → Run workflow.",
    "   Il active le SMTP puis teste une inscription réelle.",
    "",
  ].join("\n"),
);
