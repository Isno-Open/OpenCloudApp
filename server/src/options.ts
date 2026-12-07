// Options et offres. Une OPTION est une fonction qu'un plugin declare comme activable a part. Une OFFRE,
// declaree dans la configuration de l'instance, regroupe des options et peut en inclure une autre. Un compte
// porte au plus une offre (aucune : la base). Le droit d'un compte sur une option : l'option est gratuite
// dans la base, ou son offre la contient, inclusions comprises. Le coeur ne connait aucune option ni offre
// en dur. Fonctions pures ; le registre et la lecture de la configuration sont dans option-access.ts.
import type { LocalizedText } from "./plugin-contract.js";

/** Ce que la base (un compte sans offre) donne d'une option. */
export const OPTION_BASE = { free: "free", off: "off" } as const;
export type OptionBase = (typeof OPTION_BASE)[keyof typeof OPTION_BASE];
export const isOptionBase = (v: unknown): v is OptionBase => Object.values(OPTION_BASE).some((p) => p === v);

/** Identifiant d'option : celui du plugin, un point, celui de l'option (une option ne deborde pas de son plugin). */
export const OPTION_ID_RE = /^[a-z0-9][a-z0-9-]{1,40}\.[a-z0-9][a-z0-9-]{0,40}$/;
/** Identifiant d'offre. */
export const OFFER_ID_RE = /^[a-z0-9][a-z0-9+-]{0,40}$/;

/** description : une phrase, montree au titulaire du compte (page Compte, « Modules »). */
export type OptionDecl = { id: string; label: LocalizedText; base: OptionBase; description?: LocalizedText };
export type OfferDecl = {
  id: string;
  label: LocalizedText;
  options: readonly string[];
  /** Offre incluse : toutes ses options (et celles qu'elle inclut) font partie de celle-ci. */
  includes?: string;
  /** Reference du prix chez le prestataire de paiement (ex. un identifiant de prix Stripe) ; facultative. */
  priceRef?: string;
};

const isText = (v: unknown): v is LocalizedText =>
  !!v && typeof v === "object" && typeof (v as LocalizedText).fr === "string" && !!(v as LocalizedText).fr
  && typeof (v as LocalizedText).en === "string" && !!(v as LocalizedText).en;

/** Verifie une option declaree par un plugin : elle doit etre de CE plugin. */
export function asOptionDecl(v: unknown, pluginId: string): OptionDecl {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!o || typeof o.id !== "string" || !OPTION_ID_RE.test(o.id) || !o.id.startsWith(`${pluginId}.`))
    throw new Error(`option invalide du plugin ${pluginId} : identifiant « ${pluginId}.<option> » attendu`);
  if (!isText(o.label)) throw new Error(`${o.id} : libelle fr et en requis`);
  if (!isOptionBase(o.base)) throw new Error(`${o.id} : base inconnue (free ou off)`);
  if (o.description !== undefined && !isText(o.description)) throw new Error(`${o.id} : description fr et en`);
  return { id: o.id, label: { fr: o.label.fr, en: o.label.en }, base: o.base,
    ...(isText(o.description) ? { description: { fr: o.description.fr, en: o.description.en } } : {}) };
}

/** Base effective d'une option : celle de la configuration (`options` : { "<option>": { "base": ... } }) si
 *  elle est lisible, sinon celle que le plugin declare. Une entree illisible ne ferme jamais une option. */
export function optionBase(decl: OptionDecl, rawConfig: unknown): OptionBase {
  const entry = rawConfig && typeof rawConfig === "object" ? (rawConfig as Record<string, unknown>)[decl.id] : undefined;
  const b = entry && typeof entry === "object" ? (entry as { base?: unknown }).base : undefined;
  return isOptionBase(b) ? b : decl.base;
}

/** Lit et verifie les offres de la configuration. Refuse (exception) : une offre mal formee, un
 *  identifiant en double, une inclusion vers une offre inconnue, et toute boucle d'inclusions. */
export function parseOffers(raw: unknown): Map<string, OfferDecl> {
  const offers = new Map<string, OfferDecl>();
  if (raw === undefined) return offers;
  if (!Array.isArray(raw)) throw new Error("offres : une liste est attendue");
  for (const v of raw) {
    const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    if (!o || typeof o.id !== "string" || !OFFER_ID_RE.test(o.id)) throw new Error("offre sans identifiant valable");
    if (offers.has(o.id)) throw new Error(`offre ${o.id} declaree deux fois`);
    if (!isText(o.label)) throw new Error(`offre ${o.id} : libelle fr et en requis`);
    if (!Array.isArray(o.options) || !o.options.every((x) => typeof x === "string" && OPTION_ID_RE.test(x)))
      throw new Error(`offre ${o.id} : options invalides`);
    if (o.includes !== undefined && (typeof o.includes !== "string" || !OFFER_ID_RE.test(o.includes))) throw new Error(`offre ${o.id} : inclusion invalide`);
    if (o.priceRef !== undefined && (typeof o.priceRef !== "string" || !o.priceRef)) throw new Error(`offre ${o.id} : reference de prix invalide`);
    offers.set(o.id, {
      id: o.id, label: { fr: o.label.fr, en: o.label.en }, options: o.options as string[],
      ...(o.includes !== undefined ? { includes: o.includes } : {}), ...(o.priceRef !== undefined ? { priceRef: o.priceRef } : {}),
    });
  }
  for (const o of offers.values()) {
    const seen = new Set<string>([o.id]);
    for (let cur = o.includes; cur !== undefined; cur = offers.get(cur)?.includes) {
      if (!offers.has(cur)) throw new Error(`offre ${o.id} : inclut ${cur}, inconnue`);
      if (seen.has(cur)) throw new Error(`offres : boucle d'inclusions depuis ${o.id}`);
      seen.add(cur);
    }
  }
  return offers;
}

/** Toutes les options d'une offre, celles des offres incluses comprises. Les offres doivent venir de
 *  parseOffers (sans boucle) ; une offre inconnue n'a aucune option. */
export function offerOptions(offers: ReadonlyMap<string, OfferDecl>, offerId: string | null): Set<string> {
  const out = new Set<string>();
  for (let cur = offerId ?? undefined; cur !== undefined; ) {
    const o = offers.get(cur);
    if (!o) break;
    for (const x of o.options) out.add(x);
    cur = o.includes;
  }
  return out;
}

/** Le droit d'un compte sur une option : gratuite dans la base, ou contenue dans l'offre du compte. */
export const optionGranted = (optionId: string, base: OptionBase, offers: ReadonlyMap<string, OfferDecl>, accountOffer: string | null): boolean =>
  base === OPTION_BASE.free || offerOptions(offers, accountOffer).has(optionId);
