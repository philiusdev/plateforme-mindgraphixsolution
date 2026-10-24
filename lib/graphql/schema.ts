// Schéma GraphQL de la plateforme MGS.
//
// Complémentaire à l'API REST, GraphQL permet aux sites clients et à des
// développeurs tiers de récupérer exactement les données dont ils ont besoin,
// en une seule requête.

import { buildSchema } from "graphql";

export const graphqlSchema = buildSchema(`
  # -----------------------------------------------------------
  # Types principaux
  # -----------------------------------------------------------

  type Agence {
    id: ID!
    nom: String
    ville: String
    pays: String
    email: String
    telephone: String
    adresse: String
    horaires: String
    domaine: String
    boutonFlottant: BoutonFlottant
  }

  type BoutonFlottant {
    actif: Boolean!
    position: String
    numero: String
    libelle: String
  }

  type Prestation {
    id: ID!
    titre: String
    description: String
    prix: Float
    devise: String
    active: Boolean!
    planFacturation: String
  }

  type Offre {
    id: ID!
    titre: String
    description: String
    prix: Float
    devise: String
    active: Boolean!
  }

  type Abonnement {
    id: ID!
    plan: String
    statut: String
    dateDebut: String
    dateFin: String
    renouvellementAuto: Boolean!
  }

  type Demande {
    id: ID!
    sujet: String
    description: String
    statut: String
    priorite: String
    prix: Float
    devise: String
    dateCreation: String!
    dateMiseAJour: String
    clientEmail: String
    messages: [Message!]
  }

  type Message {
    id: ID!
    contenu: String!
    auteur: String!
    lu: Boolean!
    dateCreation: String!
  }

  type Facture {
    id: ID!
    numero: String
    montant: Float
    devise: String
    statut: String
    dateEcheance: String
    datePaiement: String
  }

  # -----------------------------------------------------------
  # Types de réponse paginée
  # -----------------------------------------------------------

  type ConnexionPrestations {
    prestations: [Prestation!]!
    total: Int!
  }

  type ConnexionDemandes {
    demandes: [Demande!]!
    total: Int!
  }

  # -----------------------------------------------------------
  # Mutations
  # -----------------------------------------------------------

  type Mutation {
    creerDemande(
      sujet: String!
      description: String!
      prestationId: ID
      clientEmail: String!
      clientTelephone: String
    ): Demande!

    repondreDemande(
      demandeId: ID!
      reponse: String!
      motif: String
    ): Demande!

    envoyerMessage(
      demandeId: ID!
      contenu: String!
    ): Message!
  }

  # -----------------------------------------------------------
  # Requêtes
  # -----------------------------------------------------------

  type Query {
    agence: Agence
    prestations(filtreActive: Boolean): ConnexionPrestations
    offres: [Offre!]!
    abonnement: Abonnement
    demandes(limite: Int = 50): ConnexionDemandes
    demande(id: ID!): Demande
    factures: [Facture!]!
    sante: String
    version: String
  }

  schema {
    query: Query
    mutation: Mutation
  }
`);