// Listes d'elements d'un boitier (contrat : family-contract.ts, BoxListDecl ; docs/FAMILLES.md) : ce
// qu'une valeur doit etre pour son schema. UNE seule definition, lue par le coeur (verification d'une
// liste publiee par un boitier ou envoyee par un utilisateur, device-families.ts) et par l'editeur du
// navigateur (element neuf, champ qui apparait, verification avant l'envoi). Le serveur verifie de
// toute facon : ce que fait le navigateur n'est qu'un confort.
//
// Fichier SANS dependance a l'execution (il part aussi dans le navigateur).
import { LIST_FIELD, WEEKDAY_PRESET, type BoxListDecl, type ListChoiceOption, type ListFieldDecl, type ListItem, type ListValue } from "./family-contract.js";
import type { LocalizedText } from "@isno-open/plugin-host/contract";

/** Ce qu'on verifie : une liste PUBLIEE par le boitier (la valeur d'un champ masque est ecartee, elle
 *  ne veut rien dire), ou une liste ENVOYEE par un utilisateur (un champ masque qui porte une valeur
 *  est refuse : le client l'a mal formee, et la famille la traduirait peut-etre). */
export const LIST_CHECK = { read: "read", write: "write" } as const;
export type ListCheck = (typeof LIST_CHECK)[keyof typeof LIST_CHECK];

/** Issue d'un envoi de liste (device-families.ts sendBoxList), DECIDEE une fois par le serveur : la
 *  route la rend telle quelle (`outcome`), et l'editeur du navigateur l'affiche sans la rededuire. */
export const LIST_SEND = { saved: "saved", refused: "refused", invalid: "invalid", offline: "offline", noAnswer: "noAnswer", relayDown: "relayDown", busy: "busy" } as const;
export type ListSendOutcome = (typeof LIST_SEND)[keyof typeof LIST_SEND];
export type ListSendResult =
  | { outcome: typeof LIST_SEND.saved }
  | { outcome: typeof LIST_SEND.refused; reason: LocalizedText }
  | { outcome: typeof LIST_SEND.invalid; error: string }
  // busy : un autre envoi de la meme liste attend encore la reponse du boitier
  | { outcome: typeof LIST_SEND.offline | typeof LIST_SEND.noAnswer | typeof LIST_SEND.relayDown | typeof LIST_SEND.busy };
export const isListSendOutcome = (v: unknown): v is ListSendOutcome => Object.values(LIST_SEND).some((o) => o === v);

/** Options des choix sans options fixes, par cle de champ, telles que le boitier les a donnees. */
export type ListOptions = Readonly<Record<string, readonly ListChoiceOption[]>>;
/** Element en cours d'edition (le navigateur garde aussi les valeurs des champs masques, pour les
 *  retrouver si le champ reapparait ; elles ne partent pas). */
export type DraftItem = Record<string, ListValue>;

/** Plus grand masque de jours (les 7 jours). */
export const WEEKDAYS_MAX = WEEKDAY_PRESET.all;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Ecart tolere sur le pas d'un nombre (les pas decimaux ne tombent pas juste en virgule flottante). */
const STEP_EPSILON = 1e-9;

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
/** Valeur PROPRE de l'objet (jamais une propriete heritee, comme `constructor`). */
const own = (o: Readonly<Record<string, unknown>>, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Une date du calendrier qui existe (pas de 31 fevrier). */
function isDate(v: string): boolean {
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** Options d'un choix : celles du schema, sinon celles que le boitier a donnees. */
export function choiceOptions(field: Extract<ListFieldDecl, { kind: typeof LIST_FIELD.choice }>, options: ListOptions): readonly ListChoiceOption[] {
  return field.options ?? (Object.hasOwn(options, field.key) ? options[field.key] ?? [] : []);
}

/** Valeur acceptable pour ce champ ? */
export function fieldFits(field: ListFieldDecl, options: ListOptions, v: unknown): v is ListValue {
  switch (field.kind) {
    case LIST_FIELD.number:
      return isFiniteNumber(v) && v >= field.min && v <= field.max && Math.abs((v - field.min) / field.step - Math.round((v - field.min) / field.step)) < STEP_EPSILON * Math.max(1, Math.abs(v / field.step));
    case LIST_FIELD.date: return typeof v === "string" && isDate(v);
    case LIST_FIELD.time: return typeof v === "string" && TIME_RE.test(v);
    case LIST_FIELD.weekdays: return isFiniteNumber(v) && Number.isInteger(v) && v >= 0 && v <= WEEKDAYS_MAX;
    case LIST_FIELD.choice: return typeof v === "string" && choiceOptions(field, options).some((o) => o.value === v);
    case LIST_FIELD.toggle: return typeof v === "boolean";
    case LIST_FIELD.text: return typeof v === "string" && v.length <= field.maxLength;
  }
}

/** Le champ est-il visible dans cet element ? Il l'est sans condition, ou quand le champ qui le commande
 *  (declare avant lui) est lui-meme visible et vaut l'une des valeurs attendues. */
export function fieldVisible(decl: BoxListDecl, item: Readonly<Record<string, unknown>>, field: ListFieldDecl): boolean {
  const w = field.visibleWhen;
  if (!w) return true;
  const ctl = decl.fields.find((f) => f.key === w.field);
  if (!ctl || !fieldVisible(decl, item, ctl)) return false;
  const v = own(item, w.field);
  return w.equals.some((e) => e === v);
}

/** La liste verifiee contre son schema : nombre d'elements, champs connus, chaque champ visible present
 *  et dans ses bornes (options connues pour un choix), champs masques sans valeur. Rend les elements
 *  reduits a leurs champs visibles, ou une erreur qui dit lequel et pourquoi. */
export function checkListItems(decl: BoxListDecl, options: ListOptions, raw: unknown, mode: ListCheck): { items: ListItem[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "liste d'elements attendue" };
  if (raw.length > decl.max) return { error: `${raw.length} elements, ${decl.max} au plus` };
  const items: ListItem[] = [];
  for (const [i, x] of raw.entries()) {
    const n = i + 1;
    if (!isRecord(x)) return { error: `element ${n} : objet attendu` };
    const unknown = Object.keys(x).find((k) => !decl.fields.some((f) => f.key === k));
    if (unknown !== undefined) return { error: `element ${n} : champ inconnu « ${unknown} »` };
    const out: Record<string, ListValue> = {};
    for (const f of decl.fields) {
      const v = own(x, f.key);
      // visibilite jugee sur les champs deja verifies (celui qui commande est declare avant)
      if (!fieldVisible(decl, out, f)) {
        if (v !== undefined && mode === LIST_CHECK.write) return { error: `element ${n} : champ « ${f.key} » masque, sans valeur` };
        continue;
      }
      if (v === undefined) return { error: `element ${n} : champ « ${f.key} » requis` };
      if (!fieldFits(f, options, v)) return { error: `element ${n} : valeur refusee pour « ${f.key} »` };
      out[f.key] = v;
    }
    items.push(out);
  }
  return { items };
}

/** Valeur d'un champ quand rien d'autre ne la donne (ni l'element, ni les valeurs par defaut). */
export function fieldFallback(field: ListFieldDecl, options: ListOptions, today: string): ListValue {
  switch (field.kind) {
    case LIST_FIELD.number: return field.min;
    case LIST_FIELD.date: return today;
    case LIST_FIELD.time: return "00:00";
    case LIST_FIELD.weekdays: return WEEKDAY_PRESET.all;
    case LIST_FIELD.choice: return choiceOptions(field, options)[0]?.value ?? "";
    case LIST_FIELD.toggle: return false;
    case LIST_FIELD.text: return "";
  }
}

/** Element pret a partir : ses champs visibles seulement, chacun avec sa valeur, a defaut la valeur par
 *  defaut du schema, a defaut celle de fieldFallback. Une valeur deja la est gardee telle quelle, meme
 *  fausse : c'est la verification qui le dira, pas une correction en silence. */
export function completeItem(decl: BoxListDecl, options: ListOptions, base: Readonly<Record<string, ListValue>>, today: string): DraftItem {
  const out: DraftItem = {};
  for (const f of decl.fields) {
    if (!fieldVisible(decl, out, f)) continue;
    const v = Object.hasOwn(base, f.key) ? base[f.key] : undefined;
    const d = decl.defaults && Object.hasOwn(decl.defaults, f.key) ? decl.defaults[f.key] : undefined;
    out[f.key] = v ?? (d !== undefined && fieldFits(f, options, d) ? d : fieldFallback(f, options, today));
  }
  return out;
}
