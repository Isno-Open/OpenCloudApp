// Registre des FAMILLES de boitiers (contrat : family-contract.ts, docs/FAMILLES.md) et etat vu des
// boitiers. Le coeur ne connait aucune famille en dur : chacune est declaree par un plugin. Tout ce
// qu'un plugin declare ou rend (famille, faits, commandes) est VERIFIE ici avant d'etre pris : c'est du
// code venu d'ailleurs, et c'est le coeur qui garde l'isolation des boitiers.
import { SETTING_KIND, TEXT_FORMAT, type LocalizedText, type SettingValue } from "./plugin-contract.js";
import { asIcon } from "./icons.js";
import {
  FAMILY_CONTRACT, CONTROL, UPDATE_PERCENT_MAX, FACT, EVENT_LEVEL, DEVICE_SETTING, KIND_PLACE, BOX_FILE_TYPE, LIST_FIELD,
  type BoxListDecl, type ListFieldDecl, type ListChoiceOption, type ListItem, type ListValue, type ListVisibleWhen,
  type BoxFileDecl, type FeatureDecl, type ControlDecl, type ControlValue, type CommandTarget, type EventLevel, type Fact, type FamilyDecl, type KindDecl, type BoxHealth, type BoxNetwork, type UpdateProgress, type BoxControlDecl, type DeviceSettingField, type DevicesField,
} from "./family-contract.js";
import { checkListItems, fieldFits, LIST_CHECK, LIST_SEND, type ListOptions, type ListSendResult } from "./record-list.js";
import { emitRelayEvent } from "./box-events.js";
import { BOX_EVENT } from "./module-contract.js";
export { LIST_SEND, type ListSendResult } from "./record-list.js";

/** Identifiant de famille = champ `firmware` d'un boitier ; racine de topics ; identifiants internes. */
export const FAMILY_ID_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
export const TOPIC_ROOT_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** Identifiant d'un boitier (CN de son certificat), d'un appareil, d'un type, d'un controle. */
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Un chemin de commande : segments simples, sans joker MQTT ni remontee. */
const PATH_RE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+){0,7}$/;
const PATH_MAX = 128;
const PAYLOAD_MAX = 512;
/** Nom d'un boitier (portail, /lier et renommage : 60 caracteres). */
export const BOX_NAME_MAX = 60;
const TEXT_MAX = 200;
const EVENTS_MAX = 50;
/** Explication d'un onglet (hint) : quelques phrases, plus qu'un libelle. */
const HINT_MAX = 600;
const isHint = (v: unknown): v is LocalizedText =>
  isObj(v) && typeof v.fr === "string" && !!v.fr && v.fr.length <= HINT_MAX && typeof v.en === "string" && !!v.en && v.en.length <= HINT_MAX;
/** Fichier rendu par un boitier (sa sauvegarde : 24 appareils, trames comprises, tiennent en 24 Ko). */
export const BOX_FILE_MAX = 64 * 1024;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const isText = (v: unknown): v is LocalizedText =>
  isObj(v) && typeof v.fr === "string" && !!v.fr && v.fr.length <= TEXT_MAX && typeof v.en === "string" && !!v.en && v.en.length <= TEXT_MAX;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function asControl(v: unknown, where: string): ControlDecl {
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id)) throw new Error(`${where} : controle sans identifiant valable`);
  const id = v.id, at = `${where}/${id}`;
  if (!isText(v.label)) throw new Error(`${at} : libelle fr et en requis`);
  const label = v.label;
  switch (v.kind) {
    case CONTROL.action: {
      const icon = v.icon === undefined ? null : asIcon(v.icon);
      if (v.icon !== undefined && !icon) throw new Error(`${at} : icone invalide`);
      if (v.confirm !== undefined && !isText(v.confirm)) throw new Error(`${at} : confirmation fr et en`);
      if (v.secure !== undefined && v.secure !== true) throw new Error(`${at} : secure vaut true ou est absent`);
      return { kind: CONTROL.action, id, label, ...(icon ? { icon } : {}), ...(v.confirm !== undefined ? { confirm: v.confirm } : {}), ...(v.secure === true ? { secure: true } : {}) };
    }
    case CONTROL.toggle: return { kind: CONTROL.toggle, id, label };
    case CONTROL.setpoint:
      if (!isNum(v.min) || !isNum(v.max) || !isNum(v.step) || v.step <= 0 || v.min >= v.max || typeof v.unit !== "string" || v.unit.length > 16)
        throw new Error(`${at} : consigne mal bornee (min < max, pas > 0, unite)`);
      return { kind: CONTROL.setpoint, id, label, min: v.min, max: v.max, step: v.step, unit: v.unit };
    case CONTROL.position:
      if (typeof v.settable !== "boolean") throw new Error(`${at} : position reglable ou non (settable)`);
      return { kind: CONTROL.position, id, label, settable: v.settable };
    case CONTROL.reading: {
      if (v.unit !== undefined && (typeof v.unit !== "string" || v.unit.length > 16)) throw new Error(`${at} : unite invalide`);
      if ((v.alertBelow !== undefined && !isNum(v.alertBelow)) || (v.alertAbove !== undefined && !isNum(v.alertAbove))) throw new Error(`${at} : seuil invalide`);
      return { kind: CONTROL.reading, id, label,
        ...(typeof v.unit === "string" ? { unit: v.unit } : {}),
        ...(isNum(v.alertBelow) ? { alertBelow: v.alertBelow } : {}),
        ...(isNum(v.alertAbove) ? { alertAbove: v.alertAbove } : {}) };
    }
    default: throw new Error(`${at} : controle inconnu « ${String(v.kind)} »`);
  }
}

/** Natures de reglage permises sur un appareil : pas de secret, d'image ni de JSON libre sur un boitier. */
const DEVICE_SETTING_KINDS: readonly string[] = [SETTING_KIND.number, SETTING_KIND.toggle, SETTING_KIND.choice, SETTING_KIND.text, DEVICE_SETTING.devices];
/** Plus longue liste d'appareils choisis (borne de taille, le boitier a ses propres limites). */
const PICKED_DEVICES_MAX = 64;
const TEXT_SETTING_MAX = 200;

function asSetting(v: unknown, where: string): DeviceSettingField {
  if (!isObj(v) || typeof v.key !== "string" || !NAME_RE.test(v.key)) throw new Error(`${where} : reglage sans cle valable`);
  const key = v.key, at = `${where}/reglage ${key}`;
  if (!isText(v.label)) throw new Error(`${at} : libelle fr et en requis`);
  if (typeof v.kind !== "string" || !DEVICE_SETTING_KINDS.includes(v.kind)) throw new Error(`${at} : nature « ${String(v.kind)} » non permise sur un appareil`);
  const base = { key, label: v.label, ...(isText(v.hint) ? { hint: v.hint } : {}) };
  switch (v.kind) {
    case SETTING_KIND.number:
      if (!isNum(v.min) || !isNum(v.max) || v.min >= v.max) throw new Error(`${at} : bornes min < max requises`);
      return { ...base, kind: SETTING_KIND.number, min: v.min, max: v.max };
    case SETTING_KIND.toggle: return { ...base, kind: SETTING_KIND.toggle };
    case SETTING_KIND.choice: {
      const opts = Array.isArray(v.options) ? v.options : [];
      if (opts.length === 0 || !opts.every((o) => isObj(o) && typeof o.value === "string" && o.value.length <= 64 && isText(o.label))) throw new Error(`${at} : options valeur et libelle requises`);
      return { ...base, kind: SETTING_KIND.choice, options: opts as { value: string; label: LocalizedText }[] };
    }
    case DEVICE_SETTING.devices: {
      const kinds = Array.isArray(v.kinds) ? v.kinds : [];
      if (kinds.length === 0 || !kinds.every((k) => typeof k === "string" && NAME_RE.test(k))) throw new Error(`${at} : types choisissables requis`);
      return { ...base, kind: DEVICE_SETTING.devices, kinds: kinds as string[] };
    }
    default:
      if (!isNum(v.maxLength) || v.maxLength < 1 || v.maxLength > TEXT_SETTING_MAX) throw new Error(`${at} : longueur maximale de 1 a ${TEXT_SETTING_MAX}`);
      return { ...base, kind: SETTING_KIND.text, format: TEXT_FORMAT.plain, maxLength: v.maxLength };
  }
}

/** Valeur acceptable pour ce reglage ? */
function settingFits(f: DeviceSettingField, v: unknown): v is SettingValue {
  switch (f.kind) {
    case SETTING_KIND.number: return isNum(v) && v >= f.min && v <= f.max;
    case SETTING_KIND.toggle: return typeof v === "boolean";
    case SETTING_KIND.choice: return typeof v === "string" && f.options.some((o) => o.value === v);
    case SETTING_KIND.text: return typeof v === "string" && v.length <= f.maxLength;
    // forme seulement : l'existence des appareils se verifie a l'enregistrement (pickedDevicesOk), un
    // boitier pouvant annoncer une centrale avant ses membres
    case DEVICE_SETTING.devices: return Array.isArray(v) && v.length <= PICKED_DEVICES_MAX && v.every((x) => typeof x === "string" && NAME_RE.test(x)) && new Set(v).size === v.length;
    default: return false;
  }
}

function asKind(v: unknown, family: string): KindDecl {
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id)) throw new Error(`famille ${family} : type sans identifiant valable`);
  const at = `famille ${family}, type ${v.id}`;
  if (!isText(v.label)) throw new Error(`${at} : nom fr et en requis`);
  const icon = asIcon(v.icon);
  if (!icon) throw new Error(`${at} : icone invalide`);
  if (!Array.isArray(v.controls) || v.controls.length === 0) throw new Error(`${at} : au moins un controle`);
  const controls = v.controls.map((c) => asControl(c, at));
  if (new Set(controls.map((c) => c.id)).size !== controls.length) throw new Error(`${at} : deux controles ont le meme identifiant`);
  const settings = v.settings === undefined ? [] : Array.isArray(v.settings) ? v.settings.map((x) => asSetting(x, at)) : null;
  if (!settings) throw new Error(`${at} : reglages en liste`);
  if (new Set(settings.map((x) => x.key)).size !== settings.length) throw new Error(`${at} : deux reglages ont la meme cle`);
  if (v.place !== undefined && v.place !== KIND_PLACE.home && v.place !== KIND_PLACE.box) throw new Error(`${at} : emplacement « ${String(v.place)} » inconnu`);
  if (v.place === KIND_PLACE.box && !isText(v.group)) throw new Error(`${at} : sur la page du boitier, un onglet (group fr et en) requis`);
  if (v.hint !== undefined && v.place !== KIND_PLACE.box) throw new Error(`${at} : explication (hint) seulement pour un onglet de la page du boitier`);
  if (v.hint !== undefined && !isHint(v.hint)) throw new Error(`${at} : explication (hint) en fr et en, ${HINT_MAX} caracteres au plus`);
  const place = v.place === KIND_PLACE.box && isText(v.group) ? { place: KIND_PLACE.box, group: v.group, ...(isHint(v.hint) ? { hint: v.hint } : {}) } : {};
  return { id: v.id, label: v.label, icon, controls, ...(settings.length ? { settings } : {}), ...place };
}

function asBoxControl(v: unknown, family: string): BoxControlDecl {
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id)) throw new Error(`famille ${family} : action du boitier sans identifiant valable`);
  if (!isText(v.label)) throw new Error(`famille ${family}, action ${v.id} : libelle fr et en requis`);
  if (v.confirm !== undefined && !isText(v.confirm)) throw new Error(`famille ${family}, action ${v.id} : confirmation fr et en`);
  if (v.update !== undefined && v.update !== true) throw new Error(`famille ${family}, action ${v.id} : update vaut true ou est absent`);
  return { id: v.id, label: v.label, ...(isText(v.confirm) ? { confirm: v.confirm } : {}), ...(v.update === true ? { update: true } : {}) };
}

/** Version d'un firmware telle qu'une famille l'ecrit (« 0.2.21 », « 0.2.21-test171 ») : un texte court,
 *  sans espace ni balisage. Le coeur ne la compare pas, il la montre. */
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/;

function asFeature(v: unknown, family: string): FeatureDecl {
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id)) throw new Error(`famille ${family} : fonction sans identifiant valable`);
  if (!isText(v.label)) throw new Error(`famille ${family}, fonction ${v.id} : libelle fr et en requis`);
  if (typeof v.since !== "string" || !VERSION_RE.test(v.since)) throw new Error(`famille ${family}, fonction ${v.id} : version qui l'apporte (since) invalide « ${String(v.since)} »`);
  return { id: v.id, label: v.label, since: v.since };
}

function asBoxFile(v: unknown, family: string): BoxFileDecl {
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id)) throw new Error(`famille ${family} : fichier du boitier sans identifiant valable`);
  if (!isText(v.label)) throw new Error(`famille ${family}, fichier ${v.id} : libelle fr et en requis`);
  const type = Object.values(BOX_FILE_TYPE).find((t) => t === v.type);
  if (!type) throw new Error(`famille ${family}, fichier ${v.id} : type « ${String(v.type)} » inconnu`);
  return { id: v.id, label: v.label, type };
}

// ── Listes du boitier (boxLists) : schema declare par la famille, verifie ici une fois pour toutes ──
/** Plus longue liste d'un boitier, plus grand nombre de champs d'un element, d'options d'un choix. */
export const LIST_ITEMS_MAX = 64;
const LIST_FIELDS_MAX = 16;
const LIST_OPTIONS_MAX = 128;
const LIST_UNIT_MAX = 16;
/** Charge d'un envoi de liste : la liste entiere part en un message (16 programmes de volets en JSON
 *  tiennent en 2 Ko), plus large que celle d'une commande (PAYLOAD_MAX). */
export const LIST_PAYLOAD_MAX = 8 * 1024;
const LIST_FIELD_KINDS: readonly string[] = Object.values(LIST_FIELD);

/** Options d'un choix : valeur courte, libelle fr et en, intertitre eventuel ; valeurs uniques. */
function asChoiceOptions(v: unknown): ListChoiceOption[] | null {
  if (!Array.isArray(v) || v.length > LIST_OPTIONS_MAX) return null;
  const out: ListChoiceOption[] = [];
  for (const o of v) {
    if (!isObj(o) || typeof o.value !== "string" || !o.value || o.value.length > 64 || !isText(o.label)) return null;
    if (o.group !== undefined && !isText(o.group)) return null;
    out.push({ value: o.value, label: o.label, ...(isText(o.group) ? { group: o.group } : {}) });
  }
  return new Set(out.map((o) => o.value)).size === out.length ? out : null;
}

function asListField(v: unknown, at: string, before: readonly ListFieldDecl[]): ListFieldDecl {
  if (!isObj(v) || typeof v.key !== "string" || !NAME_RE.test(v.key)) throw new Error(`${at} : champ sans cle valable`);
  const key = v.key, here = `${at}/champ ${key}`;
  if (!isText(v.label)) throw new Error(`${here} : libelle fr et en requis`);
  if (typeof v.kind !== "string" || !LIST_FIELD_KINDS.includes(v.kind)) throw new Error(`${here} : nature « ${String(v.kind)} » inconnue`);
  if (v.hint !== undefined && !isText(v.hint)) throw new Error(`${here} : aide fr et en`);
  if (v.short !== undefined && !isText(v.short)) throw new Error(`${here} : libelle court fr et en`);
  let visibleWhen: ListVisibleWhen | undefined;
  if (v.visibleWhen !== undefined) {
    const w = v.visibleWhen;
    // le champ qui commande est declare AVANT (pas de boucle), et c'est un choix ou une case
    const ctl = isObj(w) ? before.find((f) => f.key === w.field) : undefined;
    if (!isObj(w) || !ctl || (ctl.kind !== LIST_FIELD.choice && ctl.kind !== LIST_FIELD.toggle)) throw new Error(`${here} : visibilite liee a un choix ou une case declares avant lui`);
    const equals = Array.isArray(w.equals) ? w.equals : [];
    // valeurs attendues : de la forme du champ qui commande, et parmi ses options quand elles sont fixes
    const fits = (x: unknown): x is ListValue => ctl.kind === LIST_FIELD.toggle ? typeof x === "boolean"
      : typeof x === "string" && (ctl.options === undefined || fieldFits(ctl, {}, x));
    if (equals.length === 0 || !equals.every(fits)) throw new Error(`${here} : valeurs de visibilite absentes ou impossibles pour « ${ctl.key} »`);
    visibleWhen = { field: ctl.key, equals: equals.filter(fits) };
  }
  const base = { key, label: v.label, ...(isText(v.hint) ? { hint: v.hint } : {}), ...(isText(v.short) ? { short: v.short } : {}), ...(visibleWhen ? { visibleWhen } : {}) };
  switch (v.kind) {
    case LIST_FIELD.number:
      if (!isNum(v.min) || !isNum(v.max) || !isNum(v.step) || v.step <= 0 || v.min >= v.max) throw new Error(`${here} : nombre mal borne (min < max, pas > 0)`);
      if (v.unit !== undefined && (typeof v.unit !== "string" || v.unit.length > LIST_UNIT_MAX)) throw new Error(`${here} : unite invalide`);
      return { ...base, kind: LIST_FIELD.number, min: v.min, max: v.max, step: v.step, ...(typeof v.unit === "string" ? { unit: v.unit } : {}) };
    case LIST_FIELD.date: return { ...base, kind: LIST_FIELD.date };
    case LIST_FIELD.time: return { ...base, kind: LIST_FIELD.time };
    case LIST_FIELD.weekdays: return { ...base, kind: LIST_FIELD.weekdays };
    case LIST_FIELD.toggle: return { ...base, kind: LIST_FIELD.toggle };
    case LIST_FIELD.choice: {
      if (v.options === undefined) return { ...base, kind: LIST_FIELD.choice };
      const options = asChoiceOptions(v.options);
      if (!options || options.length === 0) throw new Error(`${here} : options valeur et libelle, uniques`);
      return { ...base, kind: LIST_FIELD.choice, options };
    }
    default:
      if (!isNum(v.maxLength) || !Number.isInteger(v.maxLength) || v.maxLength < 1 || v.maxLength > TEXT_SETTING_MAX) throw new Error(`${here} : longueur maximale de 1 a ${TEXT_SETTING_MAX}`);
      return { ...base, kind: LIST_FIELD.text, maxLength: v.maxLength };
  }
}

function asBoxList(v: unknown, family: string): BoxListDecl {
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id)) throw new Error(`famille ${family} : liste du boitier sans identifiant valable`);
  const at = `famille ${family}, liste ${v.id}`;
  if (!isText(v.label) || !isText(v.addLabel)) throw new Error(`${at} : libelle et bouton d'ajout (addLabel) fr et en requis`);
  if (v.hint !== undefined && !isHint(v.hint)) throw new Error(`${at} : explication (hint) en fr et en, ${HINT_MAX} caracteres au plus`);
  if (!isNum(v.max) || !Number.isInteger(v.max) || v.max < 1 || v.max > LIST_ITEMS_MAX) throw new Error(`${at} : nombre maximal d'elements de 1 a ${LIST_ITEMS_MAX}`);
  if (!Array.isArray(v.fields) || v.fields.length === 0 || v.fields.length > LIST_FIELDS_MAX) throw new Error(`${at} : de 1 a ${LIST_FIELDS_MAX} champs`);
  const fields: ListFieldDecl[] = [];
  for (const x of v.fields) {
    const f = asListField(x, at, fields);
    if (fields.some((o) => o.key === f.key)) throw new Error(`${at} : deux champs ont la cle « ${f.key} »`);
    fields.push(f);
  }
  // l'interrupteur de la ligne : une case du schema, toujours visible
  // fonction exigee : un identifiant ici, son existence dans les `features` se verifie dans asFamily
  if (v.requires !== undefined && (typeof v.requires !== "string" || !NAME_RE.test(v.requires))) throw new Error(`${at} : fonction exigee (requires) invalide`);
  if (v.enabled !== undefined && !fields.some((f) => f.key === v.enabled && f.kind === LIST_FIELD.toggle && !f.visibleWhen))
    throw new Error(`${at} : interrupteur (enabled) = cle d'une case toujours visible`);
  // valeurs par defaut : cles connues, valeurs de la forme du champ (options du boitier inconnues ici)
  let defaults: Record<string, ListValue> | undefined;
  if (v.defaults !== undefined) {
    if (!isObj(v.defaults) || Array.isArray(v.defaults)) throw new Error(`${at} : valeurs par defaut en objet`);
    defaults = {};
    for (const [k, d] of Object.entries(v.defaults)) {
      const f = fields.find((x) => x.key === k);
      if (!f) throw new Error(`${at} : valeur par defaut d'un champ inconnu « ${k} »`);
      const ok = f.kind === LIST_FIELD.choice && f.options === undefined ? typeof d === "string" : fieldFits(f, {}, d);
      if (!ok || (typeof d !== "string" && typeof d !== "number" && typeof d !== "boolean")) throw new Error(`${at} : valeur par defaut refusee pour « ${k} »`);
      defaults[k] = d;
    }
  }
  return { id: v.id, label: v.label, addLabel: v.addLabel, max: v.max, fields, ...(isHint(v.hint) ? { hint: v.hint } : {}),
    ...(defaults ? { defaults } : {}), ...(typeof v.enabled === "string" ? { enabled: v.enabled } : {}), ...(typeof v.requires === "string" ? { requires: v.requires } : {}) };
}

/** Declaration verifiee piece par piece (elle vient d'un plugin), ou une erreur qui dit quoi. */
export function asFamily(v: unknown): FamilyDecl {
  if (!isObj(v)) throw new Error("famille : objet attendu");
  const id = v.id;
  if (typeof id !== "string" || !FAMILY_ID_RE.test(id)) throw new Error(`famille : identifiant invalide « ${String(id)} »`);
  if (v.contract !== FAMILY_CONTRACT) throw new Error(`famille ${id} : contrat ${String(v.contract)}, ce portail suit le contrat ${FAMILY_CONTRACT}`);
  if (!isText(v.label)) throw new Error(`famille ${id} : nom fr et en requis`);
  const icon = asIcon(v.icon);
  if (!icon) throw new Error(`famille ${id} : icone invalide`);
  if (typeof v.topicRoot !== "string" || !TOPIC_ROOT_RE.test(v.topicRoot)) throw new Error(`famille ${id} : racine de topics invalide`);
  if (!Array.isArray(v.kinds) || v.kinds.length === 0) throw new Error(`famille ${id} : au moins un type d'appareil`);
  const kinds = v.kinds.map((k) => asKind(k, id));
  if (new Set(kinds.map((k) => k.id)).size !== kinds.length) throw new Error(`famille ${id} : deux types ont le meme identifiant`);
  const boxControls = v.boxControls === undefined ? [] : Array.isArray(v.boxControls) ? v.boxControls.map((c) => asBoxControl(c, id)) : null;
  if (!boxControls) throw new Error(`famille ${id} : actions du boitier en liste`);
  if (new Set(boxControls.map((c) => c.id)).size !== boxControls.length) throw new Error(`famille ${id} : deux actions du boitier ont le meme identifiant`);
  if (boxControls.filter((c) => c.update).length > 1) throw new Error(`famille ${id} : une seule action du boitier installe la mise a jour (update)`);
  const features = v.features === undefined ? [] : Array.isArray(v.features) ? v.features.map((x) => asFeature(x, id)) : null;
  if (!features) throw new Error(`famille ${id} : fonctions (features) en liste`);
  if (new Set(features.map((x) => x.id)).size !== features.length) throw new Error(`famille ${id} : deux fonctions ont le meme identifiant`);
  const boxFiles = v.boxFiles === undefined ? [] : Array.isArray(v.boxFiles) ? v.boxFiles.map((x) => asBoxFile(x, id)) : null;
  if (!boxFiles) throw new Error(`famille ${id} : fichiers du boitier en liste`);
  if (new Set(boxFiles.map((x) => x.id)).size !== boxFiles.length) throw new Error(`famille ${id} : deux fichiers du boitier ont le meme identifiant`);
  const boxLists = v.boxLists === undefined ? [] : Array.isArray(v.boxLists) ? v.boxLists.map((x) => asBoxList(x, id)) : null;
  if (!boxLists) throw new Error(`famille ${id} : listes du boitier en liste`);
  if (new Set(boxLists.map((x) => x.id)).size !== boxLists.length) throw new Error(`famille ${id} : deux listes du boitier ont le meme identifiant`);
  for (const l of boxLists) if (l.requires !== undefined && !features.some((x) => x.id === l.requires))
    throw new Error(`famille ${id}, liste ${l.id} : fonction exigee « ${l.requires} » non declaree (features)`);
  const writeList = v.writeList;
  if (writeList !== undefined && typeof writeList !== "function") throw new Error(`famille ${id} : writeList() doit etre une fonction`);
  if (boxLists.length && typeof writeList !== "function") throw new Error(`famille ${id} : des listes du boitier sans writeList()`);
  const requestFile = v.requestFile;
  if (requestFile !== undefined && typeof requestFile !== "function") throw new Error(`famille ${id} : requestFile() doit etre une fonction`);
  if (boxFiles.length && typeof requestFile !== "function") throw new Error(`famille ${id} : des fichiers du boitier sans requestFile()`);
  const unpair = v.unpair, boxName = v.boxName;
  if (unpair !== undefined && typeof unpair !== "function") throw new Error(`famille ${id} : unpair() doit etre une fonction`);
  if (boxName !== undefined && typeof boxName !== "function") throw new Error(`famille ${id} : boxName() doit etre une fonction`);
  const read = v.read, command = v.command, configure = v.configure, reorder = v.reorder;
  if (reorder !== undefined && typeof reorder !== "function") throw new Error(`famille ${id} : reorder() doit etre une fonction`);
  if (typeof read !== "function" || typeof command !== "function") throw new Error(`famille ${id} : read() et command() requis`);
  if (configure !== undefined && typeof configure !== "function") throw new Error(`famille ${id} : configure() doit etre une fonction`);
  if (configure === undefined && kinds.some((k) => k.settings?.length)) throw new Error(`famille ${id} : des reglages sans configure()`);
  const devicesMax = v.devicesMax;
  if (devicesMax !== undefined && (!isNum(devicesMax) || !Number.isInteger(devicesMax) || devicesMax < 1 || devicesMax > BOX_DEVICES_CAP))
    throw new Error(`famille ${id} : devicesMax entier de 1 a ${BOX_DEVICES_CAP}`);
  // un choix d'appareils ne nomme que des types de la famille
  for (const k of kinds) for (const st of k.settings ?? []) if (st.kind === DEVICE_SETTING.devices)
    for (const t of st.kinds) if (!kinds.some((x) => x.id === t)) throw new Error(`famille ${id}, type ${k.id}/reglage ${st.key} : type « ${t} » inconnu`);
  const decl: FamilyDecl = {
    id, label: v.label, icon, contract: FAMILY_CONTRACT, topicRoot: v.topicRoot, kinds, ...(devicesMax !== undefined ? { devicesMax } : {}), ...(boxControls.length ? { boxControls } : {}), ...(boxFiles.length ? { boxFiles } : {}), ...(boxLists.length ? { boxLists } : {}), ...(features.length ? { features } : {}),
    read: (msg) => read.call(v, msg) as readonly Fact[],
    command: (target, control, value) => command.call(v, target, control, value) as ReturnType<FamilyDecl["command"]>,
    ...(typeof configure === "function" ? { configure: (target: Required<CommandTarget>, values: Readonly<Record<string, SettingValue>>) => configure.call(v, target, values) as ReturnType<NonNullable<FamilyDecl["configure"]>> } : {}),
    ...(typeof reorder === "function" ? { reorder: (target: Required<CommandTarget>, rank: number) => reorder.call(v, target, rank) as ReturnType<NonNullable<FamilyDecl["reorder"]>> } : {}),
    ...(typeof requestFile === "function" ? { requestFile: (target: { box: string }, file: string) => requestFile.call(v, target, file) as ReturnType<NonNullable<FamilyDecl["requestFile"]>> } : {}),
    ...(typeof unpair === "function" ? { unpair: (target: { box: string }) => unpair.call(v, target) as ReturnType<NonNullable<FamilyDecl["unpair"]>> } : {}),
    ...(typeof boxName === "function" ? { boxName: (target: { box: string }, name: string) => boxName.call(v, target, name) as ReturnType<NonNullable<FamilyDecl["boxName"]>> } : {}),
  };
  // writeList n'est PAS dans la declaration rendue : gardee a part, elle ne s'atteint que par
  // buildListWrite, apres la verification de la liste. Aucun appelant ne peut la sauter.
  if (typeof writeList === "function") listWriters.set(decl, (target, list, items) => writeList.call(v, target, list, items));
  return decl;
}

type ListWriter = NonNullable<FamilyDecl["writeList"]>;
/** Traduction des listes de chaque famille enregistree, hors de sa declaration (voir asFamily). */
const listWriters = new WeakMap<FamilyDecl, ListWriter>();

// ── Registre ──
const families = new Map<string, FamilyDecl>();
const listeners: ((f: FamilyDecl) => void)[] = [];
/** Enregistre une famille. Deux plugins ne declarent ni le meme identifiant, ni la meme racine. */
export function registerDeviceFamily(v: unknown): void {
  const f = asFamily(v);
  if (families.has(f.id)) throw new Error(`famille « ${f.id} » deja declaree`);
  if ([...families.values()].some((o) => o.topicRoot === f.topicRoot)) throw new Error(`racine de topics « ${f.topicRoot} » deja prise`);
  families.set(f.id, f);
  for (const l of listeners) l(f);
}
/** Le relais s'abonne a la racine de chaque famille, y compris celles enregistrees apres lui. */
export function onFamilyRegistered(l: (f: FamilyDecl) => void): void {
  listeners.push(l);
  for (const f of families.values()) l(f);
}
export const familyById = (id: string): FamilyDecl | null => families.get(id) ?? null;
/** Boitier que le portail n'ecoute plus : hors ligne pour tous, ce qu'on savait de ses appareils reste. */
export function markOffline(family: string, box: string): void { const s = boxes.get(key(family, box)); if (s) { s.online = false; s.update = null; } }
export const deviceFamilies = (): readonly FamilyDecl[] => [...families.values()];
export const familyByRoot = (root: string): FamilyDecl | null => [...families.values()].find((f) => f.topicRoot === root) ?? null;
export const clearDeviceFamilies = (): void => { families.clear(); boxes.clear(); };   // tests

// ── Etat vu des boitiers, cle `<famille>/<boitier>` ──
/** kind : le type tel que le boitier le declare ; known : la famille le connait (sinon l'appareil est
 *  montre « inconnu », sans commandes : un firmware plus recent que son plugin, par exemple). */
/** identity : l'IDENTITE de l'appareil hors du portail (assistant vocal, reglages gardes par appareil).
 *  Son identifiant stable (uid) s'il est libre, a defaut son identifiant de boitier. Attribuee a
 *  l'arrivee de l'appareil, elle ne change plus tant qu'il annonce le meme uid, et deux appareils d'un
 *  boitier ne portent jamais la meme : une carte ou une commande viserait l'autre. */
export type DeviceState = { kind: string; known: boolean; uid: string | null; identity: string; name: string; hidden: ReadonlySet<string>; values: Map<string, ControlValue>; settings: Map<string, SettingValue>; rank: number | null };
export type BoxEvent = { at: number; level: EventLevel; code: string; text: LocalizedText; device?: string };
/** disabled : hors ligne parce que le boitier a coupe le cloud lui-meme (fait presence) ; forgotten :
 *  il a ete oublie sur lui-meme, le relais le retire de son compte */
export type BoxState = { online: boolean | null; disabled: boolean; forgotten: boolean; firmware: string | null; board: string | null; latest: string | null; trial: boolean | null; previous: string | null;
  /** installation du firmware en cours, null si aucune (ou boitier hors ligne : plus rien ne la suit) */
  update: UpdateProgress | null;
  actions: Map<string, boolean>;
  /** fonctions declarees que le boitier gere (true) ou non (false), d'apres sa famille ; absente : il
   *  n'en a rien dit */
  features: Map<string, boolean>;
  health: BoxHealth; network: BoxNetwork; devices: Map<string, DeviceState>; events: BoxEvent[];
  /** etats arrives AVANT l'annonce de leur appareil (par appareil, puis par controle), en attente de celle-ci */
  early: Map<string, Map<string, ControlValue>>;
  /** a deja annonce plus d'appareils qu'il n'en a le droit : le refus n'est plus repete au journal */
  full: boolean;
  /** listes du boitier (boxLists), par identifiant, telles qu'il les a publiees */
  lists: Map<string, BoxListState> };
/** Une liste du boitier : ses elements (null tant qu'il ne l'a pas publiee) et les options de ses choix. */
export type BoxListState = { items: readonly ListItem[] | null; options: ListOptions };
/** Bornes de l'attente : un boitier qui publierait des etats sans jamais annoncer d'appareil ne remplit pas la memoire. */
/** Identifiant d'un boitier : le nom de son certificat, un segment de topic. */
export const BOX_ID_RE = NAME_RE;
const EARLY_DEVICES_MAX = 64, EARLY_CONTROLS_MAX = 16;
/** Plus grand nombre d'appareils qu'un boitier peut annoncer, a l'accueil d'une part, sur sa page (telecommandes,
 *  horaires) d'autre part. Le cloud est ouvert aux firmwares modifies : sans cette borne, une seule carte pourrait
 *  remplir la memoire du serveur pour tout le monde. Une famille declare moins (devicesMax), jamais plus. */
export const BOX_DEVICES_CAP = 64;
const onBoxPage = (f: FamilyDecl, kindId: string): boolean => f.kinds.find((k) => k.id === kindId)?.place === KIND_PLACE.box;
const countDevices = (f: FamilyDecl, s: BoxState, boxPage: boolean): number =>
  [...s.devices.values()].filter((d) => onBoxPage(f, d.kind) === boxPage).length;
/** Cet appareil de plus tient-il ? Un type inconnu compte comme un appareil de l'accueil. */
const hasRoom = (f: FamilyDecl, s: BoxState, kindId: string): boolean => {
  const boxPage = onBoxPage(f, kindId);
  return countDevices(f, s, boxPage) < (boxPage ? BOX_DEVICES_CAP : f.devicesMax ?? BOX_DEVICES_CAP);
};
/** Ce qu'on annonce comme « N appareils » : ceux de l'accueil (volets, portails), sans les telecommandes ni les
 *  horaires de la page du boitier. */
export function homeDeviceCount(family: string, box: string): number {
  const f = familyById(family), s = boxState(family, box);
  return f && s ? countDevices(f, s, false) : 0;
}
const boxes = new Map<string, BoxState>();
const key = (family: string, box: string): string => `${family}/${box}`;
export const boxState = (family: string, box: string): BoxState | null => boxes.get(key(family, box)) ?? null;

/** Une valeur qui a la FORME d'une valeur de controle, quel que soit le controle : un nombre fini, un
 *  booleen, ou un texte court. Ce qu'on accepte de garder avant de savoir de quel controle il s'agit. */
const isControlValue = (v: unknown): v is ControlValue => isNum(v) || typeof v === "boolean" || (typeof v === "string" && v.length <= TEXT_MAX);

/** Valeur acceptable pour ce controle (celle qu'un boitier publie, ou qu'un utilisateur envoie). */
function valueFits(c: ControlDecl, v: unknown): v is ControlValue {
  switch (c.kind) {
    case CONTROL.action: return false;                          // un bouton n'a pas d'etat
    case CONTROL.toggle: return typeof v === "boolean";
    case CONTROL.position: return isNum(v) && v >= 0 && v <= 100;
    case CONTROL.setpoint: return isNum(v) && v >= c.min && v <= c.max;
    case CONTROL.reading: return isNum(v) || (typeof v === "string" && v.length <= TEXT_MAX);
  }
}

/** Sante verifiee champ par champ (bornes plausibles), ou null si un champ est faux. */
/** Installation du firmware : null si aucune en cours, undefined si le fait est mal forme. */
function asUpdate(v: unknown): UpdateProgress | null | undefined {
  if (!isObj(v) || typeof v.inProgress !== "boolean") return undefined;
  if (v.percent !== undefined && !(isNum(v.percent) && v.percent >= 0 && v.percent <= UPDATE_PERCENT_MAX)) return undefined;
  if (!v.inProgress) return null;
  return isNum(v.percent) ? { inProgress: true, percent: Math.round(v.percent) } : { inProgress: true };
}

function asHealth(v: unknown): BoxHealth | null {
  if (!isObj(v)) return null;
  const out: BoxHealth = {};
  const num = (k: "rssiDbm" | "uptimeS" | "freeHeap" | "minFreeHeap", min: number, max: number): boolean => {
    const x = v[k];
    if (x === undefined) return true;
    if (!isNum(x) || x < min || x > max) return false;
    out[k] = x;
    return true;
  };
  if (!num("rssiDbm", -127, 0) || !num("uptimeS", 0, 10 * 365 * 86400) || !num("freeHeap", 0, 64 * 1024 * 1024) || !num("minFreeHeap", 0, 64 * 1024 * 1024)) return null;
  if (v.lastReset !== undefined) { if (!isText(v.lastReset)) return null; out.lastReset = v.lastReset; }
  return out;
}
/** Reseau verifie (textes courts), ou null. */
function asNetwork(v: unknown): BoxNetwork | null {
  if (!isObj(v)) return null;
  const out: BoxNetwork = {};
  for (const k of ["ssid", "ip", "broker"] as const) {
    const x = v[k];
    if (x === undefined) continue;
    if (typeof x !== "string" || x.length > 160) return null;
    out[k] = x;
  }
  return out;
}

// ── Fichiers demandes a un boitier : remis a qui les attend, jamais gardes ──
type FileWaiter = (content: string) => void;
const fileWaiters = new Map<string, FileWaiter[]>();
const fileKey = (family: string, box: string, file: string): string => `${family}/${box}/${file}`;

/** Attendre le fichier `file` du boitier, au plus `timeoutMs` : son contenu, ou null. S'inscrire AVANT
 *  de publier la demande (la reponse peut arriver aussitot). */
export function awaitBoxFile(family: string, box: string, file: string, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    const k = fileKey(family, box, file);
    const timer = setTimeout(() => {
      const rest = (fileWaiters.get(k) ?? []).filter((w) => w !== done);
      if (rest.length) fileWaiters.set(k, rest); else fileWaiters.delete(k);
      resolve(null);
    }, timeoutMs);
    const done: FileWaiter = (content) => { clearTimeout(timer); resolve(content); };
    fileWaiters.set(k, [...(fileWaiters.get(k) ?? []), done]);
  });
}

// ── Reponse d'un boitier a l'envoi d'une liste : remise a l'envoi qui l'attend ──
/** Ce qu'a repondu le boitier : la liste enregistree (il republie la sienne), ou un refus et sa raison. */
export const LIST_ANSWER = { saved: "saved", refused: "refused" } as const;
export type ListAnswer = { answer: typeof LIST_ANSWER.saved } | { answer: typeof LIST_ANSWER.refused; reason: LocalizedText };
type ListWaiter = (a: ListAnswer) => void;
/** L'envoi qui attend, par liste : UN au plus (sendBoxList refuse un second envoi tant qu'il attend). */
const listWaiters = new Map<string, ListWaiter>();
const listKey = (family: string, box: string, list: string): string => `${family}/${box}/${list}`;

/** Attendre la reponse du boitier a l'envoi de la liste `list`, au plus `timeoutMs` : la reponse, ou
 *  null. S'inscrire AVANT de publier (la reponse peut arriver aussitot). Interne : seul sendBoxList
 *  l'appelle, un envoi a la fois par liste (la reponse ne dit pas a quel envoi elle repond). */
function awaitListAnswer(family: string, box: string, list: string, timeoutMs: number): Promise<ListAnswer | null> {
  return new Promise((resolve) => {
    const k = listKey(family, box, list);
    const timer = setTimeout(() => { if (listWaiters.get(k) === done) listWaiters.delete(k); resolve(null); }, timeoutMs);
    const done: ListWaiter = (a) => { clearTimeout(timer); resolve(a); };
    listWaiters.set(k, done);
  });
}
/** Remet la reponse du boitier a l'envoi qui l'attend, s'il y en a un, puis l'oublie. */
function answerList(family: string, box: string, list: string, a: ListAnswer): void {
  const k = listKey(family, box, list);
  const w = listWaiters.get(k);
  listWaiters.delete(k);
  w?.(a);
}

/** Le contenu a-t-il la forme de son type ? (un JSON qui ne se lit pas n'est pas une sauvegarde) */
function fileContentFits(type: BoxFileDecl["type"], content: string): boolean {
  switch (type) {
    case BOX_FILE_TYPE.json: try { JSON.parse(content); return true; } catch { return false; }
  }
}

/** Applique les faits rendus par une famille pour un boitier. Un fait mal forme est ecarte seul, et
 *  rendu dans la liste des refus (journal) : il ne casse ni les autres faits, ni le relais. `retained` :
 *  le message venait d'un retenu du broker (un fichier ne doit pas y etre garde, il est refuse). */
export function applyFacts(f: FamilyDecl, box: string, facts: unknown, now: number, retained = false): string[] {
  const refused: string[] = [];
  if (!Array.isArray(facts)) return ["read() n'a pas rendu une liste"];
  let s = boxes.get(key(f.id, box));
  if (!s) { s = { full: false, online: null, disabled: false, forgotten: false, firmware: null, board: null, latest: null, trial: null, previous: null, update: null, actions: new Map(), features: new Map(), health: {}, network: {}, devices: new Map(), early: new Map(), lists: new Map(), events: [] }; boxes.set(key(f.id, box), s); }
  for (const x of facts) {
    if (!isObj(x)) { refused.push("fait : objet attendu"); continue; }
    switch (x.fact) {
      case FACT.presence:
        if (typeof x.online !== "boolean" || (x.disabled !== undefined && typeof x.disabled !== "boolean") || (x.forgotten !== undefined && typeof x.forgotten !== "boolean")) { refused.push("presence : online (et disabled, forgotten) booleens"); break; }
        s.online = x.online;
        s.disabled = !x.online && x.disabled === true;    // en ligne : le cloud est forcement actif
        s.forgotten = !x.online && x.forgotten === true;  // de meme : en ligne, il n'est pas oublie
        if (!x.online) s.update = null;                   // injoignable : une installation n'est plus suivie
        // un retenu resservi par le broker (branchement du relais) ne dit rien du moment : pas d'evenement
        if (!retained) emitRelayEvent({ kind: BOX_EVENT.presence, at: now, family: f.id, box, online: x.online });
        break;
      case FACT.device: {
        // type vide : le boitier n'en declare aucun (appareil montre inconnu, et dit tel quel)
        if (typeof x.device !== "string" || !NAME_RE.test(x.device) || typeof x.kind !== "string" || (x.kind !== "" && !NAME_RE.test(x.kind))) { refused.push(`appareil : identifiant ou type invalide (${String(x.kind)})`); break; }
        const kind = f.kinds.find((k) => k.id === x.kind);
        const hidden = kind && Array.isArray(x.hidden) ? x.hidden.filter((h): h is string => typeof h === "string" && kind.controls.some((c) => c.id === h)) : [];
        const name = typeof x.name === "string" && x.name.length > 0 && x.name.length <= 64 ? x.name : s.devices.get(x.device)?.name ?? x.device;
        // identifiant stable : celui que le boitier annonce ; il n'en annonce pas (ou un invalide) : aucun
        const uid = typeof x.uid === "string" && NAME_RE.test(x.uid) ? x.uid : null;
        if (x.uid !== undefined && uid === null) refused.push(`identifiant stable refuse (${x.device})`);
        const here = s.devices.get(x.device);
        // le MEME identifiant stable sous un autre identifiant de boitier : l'appareil vient d'etre renomme.
        // L'ancien s'en va, quel que soit l'ordre d'arrivee du retrait et de la nouvelle annonce.
        let moved: DeviceState | null = null;
        if (uid !== null) for (const [other, d] of s.devices) if (other !== x.device && d.uid === uid) { moved = d; s.devices.delete(other); }
        // ce qu'on savait de lui : sous cet identifiant de boitier, sinon sous celui qu'il vient de quitter
        // (sa position, ses reglages et son rang le suivent, le boitier ne les republie pas forcement)
        const prev = here ?? moved;
        // un appareil deja la garde sa place, sauf s'il passe de la page du boitier a l'accueil ou l'inverse
        if ((!prev || onBoxPage(f, prev.kind) !== onBoxPage(f, x.kind)) && !hasRoom(f, s, x.kind)) {
          // dit une fois, pas a chaque annonce : une carte qui insiste ne doit pas non plus remplir le journal
          if (!s.full) refused.push(`appareil refuse, le boitier en a deja le maximum (${x.device})`);
          s.full = true;
          break;
        }
        // identite : gardee telle quelle tant que l'appareil annonce le meme identifiant stable, reprise de
        // l'ancien s'il vient d'etre renomme (meme si ce n'etait pas son identifiant stable). Sinon (nouvel
        // appareil) son identifiant stable s'il est libre, a defaut son identifiant de boitier. Les deux deja
        // portes par d'autres (boitier en cours de mise a jour, descriptions d'avant encore retenues) : c'est
        // le NOUVEL arrivant qui est refuse, jamais une identite deja attribuee qui change.
        const taken = (id: string): boolean => [...s.devices].some(([other, d]) => other !== x.device && d.identity === id);
        const identity = prev && prev.uid === uid ? prev.identity : uid !== null && !taken(uid) ? uid : !taken(x.device) ? x.device : null;
        if (identity === null) { refused.push(`appareil refuse, son identite est celle d'un autre (${x.device})`); break; }
        // un appareil qui change de type repart d'un etat vide (les valeurs d'avant ne veulent plus rien dire)
        // reglages : seulement ceux que le type declare, chacun dans ses bornes ; un reglage absent garde sa valeur
        const settings = prev && prev.kind === x.kind ? prev.settings : new Map<string, SettingValue>();
        if (kind && isObj(x.settings)) for (const field of kind.settings ?? []) {
          const sv = x.settings[field.key];
          if (sv !== undefined) { if (settingFits(field, sv)) settings.set(field.key, sv); else refused.push(`reglage refuse (${x.device}/${field.key})`); }
        }
        const rank = isNum(x.rank) && Number.isInteger(x.rank) && x.rank >= 1 && x.rank <= 999 ? x.rank : x.rank === undefined ? prev?.rank ?? null : null;
        if (x.rank !== undefined && rank === null) refused.push(`rang refuse (${x.device})`);
        const values = prev && prev.kind === x.kind ? prev.values : new Map<string, ControlValue>();
        // etats arrives avant cette annonce (les messages retenus d'un broker n'ont pas d'ordre garanti) :
        // ils s'appliquent maintenant, verifies contre le type comme tout etat
        const waiting = s.early.get(x.device);
        if (waiting) {
          s.early.delete(x.device);
          if (kind) for (const [control, value] of waiting) {
            const c = kind.controls.find((k) => k.id === control);
            if (c && valueFits(c, value)) values.set(c.id, value); else refused.push(`etat : appareil, controle ou valeur refuses (${x.device}/${control})`);
          }
        }
        s.devices.set(x.device, { kind: x.kind, known: !!kind, uid, identity, name, hidden: new Set(hidden), values, settings, rank });
        break;
      }
      case FACT.gone:
        if (typeof x.device === "string" && NAME_RE.test(x.device)) { if (s.devices.delete(x.device)) s.full = false; s.early.delete(x.device); } else refused.push("disparu : identifiant invalide");
        break;
      case FACT.state: {
        const d = typeof x.device === "string" ? s.devices.get(x.device) : undefined;
        // l'appareil n'est pas encore annonce : son etat attend l'annonce au lieu d'etre perdu (il ne serait
        // republie qu'au prochain mouvement). Borne en nombre et en taille (une valeur qui n'a pas la forme d'une
        // valeur de controle est refusee tout de suite), et le dernier etat recu d'un controle remplace le precedent.
        if (!d && typeof x.device === "string" && NAME_RE.test(x.device) && typeof x.control === "string" && NAME_RE.test(x.control) && isControlValue(x.value)) {
          const held = s.early.get(x.device) ?? new Map<string, ControlValue>();
          if ((s.early.has(x.device) || s.early.size < EARLY_DEVICES_MAX) && (held.has(x.control) || held.size < EARLY_CONTROLS_MAX)) {
            held.set(x.control, x.value); s.early.set(x.device, held); break;
          }
        }
        const c = d?.known ? f.kinds.find((k) => k.id === d.kind)?.controls.find((k) => k.id === x.control) : undefined;
        if (!d || !c || !valueFits(c, x.value)) { refused.push(`etat : appareil, controle ou valeur refuses (${String(x.device)}/${String(x.control)})`); break; }
        d.values.set(c.id, x.value);
        if (!retained) emitRelayEvent({ kind: BOX_EVENT.state, at: now, family: f.id, box, device: String(x.device), control: c.id, value: x.value });
        break;
      }
      case FACT.box:
        if (x.firmware !== undefined) { if (typeof x.firmware === "string" && x.firmware.length <= 64) s.firmware = x.firmware; else refused.push("boitier : version invalide"); }
        if (x.board !== undefined) { if (typeof x.board === "string" && NAME_RE.test(x.board)) s.board = x.board; else refused.push("boitier : carte invalide"); }
        if (x.latest !== undefined) { if (typeof x.latest === "string" && x.latest.length <= 64) s.latest = x.latest; else refused.push("boitier : derniere version invalide"); }
        if (x.health !== undefined) { const h = asHealth(x.health); if (h) s.health = { ...s.health, ...h }; else refused.push("boitier : sante invalide"); }
        if (x.network !== undefined) { const n = asNetwork(x.network); if (n) s.network = { ...s.network, ...n }; else refused.push("boitier : reseau invalide"); }
        if (x.trial !== undefined) { if (typeof x.trial === "boolean") s.trial = x.trial; else refused.push("boitier : essai booleen"); }
        if (x.previous !== undefined) { if (typeof x.previous === "string" && x.previous.length <= 64) s.previous = x.previous || null; else refused.push("boitier : version precedente invalide"); }
        if (x.update !== undefined) { const u = asUpdate(x.update); if (u !== undefined) s.update = u; else refused.push(`boitier : installation en cours (inProgress) et avancement 0..${UPDATE_PERCENT_MAX}`); }
        if (x.actions !== undefined) {
          if (!isObj(x.actions)) refused.push("boitier : actions en objet");
          else for (const [id, on] of Object.entries(x.actions)) {
            if (typeof on === "boolean" && (f.boxControls ?? []).some((c) => c.id === id)) s.actions.set(id, on);
            else refused.push(`boitier : action « ${id} » non declaree`);
          }
        }
        if (x.features !== undefined) {
          if (!isObj(x.features)) refused.push("boitier : fonctions en objet");
          else for (const [id, on] of Object.entries(x.features)) {
            if (typeof on === "boolean" && (f.features ?? []).some((d) => d.id === id)) s.features.set(id, on);
            else refused.push(`boitier : fonction « ${id} » non declaree`);
          }
        }
        break;
      case FACT.event: {
        const levelOk = Object.values(EVENT_LEVEL).some((l) => l === x.level);
        if (!levelOk || typeof x.code !== "string" || !NAME_RE.test(x.code) || !isText(x.text)) { refused.push("evenement : niveau, code ou texte invalides"); break; }
        const device = typeof x.device === "string" && s.devices.has(x.device) ? x.device : undefined;
        const ev: BoxEvent = { at: now, level: x.level as EventLevel, code: x.code, text: x.text, ...(device ? { device } : {}) };
        s.events.unshift(ev);
        s.events.length = Math.min(s.events.length, EVENTS_MAX);
        if (!retained) emitRelayEvent({ kind: BOX_EVENT.event, family: f.id, box, ...ev });
        break;
      }
      case FACT.file: {
        const decl = (f.boxFiles ?? []).find((d) => d.id === x.file);
        if (!decl || typeof x.content !== "string") { refused.push(`fichier non declare ou sans contenu (${String(x.file)})`); break; }
        if (retained) { refused.push(`fichier ${decl.id} retenu sur le broker : refuse (il y resterait)`); break; }
        if (x.content.length > BOX_FILE_MAX || !fileContentFits(decl.type, x.content)) { refused.push(`fichier ${decl.id} : trop gros ou mal forme`); break; }
        // remis a chaque requete qui l'attend, puis oublie ; personne ne l'attend : rien a faire
        const k = fileKey(f.id, box, decl.id);
        const waiting = fileWaiters.get(k) ?? [];
        fileWaiters.delete(k);
        for (const w of waiting) w(x.content);
        break;
      }
      case FACT.list: {
        const decl = (f.boxLists ?? []).find((d) => d.id === x.list);
        if (!decl) { refused.push(`liste non declaree (${String(x.list)})`); break; }
        const prev = s.lists.get(decl.id) ?? { items: null, options: {} };
        // options : seulement celles des choix sans options fixes ; une cle absente garde les siennes
        let options: ListOptions = prev.options;
        if (x.options !== undefined) {
          if (!isObj(x.options)) { refused.push(`liste ${decl.id} : options en objet`); break; }
          const next: Record<string, readonly ListChoiceOption[]> = { ...prev.options };
          let bad: string | null = null;
          for (const [k, o] of Object.entries(x.options)) {
            const field = decl.fields.find((d) => d.key === k);
            const opts = asChoiceOptions(o);
            if (!field || field.kind !== LIST_FIELD.choice || field.options !== undefined || !opts) { bad = k; break; }
            next[k] = opts;
          }
          if (bad !== null) { refused.push(`liste ${decl.id} : options refusees pour « ${bad} »`); break; }
          options = next;
        }
        let items = prev.items;
        if (x.items !== undefined) {
          // la liste ENTIERE ou rien : renvoyee amputee, elle effacerait sur le boitier ce qu'on n'a pas su lire
          const r = checkListItems(decl, options, x.items, LIST_CHECK.read);
          if ("error" in r) { refused.push(`liste ${decl.id} refusee : ${r.error}`); break; }
          items = r.items;
        }
        s.lists.set(decl.id, { items, options });
        // une liste RETENUE rejouee par le broker (reconnexion du relais) met l'etat a jour, mais ne repond
        // pas a l'envoi en cours : seule une publication du moment le confirme
        if (x.items !== undefined && !retained) answerList(f.id, box, decl.id, { answer: LIST_ANSWER.saved });
        break;
      }
      case FACT.listRefused: {
        const decl = (f.boxLists ?? []).find((d) => d.id === x.list);
        if (!decl || !isText(x.reason)) { refused.push(`refus de liste : liste non declaree ou raison fr et en absente (${String(x.list)})`); break; }
        if (retained) { refused.push(`refus de la liste ${decl.id} retenu sur le broker : refuse (il y resterait)`); break; }
        answerList(f.id, box, decl.id, { answer: LIST_ANSWER.refused, reason: x.reason });
        break;
      }
      default: refused.push(`fait inconnu « ${String(x.fact)} »`);
    }
  }
  return refused;
}

/** Un message du broker : `<racine>/<boitier>/<chemin>`. Rend la famille et le boitier concernes (ou
 *  null) et applique ce que la famille en lit. Une famille qui leve une erreur est journalisee, rien de
 *  plus. */
export function applyMessage(topic: string, payload: string, retained: boolean, now: number): { family: FamilyDecl; box: string; refused: string[] } | null {
  const m = /^([^/]+)\/([^/]+)\/(.+)$/.exec(topic);
  if (!m) return null;
  const f = familyByRoot(m[1]!);
  const box = m[2]!;
  if (!f || !NAME_RE.test(box)) return null;
  let facts: unknown;
  try { facts = f.read({ box, path: m[3]!, payload, retained }); }
  catch (e) { return { family: f, box, refused: [`read() a echoue : ${e instanceof Error ? e.message : String(e)}`] }; }
  return { family: f, box, refused: applyFacts(f, box, facts, now, retained) };
}

/** Commande d'un utilisateur vers un appareil (ou le boitier entier) : verifiee contre ce que la famille
 *  declare et ce que le boitier a montre, traduite par la famille, puis verifiee encore. Rend le topic et
 *  la charge a publier, ou une erreur qui dit quoi. Le topic est TOUJOURS sous `<racine>/<boitier>/`. */
export function buildCommand(f: FamilyDecl, target: CommandTarget, control: string, value: unknown): { topic: string; payload: string; retain: boolean } | { error: string } {
  if (!NAME_RE.test(target.box)) return { error: "boitier invalide" };
  let v: ControlValue | null = null;
  if (target.device === undefined) {
    if (!(f.boxControls ?? []).some((c) => c.id === control)) return { error: "action du boitier inconnue" };
    if (boxState(f.id, target.box)?.actions.get(control) !== true) return { error: "action du boitier impossible maintenant" };
  } else {
    const d = boxState(f.id, target.box)?.devices.get(target.device);
    if (!d || !d.known) return { error: "appareil inconnu" };
    const c = f.kinds.find((k) => k.id === d.kind)?.controls.find((k) => k.id === control);
    if (!c || d.hidden.has(c.id)) return { error: "controle inconnu" };
    if (c.kind === CONTROL.reading || (c.kind === CONTROL.position && !c.settable)) return { error: "controle en lecture seule" };
    if (c.kind !== CONTROL.action) {
      if (!valueFits(c, value)) return { error: "valeur hors bornes" };
      v = value;
    }
  }
  let cmd: unknown;
  try { cmd = f.command(target, control, v); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  return checkCommand(f, target.box, cmd);
}

/** Commande traduite par une famille : bornee a `<racine>/<boitier>/` avant d'etre publiee. */
function checkCommand(f: FamilyDecl, box: string, cmd: unknown, payloadMax = PAYLOAD_MAX): { topic: string; payload: string; retain: boolean } | { error: string } {
  if (!isObj(cmd)) return { error: "commande non prise en charge" };
  // segments simples, et aucun fait seulement de points (`..` remonterait vers un autre boitier)
  if (typeof cmd.path !== "string" || cmd.path.length > PATH_MAX || !PATH_RE.test(cmd.path) || cmd.path.split("/").some((s) => /^\.+$/.test(s)))
    return { error: "chemin de commande refuse" };
  if (typeof cmd.payload !== "string" || cmd.payload.length > payloadMax) return { error: "charge refusee" };
  return { topic: `${f.topicRoot}/${box}/${cmd.path}`, payload: cmd.payload, retain: cmd.retain === true };
}

/** Demande d'un fichier au boitier entier (un `boxFiles` de sa famille), traduite par la famille puis
 *  bornee au boitier comme une commande. Jamais retenue : elle se rejouerait a chaque connexion. */
export function buildFileRequest(f: FamilyDecl, box: string, file: string): { topic: string; payload: string; retain: boolean } | { error: string } {
  if (!NAME_RE.test(box)) return { error: "boitier invalide" };
  if (!(f.boxFiles ?? []).some((d) => d.id === file) || !f.requestFile) return { error: "fichier du boitier inconnu" };
  let cmd: unknown;
  try { cmd = f.requestFile({ box }, file); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  const r = checkCommand(f, box, cmd);
  if ("error" in r) return r;
  return r.retain ? { error: "demande de fichier retenue : refusee" } : r;
}

/** La fonction qu'exige une liste du boitier et que CE boitier a dit ne pas gerer (sa famille l'a lu de
 *  sa version), ou null : la liste ne l'exige pas, il la gere, ou il n'en a encore rien dit. Seul juge
 *  de « liste hors de portee de ce firmware », pour l'envoi comme pour l'affichage. */
export function missingFeature(f: FamilyDecl, box: string, list: BoxListDecl): FeatureDecl | null {
  if (list.requires === undefined) return null;
  if (boxState(f.id, box)?.features.get(list.requires) !== false) return null;
  return (f.features ?? []).find((x) => x.id === list.requires) ?? null;
}

/** Envoi d'une liste du boitier (un `boxLists` de sa famille), modifiee par un utilisateur : verifiee
 *  ENTIERE contre son schema et les options que le boitier a donnees (checkListItems), traduite par la
 *  famille, puis bornee au boitier comme une commande. Jamais retenue : rejouee a chaque connexion, elle
 *  ecraserait ce qui a change depuis sur le boitier. Refusee tant que le boitier n'a pas publie la
 *  liste : on ne connait ni ses options, ni ce qu'on remplacerait. */
export function buildListWrite(f: FamilyDecl, box: string, list: string, items: unknown): { topic: string; payload: string; retain: boolean } | { error: string } {
  if (!NAME_RE.test(box)) return { error: "boitier invalide" };
  const decl = (f.boxLists ?? []).find((d) => d.id === list);
  const writer = listWriters.get(f);
  if (!decl || !writer) return { error: "liste du boitier inconnue" };
  // le firmware du boitier ne la gere pas : rien a lui envoyer, il ne saurait pas la lire
  const missing = missingFeature(f, box, decl);
  if (missing) return { error: `ce boitier ne gere pas cette liste (firmware ${missing.since} ou plus recent requis)` };
  const st = boxState(f.id, box)?.lists.get(decl.id);
  if (!st || st.items === null) return { error: "liste pas encore recue du boitier" };
  const r = checkListItems(decl, st.options, items, LIST_CHECK.write);
  if ("error" in r) return r;
  let cmd: unknown;
  try { cmd = writer({ box }, decl.id, r.items); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  const c = checkCommand(f, box, cmd, LIST_PAYLOAD_MAX);
  if ("error" in c) return c;
  return c.retain ? { error: "envoi de liste retenu : refuse" } : c;
}

/** Envoyer une liste au boitier et attendre sa reponse : seul chemin du portail vers writeList() (la
 *  route /api/boitier/list l'appelle, apres avoir verifie que le boitier est a ce compte). `publish` :
 *  le relais ; `online` : le boitier est joignable. */
export async function sendBoxList(f: FamilyDecl, box: string, list: string, items: unknown,
  io: { online: boolean; publish: (topic: string, payload: string, retain: boolean) => void; timeoutMs: number }): Promise<ListSendResult> {
  if (!io.online) return { outcome: LIST_SEND.offline };
  // UN envoi a la fois par liste d'un boitier : sa reponse ne dit pas a quel envoi elle repond, un
  // second envoi en attente prendrait pour lui la reponse au premier
  const k = listKey(f.id, box, list);
  if (listSending.has(k)) return { outcome: LIST_SEND.busy };
  const r = buildListWrite(f, box, list, items);
  if ("error" in r) return { outcome: LIST_SEND.invalid, error: r.error };
  listSending.add(k);
  try {
    // s'inscrire AVANT de publier : la reponse peut arriver aussitot
    const answer = awaitListAnswer(f.id, box, list, io.timeoutMs);
    try { io.publish(r.topic, r.payload, r.retain); } catch { listWaiters.delete(k); return { outcome: LIST_SEND.relayDown }; }
    const a = await answer;
    if (a === null) return { outcome: LIST_SEND.noAnswer };
    return a.answer === LIST_ANSWER.saved ? { outcome: LIST_SEND.saved } : { outcome: LIST_SEND.refused, reason: a.reason };
  } finally { listSending.delete(k); }
}
/** Listes dont un envoi attend la reponse du boitier (cle famille/boitier/liste). */
const listSending = new Set<string>();

/** Ordre de s'oublier, pour un boitier retire de son compte : traduit par la famille, borne au boitier
 *  comme une commande, et TOUJOURS retenu (un boitier hors ligne le recoit a sa reconnexion). null : la
 *  famille ne sait pas le dire (rien a publier). */
export function buildUnpair(f: FamilyDecl, box: string): { topic: string; payload: string; retain: boolean } | { error: string } | null {
  if (!f.unpair) return null;
  if (!NAME_RE.test(box)) return { error: "boitier invalide" };
  let cmd: unknown;
  try { cmd = f.unpair({ box }); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  if (cmd === null) return null;
  const r = checkCommand(f, box, cmd);
  if ("error" in r) return r;
  // retenu vide = effacement du retenu sur le broker : ce ne serait pas un ordre
  return r.payload.length ? { ...r, retain: true } : { error: "ordre d'oubli vide : refuse" };
}

/** Nom du boitier, a lui transmettre : traduit par la famille, borne au boitier, TOUJOURS retenu (il le
 *  recoit a sa connexion). null : la famille ne sait pas le dire. Nom vide ou trop long : refuse. */
export function buildBoxName(f: FamilyDecl, box: string, name: string): { topic: string; payload: string; retain: boolean } | { error: string } | null {
  if (!f.boxName) return null;
  if (!NAME_RE.test(box)) return { error: "boitier invalide" };
  if (!name.trim() || name.length > BOX_NAME_MAX) return { error: "nom du boitier refuse" };
  let cmd: unknown;
  try { cmd = f.boxName({ box }, name); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  if (cmd === null) return null;
  const r = checkCommand(f, box, cmd);
  return "error" in r ? r : { ...r, retain: true };
}

/** Deplacer un appareil (glisser sa carte) : appareil de CE boitier, rang entier de 1 au nombre de ses
 *  appareils, traduit par la famille puis borne au boitier comme une commande. */
export function buildReorder(f: FamilyDecl, target: Required<CommandTarget>, rank: unknown): { topic: string; payload: string; retain: boolean } | { error: string } {
  if (!f.reorder) return { error: "cette famille ne reorganise pas ses appareils" };
  if (!NAME_RE.test(target.box)) return { error: "boitier invalide" };
  const devices = boxState(f.id, target.box)?.devices;
  if (!devices?.has(target.device)) return { error: "appareil inconnu" };
  if (!isNum(rank) || !Number.isInteger(rank) || rank < 1 || rank > devices.size) return { error: "rang hors bornes" };
  let cmd: unknown;
  try { cmd = f.reorder(target, rank); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  return checkCommand(f, target.box, cmd);
}

/** Ordre d'affichage des appareils d'un boitier : par rang (1 = premier), ceux sans rang a la suite dans
 *  l'ordre des types que la famille declare (ex. les centrales d'abord), puis par nom. */
export function compareDevices(f: FamilyDecl, a: DeviceState, b: DeviceState): number {
  const kindAt = (d: DeviceState): number => { const i = f.kinds.findIndex((k) => k.id === d.kind); return i < 0 ? f.kinds.length : i; };
  return (a.rank ?? Infinity) - (b.rank ?? Infinity) || kindAt(a) - kindAt(b) || a.name.localeCompare(b.name);
}

/** Appareils choisis : chacun existe sur CE boitier, d'un type permis, et n'est pas l'appareil lui-meme. */
function pickedDevicesOk(f: FamilyDecl, target: Required<CommandTarget>, field: DevicesField, v: SettingValue): boolean {
  const devices = boxState(f.id, target.box)?.devices;
  return Array.isArray(v) && !!devices && v.every((id) => {
    const d = id === target.device ? undefined : devices.get(id);
    return !!d && field.kinds.includes(d.kind);
  });
}

/** Reglages d'un utilisateur pour un appareil : chaque valeur verifiee contre les champs de son type
 *  (cle connue, dans ses bornes), traduits par la famille, puis bornes au boitier comme une commande. */
export function buildConfigure(f: FamilyDecl, target: Required<CommandTarget>, values: unknown): { topic: string; payload: string; retain: boolean } | { error: string } {
  if (!NAME_RE.test(target.box)) return { error: "boitier invalide" };
  const d = boxState(f.id, target.box)?.devices.get(target.device);
  if (!d || !d.known) return { error: "appareil inconnu" };
  const fields = f.kinds.find((k) => k.id === d.kind)?.settings ?? [];
  if (!fields.length || !f.configure) return { error: "cet appareil n'a pas de reglages" };
  if (!isObj(values)) return { error: "valeurs attendues" };
  const out: Record<string, SettingValue> = {};
  for (const [k, val] of Object.entries(values)) {
    const field = fields.find((x) => x.key === k);
    if (!field) return { error: `reglage inconnu « ${k} »` };
    if (!settingFits(field, val)) return { error: `valeur hors bornes pour « ${k} »` };
    if (field.kind === DEVICE_SETTING.devices && !pickedDevicesOk(f, target, field, val)) return { error: `appareil non permis dans « ${k} »` };
    out[k] = val;
  }
  if (!Object.keys(out).length) return { error: "aucun reglage" };
  let cmd: unknown;
  try { cmd = f.configure(target, out); }
  catch (e) { return { error: `la famille a refuse : ${e instanceof Error ? e.message : String(e)}` }; }
  return checkCommand(f, target.box, cmd);
}
