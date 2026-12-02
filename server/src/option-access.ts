// Registre des options declarees par les plugins, et le droit d'un compte vu par l'instance (voir options.ts).
import { loadConfig } from "./config.js";
import { asOptionDecl, optionBase, optionGranted, parseOffers, type OptionDecl, type OfferDecl } from "./options.js";

const declared = new Map<string, OptionDecl>();

/** Un plugin declare une option (appele par api.declareOption). Une option deja declaree est remplacee. */
export function declareOption(pluginId: string, raw: unknown): void {
  const d = asOptionDecl(raw, pluginId);
  declared.set(d.id, d);
}

export const declaredOptions = (): OptionDecl[] => [...declared.values()];

/** Les offres de la configuration. Une configuration refusee (mal formee, circulaire) ne donne AUCUNE
 *  offre : seule la base s'applique, et l'erreur est journalisee. Jamais un droit accorde par erreur. */
export function configuredOffers(): Map<string, OfferDecl> {
  try { return parseOffers(loadConfig()?.offers); }
  catch (e) { console.error(`[options] offres refusees : ${(e as Error).message}`); return new Map(); }
}

/** Qui dit l'offre que porte un compte (null : la base). Aucune souscription n'existe encore : par defaut,
 *  personne n'a d'offre. Celui qui tiendra les souscriptions (facturation) fournira ce resolveur, et rien
 *  d'autre ne changera. */
export type AccountOfferResolver = (accountId: string) => Promise<string | null>;
let resolveAccountOffer: AccountOfferResolver = async () => null;
export function setAccountOfferResolver(r: AccountOfferResolver): void { resolveAccountOffer = r; }

/** Le compte a-t-il droit a cette option ? Une option jamais declaree n'est accordee a personne. */
export async function optionGrantedFor(accountId: string, optionId: string): Promise<boolean> {
  const d = declared.get(optionId);
  if (!d) return false;
  return optionGranted(optionId, optionBase(d, loadConfig()?.options), configuredOffers(), await resolveAccountOffer(accountId));
}
