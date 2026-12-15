// Vocabulaire de la page de liaison Google (account linking), partage entre la page et l'endpoint de
// decision : une seule definition, que le formulaire poste et que le serveur compare.

/** Ce que l'utilisateur decide sur la page de consentement. */
export const LINK_DECISION = {
  /** accepter : un code d'autorisation part chez Google */
  allow: 'allow',
  /** annuler : Google recoit error=access_denied */
  deny: 'deny',
  /** changer de compte : la session est fermee et la page de liaison se rouvre */
  switchAccount: 'switch',
} as const;
export type LinkDecision = (typeof LINK_DECISION)[keyof typeof LINK_DECISION];

/** Chemin de la page de liaison : seul retour accepte apres un changement de compte. */
export const LINK_PAGE_PATH = '/google/authorize';

/** Vrai si `back` ramene a la page de liaison du meme portail (chemin local, jamais une autre origine). */
export function isLinkPageReturn(back: string): boolean {
  return back === LINK_PAGE_PATH || back.startsWith(`${LINK_PAGE_PATH}?`);
}
