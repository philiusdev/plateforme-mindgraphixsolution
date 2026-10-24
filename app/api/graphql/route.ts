import { NextResponse } from "next/server";
import { graphql } from "graphql";

import { graphqlSchema } from "@/lib/graphql/schema";
import {
  resolversQuery,
  resolversMutation,
  creerContexteGraphQL,
} from "@/lib/graphql/resolvers";

/**
 * Endpoint GraphQL unique de la plateforme MGS.
 *
 * POST /api/graphql
 *
 * Body : { query: "...", variables: {...} }
 *
 * Authentification : authenticateSite (clé + secret du site).
 *
 * Le rootValue contient les résolveurs Query et Mutation. Le contextValue
 * contient le contexte d'exécution (supabase, siteId, tenantId).
 */
export async function POST(request: Request) {
  const { contexte, error } = await creerContexteGraphQL(request);
  if (error) {
    return NextResponse.json({ errors: [{ message: error }] }, { status: 401 });
  }

  const { query, variables } = await request.json().catch(() => ({}));

  if (!query) {
    return NextResponse.json(
      { errors: [{ message: "Query GraphQL requise." }] },
      { status: 400 },
    );
  }

  try {
    const resultat = await graphql({
      schema: graphqlSchema,
      source: query,
      rootValue: { ...resolversQuery, ...resolversMutation },
      contextValue: contexte,
      variableValues: variables,
    });

    return NextResponse.json(resultat, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (erreur) {
    return NextResponse.json(
      { errors: [{ message: erreur instanceof Error ? erreur.message : String(erreur) }] },
      { status: 500 },
    );
  }
}