// Evenements des boitiers pour les modules (module-contract.ts, BOX_EVENT). Le relais (device-families.ts)
// signale ce qu'il vient d'appliquer ; les ordres relayes sont signales par celui qui les publie
// (account-actions.ts, Google Home). Un module s'inscrit par api.onBoxEvent et ne recoit que des evenements
// rattaches a un compte : un boitier sans compte (oublie, jamais appaire) ne regarde personne.
// Pas d'import du magasin ici : le registre des familles (device-families.ts) importe ce module, et les plugins
// de famille s'eprouvent contre ce registre sans avoir le magasin (mongodb, better-sqlite3). C'est le magasin
// qui se branche a son demarrage (store.ts, init).
import type { BoxEvent } from "./module-contract.js";

/** Un evenement tel que le relais le connait : sans le compte, qu'il ne lit pas dans le message. */
type WithoutAccount<T> = T extends unknown ? Omit<T, "account"> : never;
export type RelayEvent = WithoutAccount<BoxEvent>;

type Listener = (e: BoxEvent) => unknown;
const listeners: Listener[] = [];
/** Un module s'inscrit (api.onBoxEvent). */
export function onBoxEvent(l: Listener): void { listeners.push(l); }

/** Qui possede un boitier : le magasin, une fois initialise (il s'inscrit ici), ou les essais. Avant : personne,
 *  et un evenement sans compte n'est remis a aucun module. */
let ownerOf: (box: string) => Promise<string | null> = () => Promise.resolve(null);
export function setBoxOwnerResolver(r: (box: string) => Promise<string | null>): void { ownerOf = r; }
/** Oublie les inscrits (essais). */
export function clearBoxEventListeners(): void { listeners.length = 0; }

const report = (e: unknown): void => console.error("[modules] evenement de boitier :", e instanceof Error ? e.message : e);

/** Remet l'evenement a chaque module inscrit. Un module qui leve une erreur (ou dont la promesse echoue) est
 *  journalise : il ne prive pas les autres de l'evenement, ni le relais de son travail. */
export function dispatchBoxEvent(e: BoxEvent): void {
  for (const l of listeners) {
    try { const r = l(e); if (r instanceof Promise) r.catch(report); } catch (err) { report(err); }
  }
}

/** Le relais vient d'appliquer un fait : on cherche le compte du boitier, puis on remet l'evenement. Personne
 *  d'inscrit : rien a chercher. */
export function emitRelayEvent(e: RelayEvent): void {
  if (listeners.length === 0) return;
  let owner: Promise<string | null>;
  try { owner = ownerOf(e.box); } catch (err) { report(err); return; }
  owner.then((account) => {
    if (!account) return;
    const full: BoxEvent = { ...e, account };
    dispatchBoxEvent(full);
  }).catch(report);
}
