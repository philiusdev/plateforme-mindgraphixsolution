#!/usr/bin/env node
// Détection des doublons de comptes MGS — LECTURE SEULE, ne fusionne jamais.
//
// Ce script ne fait qu'une chose : lister les comptes qui RISQUENT d'être la même
// personne, afin qu'un humain décide. Il n'écrit rien, ne supprime rien, ne fusionne
// rien. Il ne contient volontairement aucun UPDATE ni aucun appel d'admin en
// écriture, pour que ce soit vérifiable d'un coup d'œil.
//
// Les « doublons » ne sont pas forcément des emails identiques : les données réelles
// contiennent des fautes de frappe (gamil.com, un "e" en trop). Une recherche
// par égalité stricte ne les verrait jamais. Ce script signale donc aussi les
// quasi-doublons.
//
// Usage : node scripts/detect-account-duplicates.mjs
// Sortie : rapport sur la sortie standard + rapport JSON dans scripts/rapport-doublons.json

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const ENV_PATH = path.resolve(process.cwd(), ".env.local");
const REPORT_PATH = path.resolve(process.cwd(), "scripts/rapport-doublons.json");

async function loadEnv(file) {
  let contenu;
  try {
    contenu = await readFile(file, "utf8");
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    console.error(
      code === "ENOENT"
        ? `Fichier introuvable : ${file}\nLance le script depuis la racine du projet plateforme.`
        : `Lecture impossible de ${file} : ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
  return Object.fromEntries(
    contenu
      .split("\n")
      .filter((line) => line.includes("=") && !line.trimStart().startsWith("#"))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
      }),
  );
}

const env = await loadEnv(ENV_PATH);
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/* ------------------------------------------------------------------ outils */

const norm = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");
const isBlank = (value) => !norm(value);

/** Distance de Levenshtein, pour repérer les fautes de frappe. */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length || !b.length) return Math.max(a.length, b.length);
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

const splitEmail = (email) => {
  const at = email.lastIndexOf("@");
  return at < 0 ? null : { local: email.slice(0, at), domain: email.slice(at + 1) };
};

/** Numéro normalisé : 0022676151863 et +226 76 15 18 63 doivent tomber pareils. */
function normPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  const local = digits.startsWith("00226") ? digits.slice(5) : digits.startsWith("226") ? digits.slice(3) : digits;
  return local.length === 8 ? `+226${local}` : `?${digits}`;
}

/** +226 suivi de 8 chiffres : le format burkinabè utilisé dans les données. */
function phoneIsWellFormed(value) {
  return /^226\d{8}$/.test(String(value ?? "").replace(/\D/g, ""));
}

const escapeCsv = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

/* ------------------------------------------------------- chargement (SELECT) */

console.log("Lecture des données (aucune écriture)…\n");

const accounts = new Map();

async function fetchAuthUsers() {
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000, page: 1 });
  if (error) throw new Error(`Lecture de auth.users impossible : ${error.message}`);
  return data?.users ?? [];
}

for (const user of await fetchAuthUsers()) {
  const email = norm(user.email);
  accounts.set(user.id, {
    id: user.id,
    email,
    phone: normPhone(user.phone),
    phoneRaw: user.phone || "",
    createdAt: user.created_at,
    stores: new Set(),
    sources: new Set(),
  });
}

// Chaque boutique a ses propres colonnes : royal_shop utilise `full_name` et
// `phone_number`, faso_mode utilise `name` et `phone`. Demander les mêmes colonnes
// aux deux ferait échouer la requête et la boutique serait ignorée en silence.
const stores = [
  {
    slug: "royal-shop",
    label: "Royal Shop",
    schema: "royal_shop",
    key: "user_id",
    profileColumns: ["id", "email", "phone_number", "full_name", "role"],
    orderColumns: ["id", "user_id", "contact_phone", "total", "status", "created_at"],
  },
  {
    slug: "faso-mode",
    label: "Faso Mode",
    schema: "faso_mode",
    key: "user_phone",
    profileColumns: ["id", "email", "phone", "name", "city", "role"],
    orderColumns: ["id", "user_phone", "customer_name", "total", "status", "created_at"],
  },
];

const storeData = {};

for (const store of stores) {
  const { data: profiles, error: profilesError } = await supabase
    .schema(store.schema)
    .from("profiles")
    .select(store.profileColumns.join(","));
  if (profilesError) {
    console.error(`  ${store.label} : profils illisibles (${profilesError.message}) — boutique ignorée.`);
    storeData[store.slug] = { profiles: [], orders: [] };
    continue;
  }

  for (const profile of profiles ?? []) {
    const email = norm(profile.email);
    const profilePhone = profile.phone ?? profile.phone_number ?? null;
    const account = accounts.get(profile.id);
    if (account) {
      account.stores.add(store.slug);
      account.sources.add(`${store.slug}.profiles`);
      if (!account.email) account.email = email;
      if (!account.phone) account.phone = normPhone(profilePhone);
    } else {
      // Un profil sans compte auth : signalé séparément, ce n'est pas fusionnable.
      accounts.set(`orphelin:${store.slug}:${profile.id}`, {
        id: profile.id,
        email,
        phone: normPhone(profilePhone),
        phoneRaw: profilePhone || "",
        createdAt: null,
        stores: new Set([store.slug]),
        sources: new Set([`${store.slug}.profiles(sans compte auth)`]),
        orphanProfile: true,
      });
    }
  }

  const { data: orders, error: ordersError } = await supabase
    .schema(store.schema)
    .from("orders")
    .select(store.orderColumns.join(","));
  if (ordersError) {
    console.error(`  ${store.label} : commandes illisibles (${ordersError.message}).`);
  }

  storeData[store.slug] = { profiles: profiles ?? [], orders: orders ?? [] };
  console.log(
    `  ${store.label} : ${profiles?.length ?? 0} profils, ${orders?.length ?? 0} commandes.`,
  );
}

/* ------------------------------------------------------------------ analyses */

const real = [...accounts.values()].filter((account) => !account.orphanProfile);
const orphanProfiles = [...accounts.values()].filter((account) => account.orphanProfile);

// 1. Doublons stricts : un même email sur plusieurs comptes.
const byEmail = new Map();
for (const account of real) {
  if (isBlank(account.email)) continue;
  if (!byEmail.has(account.email)) byEmail.set(account.email, []);
  byEmail.get(account.email).push(account);
}
const exactDuplicates = [...byEmail.entries()].filter(([, list]) => list.length > 1);

// 2. Quasi-doublons : faute de frappe sur le domaine ou la partie locale.
const nearDuplicates = [];
const emailsSeen = real.map((a) => a.email).filter((e) => !isBlank(e));
for (let i = 0; i < real.length; i += 1) {
  for (let j = i + 1; j < real.length; j += 1) {
    const a = real[i], b = real[j];
    if (isBlank(a.email) || isBlank(b.email) || a.email === b.email) continue;
    const pa = splitEmail(a.email), pb = splitEmail(b.email);
    if (!pa || !pb) continue;
    const localDistance = levenshtein(pa.local, pb.local);
    const domainDistance = levenshtein(pa.domain, pb.domain);
    const sameDomain = pa.domain === pb.domain;
    // Deux comptes @gmail.com ne sont pas des quasi-doublons pour autant que leurs
    // parties locales diffèrent. On ne compare les domaines que si les parties locales
    // se ressemblent, sinon chaque@gmail.com deviendrait « doublon » de chaqueautre@gmail.com.
    const nearLocal = localDistance <= 2;
    const nearDomain = !sameDomain && domainDistance <= 2 && localDistance <= 4;
    if (nearLocal || nearDomain) {
      nearDuplicates.push({
        a, b,
        raison: nearDomain
          ? `domaine proche : ${pa.domain} / ${pb.domain}`
          : `partie locale proche : ${pa.local} / ${pb.local}`,
        distance: { local: localDistance, domain: domainDistance },
      });
    }
  }
}

// 3. Doublons de téléphone : même numéro, comptes ou boutiques différents.
const byPhone = new Map();
for (const account of real) {
  if (!account.phone) continue;
  if (!byPhone.has(account.phone)) byPhone.set(account.phone, []);
  byPhone.get(account.phone).push(account);
}
const phoneDuplicates = [...byPhone.entries()].filter(([, list]) => list.length > 1);

// 4. Commandes orphelines : aucune façon de rattacher la commande à un compte.
const orphanOrders = [];
for (const store of stores) {
  const knownPhones = new Set(
    (storeData[store.slug].profiles ?? [])
      .map((p) => normPhone(p.phone ?? p.phone_number))
      .filter((p) => p && !p.startsWith("?")),
  );
  const knownIds = new Set(
    (storeData[store.slug].profiles ?? []).map((p) => p.id),
  );
  for (const order of storeData[store.slug].orders ?? []) {
    if (store.key === "user_id") {
      if (order.user_id && !knownIds.has(order.user_id)) {
        orphanOrders.push({ store: store.label, order, motif: "user_id sans profil correspondant" });
      }
    } else {
      const phone = normPhone(order.user_phone);
      if (!phone || phone.startsWith("?") || !knownPhones.has(phone)) {        orphanOrders.push({
          store: store.label,
          order,
          motif: phone?.startsWith("?")
            ? `numéro mal formé : ${order.user_phone}`
            : `aucun profil ne porte le numéro ${order.user_phone}`,
        });
      }
    }
  }
}

// 5. Comptes de test ou manifestement fictifs : à ne surtout pas fusionner.
const suspicious = real.filter((account) =>
  account.email.endsWith("@example.com")
  || /(^|[^0-9])0{6,}[^0-9]/.test(account.phoneRaw)
  || norm(account.phone) === "+22600000000",
);

/* -------------------------------------------------------------------- rapport */

const describe = (account) => ({
  id: account.id,
  email: account.email || "(vide)",
  telephone: account.phoneRaw || "(vide)",
  boutiques: [...account.stores].join(", ") || "(aucune)",
  sources: [...account.sources].join(", "),
});

const report = {
  genere_le: new Date().toISOString(),
  aucune_fusion_effectuee: true,
 Resume: {
    comptes_auth: real.length,
    profils_sans_compte_auth: orphanProfiles.length,
    doublons_email_stricts: exactDuplicates.length,
    quasi_doublons: nearDuplicates.length,
    doublons_telephone: phoneDuplicates.length,
    commandes_non_rattachees: orphanOrders.length,
    comptes_suspects: suspicious.length,
  },
  doublons_email_stricts: exactDuplicates.map(([email, list]) => ({ email, comptes: list.map(describe) })),
  quasi_doublons: nearDuplicates.map((d) => ({
    raison: d.raison,
    distance: d.distance,
    comptes: [describe(d.a), describe(d.b)],
  })),
  doublons_telephone: phoneDuplicates.map(([telephone, list]) => ({ telephone, comptes: list.map(describe) })),
  commandes_non_rattachees: orphanOrders.map((o) => ({
    boutique: o.store,
    commande: o.order.id,
    motif: o.motif,
    client: o.order.customer_name ?? null,
    contact: o.order.user_phone ?? o.order.user_id ?? null,
  })),
  comptes_suspects: suspicious.map(describe),
};

console.log("\n" + "=".repeat(72));
console.log("RAPPORT DE DÉTECTION — AUCUNE FUSION EFFECTUÉE");
console.log("=".repeat(72));

const r = report.Resume;
console.log(`\nComptes d'authentification lus        : ${r.comptes_auth}`);
console.log(`Profils sans compte d'authentification: ${r.profils_sans_compte_auth}`);
console.log(`Doublons stricts (email identique)    : ${r.doublons_email_stricts}`);
console.log(`Quasi-doublons (faute de frappe)      : ${r.quasi_doublons}`);
console.log(`Doublons de téléphone                 : ${r.doublons_telephone}`);
console.log(`Commandes non rattachées à un compte  : ${r.commandes_non_rattachees}`);
console.log(`Comptes manifestement fictifs         : ${r.comptes_suspects}`);

if (report.quasi_doublons.length) {
  console.log("\n--- Quasi-doublons : à vérifier à la main ---");
  for (const item of report.quasi_doublons) {
    console.log(`\n  ${item.raison}`);
    for (const account of item.comptes) {
      console.log(`    - ${account.email} | ${account.telephone} | ${account.boutiques} | via ${account.sources}`);
    }
  }
}

if (report.doublons_email_stricts.length) {
  console.log("\n--- Doublons stricts ---");
  for (const item of report.doublons_email_stricts) {
    console.log(`\n  ${item.email}`);
    for (const account of item.comptes) {
      console.log(`    - ${account.telephone} | ${account.boutiques} | via ${account.sources}`);
    }
  }
}

if (report.doublons_telephone.length) {
  console.log("\n--- Même téléphone, comptes différents ---");
  for (const item of report.doublons_telephone) {
    console.log(`\n  ${item.telephone}`);
    for (const account of item.comptes) {
      console.log(`    - ${account.email} | ${account.boutiques}`);
    }
  }
}

if (report.commandes_non_rattachees.length) {
  console.log("\n--- Commandes non rattachées à un compte ---");
  for (const item of report.commandes_non_rattachees) {
    console.log(`  ${item.boutique} / ${item.commande} : ${item.motif} (client : ${item.client ?? "?"})`);
  }
}

if (report.comptes_suspects.length) {
  console.log("\n--- Comptes manifestement fictifs : ne pas fusionner ---");
  for (const account of report.comptes_suspects) {
    console.log(`  ${account.email} | ${account.telephone}`);
  }
}

const lines = [
  ["compte", "email", "telephone", "boutiques", "sources"],
  ...real.map((a) => [a.id, a.email, a.phoneRaw, [...a.stores].join(" "), [...a.sources].join(" ")]),
];
try {
  await writeFile(REPORT_PATH, JSON.stringify(report, null, 2), "utf8");
  await writeFile(REPORT_PATH.replace(".json", "-comptes.csv"), lines.map(escapeCsv).join("\n"), "utf8");
} catch (error) {
  console.error(
    `Écriture du rapport impossible : ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}

console.log(`\nRapport JSON  : ${REPORT_PATH}`);
console.log(`Liste CSV     : ${REPORT_PATH.replace(".json", "-comptes.csv")}`);
console.log("\nRien n'a été modifié. Une fusion exige ta validation explicite, ligne par ligne.");
