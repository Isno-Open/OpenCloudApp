// Famille de boitiers DE TEST, livree avec les tests d'OpenCloudApp (docs/FAMILLES.md) : le cœur
// s'eprouve sur elle, sans dependre d'aucun firmware reel. Un boitier de test publie sous
// `famille-test/<boitier>/` :
//   status                  online | offline (retenu, testament) | disabled (cloud coupe sur le boitier) | forgotten (oublie sur le boitier)
//   cover/<id>/attrs        {"type": "volet", "positional": true, "course_s": 19}   (retenu)
//   cover/<id>/position     0..100                                  (retenu)
//   update                  {"installed": "0.2.16", "latest": "0.2.17"} (retenu)
//   sante                   {"rssi": -60, "ssid": "Essai", "board": "isno-super"} (retenu)
//   backup/data             sa sauvegarde (JSON, NON retenu), en reponse a `backup/get`
//   horaires                {"items": [...], "volets": ["salon", ...]} : ses programmes horaires (retenu)
//   horaires/refus          raison d'un refus de la derniere liste envoyee (NON retenu)
//   fonctions               {"horaires": true|false} : les fonctions que son firmware gere (retenu) ; la
//                           famille de test les recoit toutes faites, une vraie famille les deduit de sa version
// et se commande par `cover/<id>/set` (OPEN | STOP | CLOSE) et `cover/<id>/set_position` (0..100) ;
// son reglage « course » (secondes) s'envoie sur `cover/<id>/config` ({"course_s": N}) ; ses programmes
// horaires, liste ENTIERE, sur `horaires/set` (le boitier republie `horaires`, ou `horaires/refus`).
import type { Plugin } from "../../server/src/plugin-types.js";
import { CONTROL, FACT, FAMILY_CONTRACT, BOX_FILE_TYPE, LIST_FIELD, WEEKDAY_PRESET, type Fact, type FamilyDecl, type ListItem } from "../../server/src/family-contract.js";
import { PLUGIN_CATEGORY, SETTING_KIND } from "../../server/src/plugin-contract.js";

const ACTION_PAYLOAD: Record<string, string> = { up: "OPEN", stop: "STOP", down: "CLOSE" };
/** Ordres d'un programme horaire (valeurs du champ « order »). */
const ORDER = { open: "open", close: "close", position: "position" } as const;
/** Fonctions du firmware de test (features), et la cle qui les nomme dans le message `fonctions`. */
const FEATURE = { schedules: "horaires" } as const;
const T = (fr: string, en: string): { fr: string; en: string } => ({ fr, en });
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const family: FamilyDecl = {
  id: "famille-test",
  label: { fr: "Famille de test", en: "Test family" },
  icon: { glyph: "T" },
  contract: FAMILY_CONTRACT,
  topicRoot: "famille-test",
  boxControls: [{ id: "maj", label: { fr: "Installer la mise à jour", en: "Install the update" }, confirm: { fr: "Le boîtier va redémarrer.", en: "The box will restart." }, update: true }],
  // les programmes horaires arrivent avec une version du firmware : la liste les exige (requires)
  features: [{ id: FEATURE.schedules, label: T("Programmes horaires", "Schedules"), since: "0.2.17" }],
  boxFiles: [{ id: "backup", label: { fr: "Télécharger la sauvegarde", en: "Download the backup" }, type: BOX_FILE_TYPE.json }],
  requestFile: (_target, file) => (file === "backup" ? { path: "backup/get", payload: "GET" } : null),
  // programmes horaires : le portail dessine l'editeur depuis ce schema, sans rien savoir des volets
  boxLists: [{
    id: "horaires", label: T("Horaires", "Schedules"), addLabel: T("Ajouter un programme", "Add a schedule"), max: 16, enabled: "enabled", requires: FEATURE.schedules,
    hint: T("Le boîtier ouvre et ferme tout seul à ces heures.", "The box opens and closes on its own at these times."),
    fields: [
      { kind: LIST_FIELD.toggle, key: "enabled", label: T("Actif", "Active") },
      { kind: LIST_FIELD.choice, key: "device", label: T("Appareil", "Device") },   // options : les volets du boitier
      { kind: LIST_FIELD.choice, key: "order", label: T("Ordre", "Command"), options: [
        { value: ORDER.open, label: T("Ouvrir", "Open") }, { value: ORDER.close, label: T("Fermer", "Close") }, { value: ORDER.position, label: T("Position", "Position") }] },
      { kind: LIST_FIELD.number, key: "position", label: T("Fermeture", "Closing"), min: 0, max: 100, step: 1, unit: "%", visibleWhen: { field: "order", equals: [ORDER.position] } },
      { kind: LIST_FIELD.time, key: "time", label: T("Heure", "Time") },
      { kind: LIST_FIELD.weekdays, key: "days", label: T("Jours", "Days") },
    ],
    defaults: { enabled: true, order: ORDER.open, time: "07:00", days: WEEKDAY_PRESET.week },
  }],
  writeList: (_target, _list, items: readonly ListItem[]) => ({ path: "horaires/set", payload: JSON.stringify(items) }),
  unpair: () => ({ path: "cloud/forget", payload: "FORGET" }),
  boxName: (_target, name) => ({ path: "cloud/name", payload: name }),
  kinds: [{
    id: "volet", label: { fr: "Volet", en: "Shutter" }, icon: { glyph: "V" },
    controls: [
      { kind: CONTROL.action, id: "up", label: { fr: "Montée", en: "Up" }, icon: { glyph: "▲" } },
      { kind: CONTROL.action, id: "stop", label: { fr: "Stop", en: "Stop" }, icon: { glyph: "■" } },
      { kind: CONTROL.action, id: "down", label: { fr: "Descente", en: "Down" }, icon: { glyph: "▼" } },
      { kind: CONTROL.position, id: "position", label: { fr: "Position", en: "Position" }, settable: true },
    ],
    settings: [{ kind: SETTING_KIND.number, key: "course", label: { fr: "Temps de course (s)", en: "Travel time (s)" }, min: 1, max: 180 }],
  }],
  read({ path, payload }): Fact[] {
    if (path === "status") {
      if (payload === "disabled") return [{ fact: FACT.presence, online: false, disabled: true }];
      if (payload === "forgotten") return [{ fact: FACT.presence, online: false, forgotten: true }];
      return payload === "online" || payload === "offline" ? [{ fact: FACT.presence, online: payload === "online" }] : [];
    }
    if (path === "backup/data") return [{ fact: FACT.file, file: "backup", content: payload }];
    if (path === "horaires/refus") return [{ fact: FACT.listRefused, list: "horaires", reason: T(payload, payload) }];
    if (path === "horaires") {
      let h: unknown;
      try { h = JSON.parse(payload); } catch { return []; }
      const o = isRecord(h) ? h : {};
      const volets = Array.isArray(o.volets) ? o.volets.filter((v): v is string => typeof v === "string") : [];
      // des elements qui ne sont pas une liste : rien n'est lu (jamais une liste vide a leur place, qui
      // effacerait les programmes) ; absents : seules les options changent. Une liste part telle quelle,
      // le coeur la verifie contre le schema (refusee entiere sinon).
      if (o.items !== undefined && !Array.isArray(o.items)) return [];
      const options = { device: volets.map((v) => ({ value: v, label: T(v, v), group: T("Volets", "Shutters") })) };
      return [Array.isArray(o.items) ? { fact: FACT.list, list: "horaires", items: o.items, options } : { fact: FACT.list, list: "horaires", options }];
    }
    if (path === "fonctions") {
      let h: unknown;
      try { h = JSON.parse(payload); } catch { return []; }
      const o = isRecord(h) ? h : {};
      const on = o[FEATURE.schedules];
      return typeof on === "boolean" ? [{ fact: FACT.box, features: { [FEATURE.schedules]: on } }] : [];
    }
    if (path === "sante") {
      let h: unknown;
      try { h = JSON.parse(payload); } catch { return []; }
      const o = h && typeof h === "object" ? (h as Record<string, unknown>) : {};
      return [{ fact: FACT.box, health: typeof o.rssi === "number" ? { rssiDbm: o.rssi } : {}, network: typeof o.ssid === "string" ? { ssid: o.ssid } : {},
        ...(typeof o.board === "string" ? { board: o.board } : {}) }];
    }
    if (path === "update") {
      let u: unknown;
      try { u = JSON.parse(payload); } catch { return []; }
      const o = u && typeof u === "object" ? (u as Record<string, unknown>) : {};
      return [{ fact: FACT.box, ...(typeof o.installed === "string" ? { firmware: o.installed } : {}), ...(typeof o.latest === "string" ? { latest: o.latest } : {}),
        actions: { maj: typeof o.latest === "string" && typeof o.installed === "string" && o.latest !== o.installed && o.latest > o.installed } }];
    }
    const m = /^cover\/([^/]+)\/(attrs|position)$/.exec(path);
    if (!m) return [];
    const device = m[1]!;
    if (m[2] === "position") return [{ fact: FACT.state, device, control: "position", value: Number(payload) }];
    let a: unknown;
    try { a = JSON.parse(payload); } catch { return []; }
    const o = a && typeof a === "object" ? (a as Record<string, unknown>) : {};
    return [{ fact: FACT.device, device, kind: typeof o.type === "string" ? o.type : "", hidden: o.positional === true ? [] : ["position"],
      ...(typeof o.course_s === "number" ? { settings: { course: o.course_s } } : {}),
      ...(typeof o.rank === "number" ? { rank: o.rank } : {}) }];
  },
  command({ device }, control, value) {
    if (!device) return control === "maj" ? { path: "update/install", payload: "INSTALL" } : null;
    if (control === "position") return { path: `cover/${device}/set_position`, payload: String(value) };
    const p = ACTION_PAYLOAD[control];
    return p ? { path: `cover/${device}/set`, payload: p } : null;
  },
  configure({ device }, values) {
    return { path: `cover/${device}/config`, payload: JSON.stringify({ course_s: values.course }) };
  },
};

const plugin: Plugin = {
  id: "famille-test",
  title: { fr: "Famille de test", en: "Test family" },
  description: { fr: "Boîtiers de test, pour les tests du portail.", en: "Test boxes, for the portal tests." },
  icon: { glyph: "T" },
  category: PLUGIN_CATEGORY.devices,
  register(api) { api.registerDeviceFamily(family); },
};
export default plugin;
