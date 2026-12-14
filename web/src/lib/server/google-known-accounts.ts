// Comptes que Google ne connait pas : HomeGraph a rendu 404 pour leur identifiant (compte jamais lie a
// Google Home, ou delie depuis l'app). On ne leur pousse plus rien : sans cela, chaque message d'un de
// leurs boitiers (chaque seconde d'une course, chaque battement) partait en echec chez Google et se
// rejouait au suivant (constate le 2026-12-14 avec le compte de revue, jamais lie).
// Google se manifeste a nouveau des qu'il utilise le compte (liaison, jeton renouvele, requete de
// l'app) : le compte redevient connu, et les envois reprennent.
// En memoire : apres un redemarrage, un compte non lie coute un seul 404 avant d'etre retenu ici.
const unknown = new Set<string>();

export const unknownToGoogle = (accountId: string): boolean => unknown.has(accountId);

/** HomeGraph ne connait pas ce compte. Rend true la premiere fois (de quoi le dire une fois au journal). */
export function markUnknownToGoogle(accountId: string): boolean {
  if (unknown.has(accountId)) return false;
  unknown.add(accountId);
  return true;
}

/** Google vient d'utiliser ce compte : il le connait. */
export function markKnownToGoogle(accountId: string): void { unknown.delete(accountId); }
