/**
 * Reponses rapides de la console : bibliotheque statique de textes types que
 * l'operateur insere dans le brouillon du composer d'un fil agence, relit,
 * modifie puis envoie avec le bouton existant. Aucune personnalisation, aucun
 * stockage, aucun envoi automatique : le texte choisit remplit le champ et
 * rien ne part sans le geste Envoyer du formulaire.
 *
 * Seule variable supportee : `{reference}`, substituee par la reference de la
 * demande affichee quand elle est connue. Une variable absente ou inconnue
 * reste visible telle quelle dans le brouillon, pour etre corrigee a la
 * relecture plutot que devinee.
 */

export type ReponseRapide = {
  id: string;
  libelle: string;
  texte: string;
};

export const REPONSES_RAPIDES: readonly ReponseRapide[] = [
  {
    id: "accuse-reception",
    libelle: "Accusé de réception",
    texte: "Bonjour, merci pour votre message. Nous l’avons bien reçu et nous revenons vers vous très bientôt.",
  },
  {
    id: "demande-recue-reference",
    libelle: "Demande reçue (référence)",
    texte: "Bonjour, merci pour votre message concernant {reference}. Nous l’avons bien reçu et nous nous en occupons.",
  },
  {
    id: "info-complementaire",
    libelle: "Information complémentaire",
    texte: "Bonjour, merci pour votre message. Pour continuer, il nous manque une information : pouvez-vous nous la préciser ici ? Merci d’avance.",
  },
  {
    id: "devis-envoye",
    libelle: "Devis envoyé",
    texte: "Bonjour, votre devis {reference} est prêt. Vous pouvez le consulter et le signer depuis votre espace. Dites-nous si vous avez des questions.",
  },
  {
    id: "relance-devis",
    libelle: "Relance devis",
    texte: "Bonjour, je me permets de revenir vers vous au sujet de votre devis {reference}. Avez-vous pu le consulter ? Nous restons à votre disposition pour toute question.",
  },
  {
    id: "en-cours",
    libelle: "En cours de traitement",
    texte: "Bonjour, votre demande est en cours de traitement. Nous vous tenons au courant dès que nous avons du nouveau.",
  },
  {
    id: "un-peu-de-temps",
    libelle: "Encore un peu de temps",
    texte: "Bonjour, merci pour votre patience. Nous avons besoin d’un peu plus de temps et nous revenons vers vous dès que possible.",
  },
  {
    id: "livraison",
    libelle: "Livraison",
    texte: "Bonjour, le travail est terminé et livré. Vous pouvez le consulter depuis votre espace. Merci de nous dire si tout fonctionne bien de votre côté.",
  },
  {
    id: "remerciement",
    libelle: "Merci + WhatsApp",
    texte: "Merci beaucoup pour votre retour ! N’hésitez pas à nous écrire ici ou sur WhatsApp si vous avez la moindre question. Belle journée !",
  },
  {
    id: "cloture",
    libelle: "Merci, à bientôt",
    texte: "Merci pour votre confiance ! Nous sommes ravis d’avoir pu vous aider. À très bientôt.",
  },
];

const PLAFOND_COMPOSER = 2000;

export function remplirReponseRapide(texte: string, variables: { reference?: string }): string {
  const reference = variables.reference?.trim();
  if (!reference) return texte;
  return texte.replaceAll("{reference}", reference);
}

export function insererReponseRapide(brouillon: string, texte: string): string {
  const base = brouillon.replace(/\s+$/, "");
  const fusion = base ? `${base}\n\n${texte}` : texte;
  return fusion.slice(0, PLAFOND_COMPOSER);
}
