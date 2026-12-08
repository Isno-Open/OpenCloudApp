// Ecrans des modules (module-contract.ts) : pages, panneaux d'appareil, panneaux de boitier, declares par les
// plugins et VERIFIES ici avant d'etre pris, comme une famille. Ce que rend un module (blocs d'affichage,
// valeurs saisies) est verifie aussi : c'est du code venu d'ailleurs, et le portail le dessine.
import { SETTING_KIND, TEXT_FORMAT, type LocalizedText, type SettingField, type SettingValue } from "./plugin-contract.js";
import { asIcon } from "./icons.js";
import { OPTION_ID_RE } from "./options.js";
import { NAME_RE } from "./device-families.js";
import { BLOCK, TONE, ALERT_LEVEL, DAY_MINUTES, SKY, type Sky, type Block, type BoxPanelDecl, type DevicePanelDecl, type ModulePageDecl, type ModuleTab } from "./module-contract.js";

/** Identifiant d'une page ou d'un panneau dans son plugin (il apparait dans les adresses). */
export const SURFACE_ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** Identifiant d'une action (bouton d'alerte), choisi par le module : il le relit a l'appel de act(). */
export const ACTION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
/** Bornes des ecrans. */
export const SURFACE_LIMIT = { fields: 24, textField: 200, choiceOptions: 32, blocks: 24, rows: 400, text: 600, short: 120, actions: 4, cells: 6, filters: 32 } as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): v is LocalizedText => isObj(v) && typeof v.fr === "string" && !!v.fr && typeof v.en === "string" && !!v.en;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Une fonction du module : le portail l'appelle avec ses arguments, et verifie ce qu'elle rend. */
type ModuleFn = (...a: unknown[]) => unknown;
const isFn = (v: unknown): v is ModuleFn => typeof v === "function";
const FIELD_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Natures de champ permises dans un panneau : pas de secret, d'image ni de JSON libre dans un ecran d'utilisateur. */
const PANEL_FIELD_KINDS: readonly string[] = [SETTING_KIND.toggle, SETTING_KIND.number, SETTING_KIND.choice, SETTING_KIND.text];

/** Un champ de panneau, verifie. `under` : une case declaree AVANT lui (il n'est actif que si elle est cochee). */
function asField(v: unknown, at: string, before: readonly SettingField[]): SettingField {
  if (!isObj(v) || typeof v.key !== "string" || !FIELD_KEY_RE.test(v.key)) throw new Error(`${at} : champ sans cle valable`);
  const where = `${at}/${v.key}`;
  if (before.some((f) => f.key === v.key)) throw new Error(`${where} : cle en double`);
  if (!isText(v.label)) throw new Error(`${where} : libelle fr et en requis`);
  if (typeof v.kind !== "string" || !PANEL_FIELD_KINDS.includes(v.kind)) throw new Error(`${where} : nature « ${String(v.kind)} » non permise`);
  if (v.under !== undefined && !before.some((f) => f.key === v.under && f.kind === SETTING_KIND.toggle)) throw new Error(`${where} : « under » doit nommer une case declaree avant`);
  const base = { key: v.key, label: v.label, ...(isText(v.hint) ? { hint: v.hint } : {}), ...(typeof v.under === "string" ? { under: v.under } : {}) };
  switch (v.kind) {
    case SETTING_KIND.toggle: return { ...base, kind: SETTING_KIND.toggle };
    case SETTING_KIND.number:
      if (!isNum(v.min) || !isNum(v.max) || v.min >= v.max) throw new Error(`${where} : bornes min < max requises`);
      return { ...base, kind: SETTING_KIND.number, min: v.min, max: v.max };
    case SETTING_KIND.choice: {
      const opts: unknown[] = Array.isArray(v.options) ? v.options : [];
      const ok = opts.flatMap((o) => (isObj(o) && typeof o.value === "string" && o.value.length <= 64 && isText(o.label) ? [{ value: o.value, label: o.label }] : []));
      if (ok.length === 0 || ok.length !== opts.length || ok.length > SURFACE_LIMIT.choiceOptions || new Set(ok.map((o) => o.value)).size !== ok.length)
        throw new Error(`${where} : options valeur et libelle requises, uniques`);
      return { ...base, kind: SETTING_KIND.choice, options: ok };
    }
    default:
      if (!isNum(v.maxLength) || v.maxLength < 1 || v.maxLength > SURFACE_LIMIT.textField) throw new Error(`${where} : longueur maximale de 1 a ${SURFACE_LIMIT.textField}`);
      return { ...base, kind: SETTING_KIND.text, format: TEXT_FORMAT.plain, maxLength: v.maxLength };
  }
}
function asFields(v: unknown, at: string): SettingField[] {
  if (!Array.isArray(v) || v.length > SURFACE_LIMIT.fields) throw new Error(`${at} : champs en liste (${SURFACE_LIMIT.fields} au plus)`);
  const out: SettingField[] = [];
  for (const f of v) out.push(asField(f, at, out));
  return out;
}

/** Valeur acceptable pour ce champ ? */
export function fieldValueFits(f: SettingField, v: unknown): v is SettingValue {
  switch (f.kind) {
    case SETTING_KIND.toggle: return typeof v === "boolean";
    case SETTING_KIND.number: return isNum(v) && v >= f.min && v <= f.max;
    case SETTING_KIND.choice: return typeof v === "string" && f.options.some((o) => o.value === v);
    case SETTING_KIND.text: return typeof v === "string" && v.length <= f.maxLength;
    default: return false;
  }
}
/** Valeurs saisies dans un panneau, verifiees contre ses champs : chaque cle connue, chaque valeur dans ses bornes.
 *  Un champ absent reste absent (le module garde alors sa valeur). */
export function checkPanelValues(fields: readonly SettingField[], raw: unknown): { values: Record<string, SettingValue> } | { error: string } {
  if (!isObj(raw)) return { error: "valeurs attendues" };
  const values: Record<string, SettingValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    const f = fields.find((x) => x.key === k);
    if (!f) return { error: `champ inconnu « ${k} »` };
    if (!fieldValueFits(f, v)) return { error: `valeur refusee pour « ${k} »` };
    values[k] = v;
  }
  return { values };
}

/** Enregistre les valeurs saisies dans un panneau : verifiees contre ses champs D'ABORD (checkPanelValues),
 *  ensuite seulement remises au module. Seul chemin du portail vers save() d'un panneau. */
export async function savePanelValues<C>(panel: { fields: readonly SettingField[]; save(ctx: C, values: Readonly<Record<string, SettingValue>>): Promise<{ ok: boolean; message?: string }> },
  ctx: C, raw: unknown): Promise<{ ok: boolean; message?: string; error?: string }> {
  const checked = checkPanelValues(panel.fields, raw);
  if ("error" in checked) return { ok: false, error: checked.error };
  return panel.save(ctx, checked.values);
}

const asOption = (v: unknown, at: string): { option?: string } => {
  if (v === undefined) return {};
  if (typeof v !== "string" || !OPTION_ID_RE.test(v)) throw new Error(`${at} : option invalide`);
  return { option: v };
};
/** Liste du boitier ou ranger un panneau : un identifiant de liste (NAME_RE des familles), ou rien. Le portail ne
 *  la verifie pas contre la famille ici (elle peut arriver apres le module) : une liste que le boitier n'a pas
 *  laisse le panneau a sa place ordinaire. */
/** Page propre d'un panneau : un identifiant (NAME_RE des familles), un libelle fr et en, une icone ; ou rien. */
const asTab = (v: unknown, at: string): { tab?: ModuleTab } => {
  if (v === undefined) return {};
  if (!isObj(v) || typeof v.id !== "string" || !NAME_RE.test(v.id) || !isText(v.label)) throw new Error(`${at} : onglet invalide`);
  // l'icone est obligatoire : c'est l'entree du menu du haut, sans laquelle les panneaux seraient introuvables
  const icon = asIcon(v.icon);
  if (!icon) throw new Error(`${at} : icone d'onglet invalide`);
  return { tab: { id: v.id, label: v.label, icon } };
};
const asList = (v: unknown, at: string): { list?: string } => {
  if (v === undefined) return {};
  if (typeof v !== "string" || !NAME_RE.test(v)) throw new Error(`${at} : liste invalide`);
  return { list: v };
};
/** Onglet de boitier d'une page : le nom du parametre qui porte le boitier (NAME_RE des familles), ou rien. */
const asBoxTab = (v: unknown, at: string): { boxTab?: { param: string } } => {
  if (v === undefined) return {};
  if (!isObj(v) || typeof v.param !== "string" || !NAME_RE.test(v.param)) throw new Error(`${at} : onglet de boitier invalide`);
  return { boxTab: { param: v.param } };
};
const asId = (v: unknown, at: string): string => {
  if (typeof v !== "string" || !SURFACE_ID_RE.test(v)) throw new Error(`${at} : identifiant invalide`);
  return v;
};

/** Une page de module, verifiee. Ses fonctions restent celles du module (appelees par le portail, resultat verifie). */
export function asPageDecl(v: unknown, plugin: string): ModulePageDecl {
  const at = `page du plugin ${plugin}`;
  if (!isObj(v)) throw new Error(`${at} : objet attendu`);
  const id = asId(v.id, at);
  const icon = asIcon(v.icon);
  if (!isText(v.label) || !icon) throw new Error(`${at}/${id} : libelle fr et en, et icone, requis`);
  const view = v.view, act = v.act;
  if (!isFn(view) || (act !== undefined && !isFn(act))) throw new Error(`${at}/${id} : view() requise, act() facultative`);
  return { id, label: v.label, icon, ...(isText(v.lead) ? { lead: v.lead } : {}), ...asOption(v.option, `${at}/${id}`), ...asBoxTab(v.boxTab, `${at}/${id}`),
    view: (ctx) => Promise.resolve(view.call(v, ctx)).then((b) => asBlocks(b, `${plugin}/${id}`)),
    ...(act ? { act: (ctx, action) => Promise.resolve(act.call(v, ctx, action)).then(asResult) } : {}) };
}

/** Un panneau d'appareil, verifie ; ses fonctions sont enveloppees (resultats verifies). */
export function asDevicePanel(v: unknown, plugin: string): DevicePanelDecl {
  const at = `panneau d'appareil du plugin ${plugin}`;
  if (!isObj(v)) throw new Error(`${at} : objet attendu`);
  const id = asId(v.id, at), where = `${at}/${id}`;
  if (!isText(v.label)) throw new Error(`${where} : libelle fr et en requis`);
  const fields = asFields(v.fields, where);
  const { applies, load, save, view, badge } = v;
  if (!isFn(applies) || !isFn(load) || !isFn(save) || (view !== undefined && !isFn(view)) || (badge !== undefined && !isFn(badge)))
    throw new Error(`${where} : applies(), load() et save() requises, view() et badge() facultatives`);
  return { id, label: v.label, fields, ...asOption(v.option, where), ...asList(v.list, where), ...asTab(v.tab, where),
    applies: (box, device) => applies.call(v, box, device) === true,
    load: (ctx) => Promise.resolve(load.call(v, ctx)).then((r) => asLoaded(fields, r)),
    save: (ctx, values) => Promise.resolve(save.call(v, ctx, values)).then(asResult),
    ...(view ? { view: (ctx) => Promise.resolve(view.call(v, ctx)).then((b) => asBlocks(b, where)) } : {}),
    ...(badge ? { badge: (ctx) => Promise.resolve(badge.call(v, ctx)).then((b) => (typeof b === "string" && b.length > 0 && b.length <= 24 ? b : null)) } : {}) };
}

/** Un panneau de boitier, verifie. `geo` : deux champs texte du panneau. */
export function asBoxPanel(v: unknown, plugin: string): BoxPanelDecl {
  const at = `panneau de boitier du plugin ${plugin}`;
  if (!isObj(v)) throw new Error(`${at} : objet attendu`);
  const id = asId(v.id, at), where = `${at}/${id}`;
  if (!isText(v.label)) throw new Error(`${where} : libelle fr et en requis`);
  const fields = asFields(v.fields, where);
  let geo: { lat: string; lon: string } | undefined;
  if (v.geo !== undefined) {
    const g = isObj(v.geo) ? v.geo : {};
    const textField = (k: unknown): k is string => fields.some((f) => f.key === k && f.kind === SETTING_KIND.text);
    if (!textField(g.lat) || !textField(g.lon) || g.lat === g.lon) throw new Error(`${where} : geo nomme deux champs texte distincts du panneau`);
    geo = { lat: g.lat, lon: g.lon };
  }
  const { applies, load, save, view } = v;
  if (!isFn(applies) || !isFn(load) || !isFn(save) || (view !== undefined && !isFn(view)))
    throw new Error(`${where} : applies(), load() et save() requises, view() facultative`);
  return { id, label: v.label, fields, ...(isText(v.hint) ? { hint: v.hint } : {}), ...asOption(v.option, where), ...asList(v.list, where), ...asTab(v.tab, where), ...(geo ? { geo } : {}),
    applies: (box) => applies.call(v, box) === true,
    load: (ctx) => Promise.resolve(load.call(v, ctx)).then((r) => asLoaded(fields, r)),
    save: (ctx, values) => Promise.resolve(save.call(v, ctx, values)).then(asResult),
    ...(view ? { view: (ctx) => Promise.resolve(view.call(v, ctx)).then((b) => asBlocks(b, where)) } : {}) };
}

/** Valeurs rendues par load() : seulement celles des champs, dans leurs bornes ; les autres sont ecartees (le
 *  formulaire montre alors le champ vide). */
function asLoaded(fields: readonly SettingField[], raw: unknown): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  if (!isObj(raw)) return out;
  for (const f of fields) { const v = raw[f.key]; if (fieldValueFits(f, v)) out[f.key] = v; }
  return out;
}
/** Reponse d'une action ou d'un enregistrement : ok booleen, message court facultatif. */
export function asResult(raw: unknown): { ok: boolean; message?: string } {
  if (!isObj(raw) || typeof raw.ok !== "boolean") return { ok: false };
  return { ok: raw.ok, ...(typeof raw.message === "string" && raw.message.length <= SURFACE_LIMIT.text ? { message: raw.message } : {}) };
}

// ── Blocs ──
const str = (v: unknown, max: number = SURFACE_LIMIT.text): v is string => typeof v === "string" && v.length <= max;
const minute = (v: unknown): v is number => isNum(v) && v >= 0 && v <= DAY_MINUTES;
const TONES: readonly unknown[] = Object.values(TONE);
const LEVELS: readonly unknown[] = Object.values(ALERT_LEVEL);
const SKIES: readonly unknown[] = Object.values(SKY);
const isSky = (v: unknown): v is Sky => SKIES.includes(v);
const PARAM_RE = /^[a-z][a-z0-9-]{0,20}$/;

/** Un bloc, verifie, ou null (il est alors ecarte et journalise). */
function asBlock(v: unknown): Block | null {
  if (!isObj(v)) return null;
  switch (v.kind) {
    case BLOCK.note: return str(v.text) && v.text ? { kind: BLOCK.note, text: v.text } : null;
    case BLOCK.facts: {
      const rows = Array.isArray(v.rows) ? v.rows : null;
      if (!rows || rows.length > SURFACE_LIMIT.rows) return null;
      const ok = rows.flatMap((r) => (isObj(r) && str(r.label, SURFACE_LIMIT.short) && str(r.value) ? [{ label: r.label, value: r.value }] : []));
      return ok.length === rows.length ? { kind: BLOCK.facts, rows: ok } : null;
    }
    case BLOCK.day: {
      if (!str(v.title, SURFACE_LIMIT.short) || (v.tag !== undefined && !str(v.tag, SURFACE_LIMIT.short)) || (v.note !== undefined && !str(v.note))) return null;
      const band = v.band === undefined ? undefined : isObj(v.band) && minute(v.band.from) && minute(v.band.to) && v.band.from <= v.band.to ? { from: v.band.from, to: v.band.to } : null;
      const marks = Array.isArray(v.marks) && v.marks.length <= SURFACE_LIMIT.rows && v.marks.every(minute) ? v.marks.filter(minute) : null;
      const rows = Array.isArray(v.rows) && v.rows.length <= SURFACE_LIMIT.rows ? v.rows : null;
      if (band === null || !marks || !rows) return null;
      const ok = rows.flatMap((r) => (isObj(r) && (r.time === null || str(r.time, 8)) && str(r.label, SURFACE_LIMIT.short) && str(r.detail) && (r.idle === undefined || typeof r.idle === "boolean")
        ? [{ time: r.time === null ? null : String(r.time), label: r.label, detail: r.detail, ...(r.idle === true ? { idle: true } : {}) }] : []));
      if (ok.length !== rows.length) return null;
      return { kind: BLOCK.day, title: v.title, ...(typeof v.tag === "string" ? { tag: v.tag } : {}), ...(band ? { band } : {}), marks, rows: ok, ...(typeof v.note === "string" ? { note: v.note } : {}) };
    }
    case BLOCK.alerts: {
      const items = Array.isArray(v.items) && v.items.length <= SURFACE_LIMIT.rows ? v.items : null;
      if (!str(v.title, SURFACE_LIMIT.short) || !items || (v.empty !== undefined && !str(v.empty))) return null;
      const ok = items.flatMap((a) => {
        if (!isObj(a) || !LEVELS.includes(a.level) || !str(a.title, SURFACE_LIMIT.short) || !str(a.when, SURFACE_LIMIT.short) || !str(a.text) || !Array.isArray(a.actions) || a.actions.length > SURFACE_LIMIT.actions) return [];
        const acts = a.actions.flatMap((x) => (isObj(x) && typeof x.id === "string" && ACTION_ID_RE.test(x.id) && str(x.label, SURFACE_LIMIT.short) && x.label ? [{ id: x.id, label: x.label }] : []));
        if (acts.length !== a.actions.length) return [];
        const level = a.level === ALERT_LEVEL.danger ? ALERT_LEVEL.danger : ALERT_LEVEL.warn;
        return [{ level, title: a.title, when: a.when, text: a.text, actions: acts }];
      });
      return ok.length === items.length ? { kind: BLOCK.alerts, title: v.title, items: ok, ...(typeof v.empty === "string" ? { empty: v.empty } : {}) } : null;
    }
    case BLOCK.history: {
      const cols = Array.isArray(v.columns) && v.columns.length >= 2 && v.columns.length <= SURFACE_LIMIT.cells + 2 && v.columns.every((c) => str(c, SURFACE_LIMIT.short)) ? v.columns.map(String) : null;
      const groups = Array.isArray(v.groups) && v.groups.length <= SURFACE_LIMIT.rows ? v.groups : null;
      if (!str(v.title, SURFACE_LIMIT.short) || !cols || !groups || (v.empty !== undefined && !str(v.empty)) || (v.note !== undefined && !str(v.note))) return null;
      const cells = cols.length - 2;   // l'heure et le resultat encadrent les cellules
      let count = 0;
      const ok = groups.flatMap((g) => {
        if (!isObj(g) || !str(g.title, SURFACE_LIMIT.short) || !Array.isArray(g.rows)) return [];
        const rows = g.rows.flatMap((r) => {
          if (!isObj(r) || !str(r.time, 8) || !Array.isArray(r.cells) || r.cells.length !== cells || !r.cells.every((c) => str(c, SURFACE_LIMIT.short))) return [];
          const res = r.result;
          if (!isObj(res) || !str(res.text, SURFACE_LIMIT.short) || !TONES.includes(res.tone)) return [];
          const tone = res.tone === TONE.ok ? TONE.ok : res.tone === TONE.ko ? TONE.ko : TONE.neutral;
          return [{ time: r.time, cells: r.cells.map(String), result: { text: res.text, tone } }];
        });
        count += rows.length;
        return rows.length === g.rows.length ? [{ title: g.title, rows }] : [];
      });
      if (ok.length !== groups.length || count > SURFACE_LIMIT.rows) return null;
      return { kind: BLOCK.history, title: v.title, columns: cols, groups: ok, ...(typeof v.empty === "string" ? { empty: v.empty } : {}), ...(typeof v.note === "string" ? { note: v.note } : {}) };
    }
    case BLOCK.now: {
      if (!str(v.title, SURFACE_LIMIT.short) || !isSky(v.sky) || !str(v.value, SURFACE_LIMIT.short) || !str(v.caption, SURFACE_LIMIT.short)) return null;
      const rows = Array.isArray(v.rows) && v.rows.length <= SURFACE_LIMIT.rows ? v.rows : null;
      if (!rows) return null;
      const ok = rows.flatMap((r) => (isObj(r) && str(r.label, SURFACE_LIMIT.short) && str(r.value, SURFACE_LIMIT.short) ? [{ label: r.label, value: r.value }] : []));
      return ok.length === rows.length ? { kind: BLOCK.now, title: v.title, sky: v.sky, value: v.value, caption: v.caption, rows: ok } : null;
    }
    case BLOCK.filters: {
      const items = Array.isArray(v.items) && v.items.length <= SURFACE_LIMIT.filters ? v.items : null;
      if (typeof v.param !== "string" || !PARAM_RE.test(v.param) || !items || !str(v.current, SURFACE_LIMIT.short)) return null;
      const ok = items.flatMap((x) => (isObj(x) && str(x.value, SURFACE_LIMIT.short) && str(x.label, SURFACE_LIMIT.short) && x.label ? [{ value: x.value, label: x.label }] : []));
      return ok.length === items.length ? { kind: BLOCK.filters, param: v.param, items: ok, current: v.current } : null;
    }
    default: return null;
  }
}
/** Les blocs rendus par un module : chacun verifie, un bloc mal forme est ecarte seul (et journalise). */
export function asBlocks(raw: unknown, where: string): Block[] {
  if (!Array.isArray(raw)) { console.error(`[modules] ${where} : blocs en liste attendus`); return []; }
  const out: Block[] = [];
  for (const b of raw.slice(0, SURFACE_LIMIT.blocks)) {
    const ok = asBlock(b);
    if (ok) out.push(ok); else console.error(`[modules] ${where} : bloc ecarte (${isObj(b) ? String(b.kind) : typeof b})`);
  }
  return out;
}

// ── Registre ──
type Owned<T> = T & { plugin: string };
const pages = new Map<string, Owned<ModulePageDecl>>();
const devicePanels = new Map<string, Owned<DevicePanelDecl>>();
const boxPanels = new Map<string, Owned<BoxPanelDecl>>();
const surfaceKey = (plugin: string, id: string): string => `${plugin}/${id}`;

export function registerPage(plugin: string, raw: unknown): void { const d = asPageDecl(raw, plugin); pages.set(surfaceKey(plugin, d.id), { ...d, plugin }); }
export function registerDevicePanel(plugin: string, raw: unknown): void { const d = asDevicePanel(raw, plugin); devicePanels.set(surfaceKey(plugin, d.id), { ...d, plugin }); }
export function registerBoxPanel(plugin: string, raw: unknown): void { const d = asBoxPanel(raw, plugin); boxPanels.set(surfaceKey(plugin, d.id), { ...d, plugin }); }
export const modulePages = (): readonly Owned<ModulePageDecl>[] => [...pages.values()];
export const modulePage = (plugin: string, id: string): Owned<ModulePageDecl> | null => pages.get(surfaceKey(plugin, id)) ?? null;
export const deviceModulePanels = (): readonly Owned<DevicePanelDecl>[] => [...devicePanels.values()];
export const deviceModulePanel = (plugin: string, id: string): Owned<DevicePanelDecl> | null => devicePanels.get(surfaceKey(plugin, id)) ?? null;
export const boxModulePanels = (): readonly Owned<BoxPanelDecl>[] => [...boxPanels.values()];
export const boxModulePanel = (plugin: string, id: string): Owned<BoxPanelDecl> | null => boxPanels.get(surfaceKey(plugin, id)) ?? null;
export function clearModuleSurfaces(): void { pages.clear(); devicePanels.clear(); boxPanels.clear(); }   // essais
