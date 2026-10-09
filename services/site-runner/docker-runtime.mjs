const NOM_CONTENEUR = /^mgs-site-[0-9a-f-]{36}$/;

export async function arreterConteneurDocker(
  nom,
  executerCommande,
  journaliser = console.error,
  {
    tentatives = 3,
    pauseMs = 250,
    continuer = () => false,
    attendre = (delai) => new Promise((resolve) => setTimeout(resolve, delai)),
  } = {},
) {
  if (typeof nom !== "string" || !NOM_CONTENEUR.test(nom)) {
    throw new Error("Nom de conteneur Docker invalide.");
  }
  if (!Number.isInteger(tentatives) || tentatives < 1 || tentatives > 100 || !Number.isInteger(pauseMs) || pauseMs < 0) {
    throw new Error("Parametres de nettoyage Docker invalides.");
  }

  let arretConfirme = false;
  let suppressionConfirmee = false;
  for (let tentative = 0; tentative < tentatives; tentative += 1) {
    try {
      if (await executerCommande(["kill", nom]) === 0) arretConfirme = true;
    } catch (cause) {
      journaliser("[site-runner] Arret Docker impossible.", cause);
    }

    try {
      if (await executerCommande(["rm", "--force", nom]) === 0) suppressionConfirmee = true;
    } catch (cause) {
      journaliser("[site-runner] Suppression forcee du conteneur impossible.", cause);
    }
    if (!continuer()) return arretConfirme || suppressionConfirmee;
    if (tentative + 1 < tentatives) await attendre(pauseMs);
  }

  return false;
}
