/**
 * Lecture/ecriture des moyens de paiement manuels d'un tenant client.
 *
 * La console MGS n'edite pas une base unique : chaque tenant garde ses
 * moyens dans SA propre base. Cette brique attache le contenu lu a son
 * descripteur (`public.site_paiements_config`) afin que la console puissent
 * lire/ecrire dans la bonne table/colonne de la bonne base.
 *
 * Deux formats pris en charge a ce jour :
 *  - 'table'           : `<schema>.<table>` porte les lignes
 *                        { id uuid, name, phone_number, instructions,
 *                          active, display_order }.
 *  - 'jsonb_settings'  : `<schema>.site_settings` id='main' porte les
 *                        colonnes payment_methods (jsonb array de codes)
 *                        et payment_wallets (jsonb {moov, wave, orange}).
 */

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const PROVIDERS_COUVERTS = ["ORANGE_MONEY", "MOOV", "WAVE"] as const;
export type Provider = (typeof PROVIDERS_COUVERTS)[number];

export const LIBELLE_PROVIDER: Record<Provider, string> = {
  ORANGE_MONEY: "Orange Money",
  MOOV: "Moov Money",
  WAVE: "Wave",
};

/** Normalisation retournee a la console, unifiee pour les deux formats. */
export type MethodePaiement = {
  id: string | null;
  nom: string;
  numero: string | null;
  instructions: string | null;
  active: boolean;
  ordre: number;
};

export type LecteurPaiements =
  | {
      support: true;
      editeur: "table";
      schema: string;
      table: string;
      /** Renseigne si le tenant peut ajouter/activer/desactiver librement. */
      lignes: MethodePaiement[];
    }
  | {
      support: true;
      editeur: "jsonb_settings";
      schema: string;
      /** Methodes actives parmi ORANGE_MONEY/MOOV/WAVE. */
      methodes: Record<Provider, boolean>;
      wallets: Partial<Record<Provider, string>>;
    }
  | { support: false; message: string };

const descriptorSchema = z.object({
  tenant_id: z.string().uuid(),
  schema_name: z.string().regex(/^[a-z_][a-z0-9_]*$/),
  editor_kind: z.enum(["table", "jsonb_settings"]),
  table_name: z.string().regex(/^[a-z_][a-z0-9_]*$/).nullable(),
});

/** Lit le descripteur. */
async function lireDescripteur(admin: SupabaseClient, tenantId: string) {
  const { data, error } = await admin
    .from("site_paiements_config")
    .select("tenant_id, schema_name, editor_kind, table_name")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) {
    throw new Error(`Descripteur illisible : ${error.message}`);
  }
  if (!data) return null;
  const parsed = descriptorSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Descripteur de moyens de paiement invalide.");
  }
  return parsed.data;
}

export async function lireMoyensPaiement(admin: SupabaseClient, tenantId: string): Promise<LecteurPaiements> {
  const descripteur = await lireDescripteur(admin, tenantId);
  if (!descripteur) {
    return { support: false, message: "Aucune configuration de paiement connue pour ce magasin. Ajoutez-le au descripteur `public.site_paiements_config`." };
  }
  const schema = descripteur.schema_name;

  if (descripteur.editor_kind === "table") {
    const table = descripteur.table_name!;
    const { data, error } = await admin
      .schema(schema as never)
      .from(table)
      .select("id, name, phone_number, instructions, active, display_order")
      .order("display_order", { ascending: true });
    if (error) {
      throw new Error(`Moyens de paiement illisibles : ${error.message}`);
    }
    const lignes: MethodePaiement[] = (data ?? []).map((ligne) => ({
      id: (ligne as Record<string, unknown>).id as string | null ?? null,
      nom: String((ligne as Record<string, unknown>).name ?? ""),
      numero: String((ligne as Record<string, unknown>).phone_number ?? "") || null,
      instructions: String((ligne as Record<string, unknown>).instructions ?? "") || null,
      active: Boolean((ligne as Record<string, unknown>).active),
      ordre: Number((ligne as Record<string, unknown>).display_order ?? 0) || 0,
    }));
    return { support: true, editeur: "table", schema, table, lignes };
  }

  const { data, error } = await admin
    .schema(schema as never)
    .from("site_settings")
    .select("payment_methods, payment_wallets")
    .eq("id", "main")
    .maybeSingle();
  if (error) {
    throw new Error(`Moyens de paiement illisibles (jsonb) : ${error.message}`);
  }
  const rawMethodes = Array.isArray(data?.payment_methods) ? data.payment_methods : [];
  const rawWallets = (data?.payment_wallets ?? {}) as Record<string, unknown>;
  const methodes: Record<Provider, boolean> = {
    ORANGE_MONEY: rawMethodes.includes("ORANGE_MONEY"),
    MOOV: rawMethodes.includes("MOOV"),
    WAVE: rawMethodes.includes("WAVE"),
  };
  const wallets: Partial<Record<Provider, string>> = {};
  if (typeof rawWallets.orange === "string") wallets.ORANGE_MONEY = rawWallets.orange;
  if (typeof rawWallets.moov === "string") wallets.MOOV = rawWallets.moov;
  if (typeof rawWallets.wave === "string") wallets.WAVE = rawWallets.wave;
  return { support: true, editeur: "jsonb_settings", schema, methodes, wallets };
}

const methodeTableSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  nom: z.string().trim().min(1).max(120),
  numero: z.string().trim().max(40).nullable(),
  instructions: z.string().trim().max(500).nullable(),
  active: z.boolean(),
  ordre: z.number().int().min(0).max(9999),
});
export type MethodeTableInput = z.infer<typeof methodeTableSchema>;

export async function ecrireMoyensPaiementTable(
  admin: SupabaseClient,
  tenantId: string,
  methodes: MethodeTableInput[],
) {
  const descripteur = await lireDescripteur(admin, tenantId);
  if (!descripteur || descripteur.editor_kind !== "table") {
    throw new Error("Ce tenant n'utilise pas le format table.");
  }
  const schema = descripteur.schema_name;
  const table = descripteur.table_name!;
  const normalise = methodes.map((m, index) => ({
    name: m.nom,
    phone_number: m.numero ?? "",
    instructions: m.instructions ?? "",
    active: m.active,
    display_order: index,
  }));
  const { error: erreurSuppression } = await admin
    .schema(schema as never)
    .from(table)
    .delete()
    .not("id", "is", null as never);
  if (erreurSuppression) {
    throw new Error(`Moyens de paiement indisponibles (remplacement impossible) : ${erreurSuppression.message}`);
  }
  if (!normalise.length) return { remplaces: 0 };
  const { error } = await admin.schema(schema as never).from(table).insert(normalise);
  if (error) {
    throw new Error(`Moyens de paiement non enregistrés : ${error.message}`);
  }
  return { remplaces: normalise.length };
}

export async function ecrireMoyensPaiementJsonb(
  admin: SupabaseClient,
  tenantId: string,
  methodes: Record<Provider, boolean>,
  wallets: Partial<Record<Provider, string>>,
) {
  const descripteur = await lireDescripteur(admin, tenantId);
  if (!descripteur || descripteur.editor_kind !== "jsonb_settings") {
    throw new Error("Ce tenant n'utilise pas le format jsonb.");
  }
  const schema = descripteur.schema_name;
  const { data, error: erreurLecture } = await admin
    .schema(schema as never)
    .from("site_settings")
    .select("id, payment_methods, payment_wallets")
    .eq("id", "main")
    .maybeSingle();
  if (erreurLecture || !data) {
    throw new Error("Paramètres du magasin illisibles pour enregistrer les moyens de paiement.");
  }
  const liste: string[] = [];
  if (methodes.ORANGE_MONEY) liste.push("ORANGE_MONEY");
  if (methodes.WAVE) liste.push("WAVE");
  if (methodes.MOOV) liste.push("MOOV");
  const walletsFinal: Record<string, string> = { ...((data.payment_wallets ?? {}) as Record<string, string>) };
  if (wallets.ORANGE_MONEY !== undefined) walletsFinal.orange = wallets.ORANGE_MONEY.trim();
  if (wallets.MOOV !== undefined) walletsFinal.moov = wallets.MOOV.trim();
  if (wallets.WAVE !== undefined) walletsFinal.wave = wallets.WAVE.trim();
  const { error } = await admin
    .schema(schema as never)
    .from("site_settings")
    .update({ payment_methods: liste, payment_wallets: walletsFinal })
    .eq("id", "main");
  if (error) {
    throw new Error(`Moyens de paiement non enregistrés (jsonb) : ${error.message}`);
  }
  return { methodes: liste, wallets: walletsFinal };
}
