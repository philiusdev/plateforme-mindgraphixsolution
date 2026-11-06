"use client";

/**
 * Isole la panne d'un onglet de la console.
 *
 * Une erreur de rendu dans un panneau faisait tomber tout le tableau de bord :
 * l'operateur perdait la navigation, les autres onglets et l'etat de session
 * pour un seul composant fautif. La frontiere garde le panneau dans son etat
 * d'erreur et laisse le reste de l'ecran utilisable.
 *
 * `getDerivedStateFromError` ne rend que l'etat ; le journal passe par
 * `componentDidCatch`. Le bouton remet l'etat a zero, ce qui relance le rendu
 * des enfants sans recharger la page.
 */

import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  onReessayer?: () => void;
};

type State = {
  erreur: Error | null;
};

export class OngletErrorBoundary extends Component<Props, State> {
  state: State = { erreur: null };

  static getDerivedStateFromError(erreur: Error): State {
    return { erreur };
  }

  componentDidCatch(erreur: Error, info: ErrorInfo) {
    console.error("[admin] un onglet a echoue", erreur, info.componentStack);
  }

  reessayer = () => {
    this.setState({ erreur: null });
    this.props.onReessayer?.();
  };

  render() {
    if (this.state.erreur) {
      return (
        <div className="notice error" role="alert">
          <div className="stack">
            <strong>Cet onglet n&apos;a pas pu s&apos;afficher</strong>
            <p>
              Le reste du tableau de bord reste utilisable. Vous pouvez réessayer cet onglet
              sans recharger la page.
            </p>
            <details>
              <summary>Détails de l’erreur</summary>
              <code>{this.state.erreur.message.slice(0, 240)}</code>
            </details>
            <button type="button" className="ui-bouton" onClick={this.reessayer}>
              Réessayer cet onglet
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
