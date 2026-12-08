// Points d'accroche des modules (module-contract.ts) : evenements du relais, ordres et listes par le chemin du
// compte, donnees par compte, notifications web, ecrans declares. Les essais lancent les vraies fonctions ; le
// dernier charge un vrai plugin pour verifier que l'api lui donne bien chaque point d'accroche.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Fact, FamilyDecl } from "./family-contract.js";
import type { BoxEvent } from "./module-contract.js";
const dir = mkdtempSync(join(tmpdir(), "isno-modules-"));
process.env.DB_PATH = join(dir, "t.db");
process.env.PORTAL_CONFIG = join(dir, "portal.config.json");
writeFileSync(process.env.PORTAL_CONFIG, JSON.stringify({ configured: true, publicAppUrl: "https://portail.exemple", options: { "mod-test.payant": { base: "off" } } }));
const pluginFile = join(dir, "mod-test.mjs");
process.env.HARNESS_MODULE = pluginFile;

const { CONTROL, FACT, FAMILY_CONTRACT, LIST_FIELD } = await import("./family-contract.js");
const { registerDeviceFamily, clearDeviceFamilies, applyMessage, LIST_SEND } = await import("./device-families.js");
const { BOX_EVENT, COMMAND_ORIGIN, MODULE_COMMAND, MODULE_LIST_NOT_OWNED, BLOCK, TONE, ALERT_LEVEL, SKY } = await import("./module-contract.js");
const { onBoxEvent, clearBoxEventListeners, setBoxOwnerResolver } = await import("./box-events.js");
const { sendCommandFor, sendListFor } = await import("./account-actions.js");
const { pluginData } = await import("./plugin-data.js");
const push = await import("./push.js");
const surfaces = await import("./module-surfaces.js");
const { accountBoxes } = await import("./module-boxes.js");
const store = await import("./store.js");
await store.init();
await store.createAccount("a@exemple.fr", "A", null, 5, false);
await store.createAccount("b@exemple.fr", "B", null, 5, false);
await store.addDevice({ deviceId: "b1", accountId: "a@exemple.fr", name: "Maison", firmware: "fam-mod" });

const T = (fr: string): { fr: string; en: string } => ({ fr, en: fr });
const FAM: FamilyDecl = {
  id: "fam-mod", label: T("Famille"), icon: { glyph: "F" }, contract: FAMILY_CONTRACT, topicRoot: "fm",
  kinds: [{ id: "volet", label: T("Volet"), icon: { glyph: "V" }, controls: [
    { kind: CONTROL.action, id: "up", label: T("Monter") }, { kind: CONTROL.position, id: "pos", label: T("Position"), settable: true }] }],
  boxLists: [{ id: "prog", label: T("Programmes"), addLabel: T("Ajouter"), max: 4,
    fields: [{ kind: LIST_FIELD.time, key: "time", label: T("Heure") }] }],
  read({ path, payload }): Fact[] {
    if (path === "status") return [{ fact: FACT.presence, online: payload === "online" }];
    if (path === "salon/attrs") return [{ fact: FACT.device, device: "salon", kind: "volet", uid: "u-salon", name: "Salon", settings: {} }];
    if (path === "salon/pos") return [{ fact: FACT.state, device: "salon", control: "pos", value: Number(payload) }];
    if (path === "pile") return [{ fact: FACT.event, level: "alert", code: "pile", text: T("Pile faible") }];
    if (path === "prog") return [{ fact: FACT.list, list: "prog", items: JSON.parse(payload) }];
    return [];
  },
  command: (_t, control) => ({ path: `cmd/${control}`, payload: "1" }),
  writeList: (_t, _l, items) => ({ path: "prog/set", payload: JSON.stringify(items) }),
};

const events: BoxEvent[] = [];
const flush = (): Promise<void> => new Promise((r) => setImmediate(r));
beforeEach(() => {
  clearDeviceFamilies(); registerDeviceFamily(FAM); clearBoxEventListeners(); events.length = 0;
  onBoxEvent((e) => { events.push(e); });
  setBoxOwnerResolver(async (box) => (box === "b1" ? "a@exemple.fr" : null));
  applyMessage("fm/b1/status", "online", false, 1);
  applyMessage("fm/b1/salon/attrs", "", false, 1);
});

test("evenements : le compte d'un boitier vient du magasin, branche a son demarrage", async () => {
  // b3 appartient a B dans le magasin, et le resolveur des essais ne le connait pas : seul le magasin le dit
  await store.addDevice({ deviceId: "b3", accountId: "b@exemple.fr", name: "Atelier", firmware: "fam-mod" });
  await store.init();
  await flush(); events.length = 0;
  applyMessage("fm/b3/status", "offline", false, 20);
  await flush();
  assert.deepEqual(events.map((e) => [e.kind, e.box, e.account]), [[BOX_EVENT.presence, "b3", "b@exemple.fr"]]);
  await store.removeDevice("b3", "b@exemple.fr");
});

test("evenements : etat, presence et evenement en direct, rattaches au compte ; rien pour un retenu ni sans compte", async () => {
  await flush(); events.length = 0;
  applyMessage("fm/b1/salon/pos", "40", false, 10);
  applyMessage("fm/b1/salon/pos", "60", true, 11);             // retenu resservi : rien
  applyMessage("fm/b1/status", "online", true, 12);            // presence retenue resservie : rien
  applyMessage("fm/b1/status", "offline", false, 12);
  applyMessage("fm/b1/pile", "", false, 13);
  applyMessage("fm/b2/salon/pos", "10", false, 14);            // boitier sans compte : rien
  await flush();
  assert.deepEqual(events.map((e) => e.kind), [BOX_EVENT.state, BOX_EVENT.presence, BOX_EVENT.event]);
  assert.ok(events.every((e) => e.account === "a@exemple.fr" && e.box === "b1" && e.family === "fam-mod"));
  const st = events[0];
  assert.ok(st?.kind === BOX_EVENT.state && st.device === "salon" && st.control === "pos" && st.value === 40);
});

test("evenements : un module qui leve une erreur ne prive pas les autres", async () => {
  clearBoxEventListeners();
  onBoxEvent(() => { throw new Error("module casse"); });
  onBoxEvent(async () => { throw new Error("module casse aussi"); });
  onBoxEvent((e) => { events.push(e); });
  events.length = 0;
  applyMessage("fm/b1/salon/pos", "20", false, 20);
  await flush();
  assert.equal(events.length, 1);
});

test("ordre d'un compte : proprietaire verifie, verifie par la famille, signale avec son origine", async () => {
  const published: string[] = [];
  const io = { publish: (t: string) => { published.push(t); }, online: () => true };
  await flush(); events.length = 0;
  assert.deepEqual(await sendCommandFor("b@exemple.fr", { box: "b1", device: "salon" }, "up", null, COMMAND_ORIGIN.portal, io), { outcome: MODULE_COMMAND.notOwned });
  const bad = await sendCommandFor("a@exemple.fr", { box: "b1", device: "salon" }, "inconnu", null, COMMAND_ORIGIN.portal, io);
  assert.equal(bad.outcome, MODULE_COMMAND.invalid);
  assert.deepEqual(published, [], "rien ne part pour un autre compte ni pour un controle inconnu");
  assert.deepEqual(await sendCommandFor("a@exemple.fr", { box: "b1", device: "salon" }, "up", null, COMMAND_ORIGIN.module, io), { outcome: MODULE_COMMAND.sent });
  assert.deepEqual(published, ["fm/b1/cmd/up"]);
  const c = events.find((e) => e.kind === BOX_EVENT.command);
  assert.ok(c?.kind === BOX_EVENT.command && c.origin === COMMAND_ORIGIN.module && c.device === "salon" && c.control === "up" && c.account === "a@exemple.fr");
  const down = await sendCommandFor("a@exemple.fr", { box: "b1", device: "salon" }, "up", null, COMMAND_ORIGIN.portal, { publish: () => { throw new Error("x"); }, online: () => true });
  assert.equal(down.outcome, MODULE_COMMAND.relayDown);
});

test("liste d'un compte : proprietaire verifie, puis le chemin de l'editeur (liste verifiee, reponse attendue)", async () => {
  const published: string[] = [];
  const io = { publish: (t: string, p: string) => { published.push(`${t} ${p}`); }, online: () => true };
  assert.deepEqual(await sendListFor("b@exemple.fr", "b1", "prog", [], io, 50), { outcome: MODULE_LIST_NOT_OWNED });
  applyMessage("fm/b1/prog", JSON.stringify([{ time: "07:00" }]), true, 30);
  const bad = await sendListFor("a@exemple.fr", "b1", "prog", [{ time: "25:00" }], io, 50);
  assert.equal(bad.outcome, LIST_SEND.invalid);
  assert.deepEqual(published, []);
  const waiting = sendListFor("a@exemple.fr", "b1", "prog", [{ time: "08:00" }], io, 1000);
  await flush();
  applyMessage("fm/b1/prog", JSON.stringify([{ time: "08:00" }]), false, 31);
  assert.deepEqual(await waiting, { outcome: LIST_SEND.saved });
  assert.deepEqual(published, ['fm/b1/prog/set [{"time":"08:00"}]']);
});

test("boitiers d'un compte vus par un module : appareils, controles, listes ; ceux d'un autre compte absents", async () => {
  applyMessage("fm/b1/prog", JSON.stringify([{ time: "07:00" }]), true, 40);
  const [b] = await accountBoxes("a@exemple.fr", { list: store.listDevices, online: () => true });
  assert.equal(b?.id, "b1");
  assert.deepEqual(b?.devices.map((d) => [d.id, d.identity, d.kind, d.controls.map((c) => c.id).join(",")]), [["salon", "u-salon", "volet", "up,pos"]]);
  assert.deepEqual(b?.lists, [{ id: "prog", max: 4, items: [{ time: "07:00" }] }]);
  assert.deepEqual(await accountBoxes("b@exemple.fr", { list: store.listDevices, online: () => true }), []);
});

test("donnees d'un module : par plugin et par compte, cle et taille bornees, effacees avec le compte", async () => {
  const d = pluginData("mod-x"), other = pluginData("mod-y");
  await d.set("a@exemple.fr", "soleil:u-salon", { on: true });
  await d.set("b@exemple.fr", "soleil:u-salon", { on: false });
  assert.deepEqual(await d.get("a@exemple.fr", "soleil:u-salon"), { on: true });
  assert.equal(await other.get("a@exemple.fr", "soleil:u-salon"), null, "un autre plugin ne lit pas ces donnees");
  assert.deepEqual(await d.keys("a@exemple.fr", "soleil:"), ["soleil:u-salon"]);
  assert.deepEqual((await d.find("soleil:u-salon")).map((r) => r.account), ["a@exemple.fr", "b@exemple.fr"]);
  await assert.rejects(() => d.set("a@exemple.fr", "../x", 1), /cle invalide/);
  await assert.rejects(() => d.set("a@exemple.fr", "gros", "x".repeat(70_000)), /octets/);
  await assert.rejects(() => d.set("a@exemple.fr", "f", () => 1), /non JSON/);
  await store.createAccount("c@exemple.fr", "C", null, 5, false);
  await d.set("c@exemple.fr", "k", 1);
  await store.removeAccount("c@exemple.fr");
  assert.equal(await d.get("c@exemple.fr", "k"), null);
});

test("notifications : sujet du module, droit a l'option, sujets coches par appareil, abonnement perime retire", async () => {
  push.clearTopics();
  push.declareTopic("mod-x", { id: "mod-x.alerte", label: T("Alerte"), option: "mod-x.alertes" });
  push.declareTopic("mod-x", { id: "mod-x.info", label: T("Info") });
  assert.throws(() => push.declareTopic("mod-x", { id: "mod-y.vol", label: T("x") }), /sujet de notification invalide/);
  let granted = true;
  const grant = async (): Promise<boolean> => granted;
  const sub = (n: string): unknown => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: "AbC-_d", auth: "xYz" } });
  // une adresse qui n'est pas celle d'un service d'envoi des navigateurs est refusee (le portail n'y enverrait rien)
  for (const bad of ["https://intranet.local/x", "https://fcm.googleapis.com.exemple/x", "https://fcm.googleapis.com:8443/x", "https://evilfcm.googleapis.com.attaquant.fr/x"])
    assert.equal(await push.subscribe("a@exemple.fr", { endpoint: bad, keys: { p256dh: "a", auth: "b" } }, [], store, grant), null, bad);
  assert.deepEqual(await push.subscribe("a@exemple.fr", sub("t1"), ["mod-x.alerte", "inconnu"], store, grant), ["mod-x.alerte"]);
  assert.deepEqual(await push.subscribe("a@exemple.fr", sub("t2"), ["mod-x.info"], store, grant), ["mod-x.info"]);
  assert.equal(await push.subscribe("a@exemple.fr", { endpoint: "http://non-chiffre", keys: { p256dh: "a", auth: "b" } }, [], store, grant), null);
  const sent: string[] = [];
  const send = async (s: { endpoint: string }, payload: string): Promise<number> => { sent.push(`${s.endpoint} ${payload}`); return s.endpoint.endsWith("t1") ? 201 : 410; };
  const short = (x: string): string => x.replace("https://fcm.googleapis.com/fcm/send/", "https://push.exemple/");
  assert.equal(await push.notifyAccount("mod-x", "a@exemple.fr", { topic: "mod-x.alerte", title: "Volet", body: "non transmis", url: "/module/x" }, store, send, grant), 1);
  assert.deepEqual(sent.map(short), ['https://push.exemple/t1 {"title":"Volet","body":"non transmis","url":"/module/x"}'], "seul l'appareil qui a coche le sujet");
  await assert.rejects(() => push.notifyAccount("mod-y", "a@exemple.fr", { topic: "mod-x.alerte", title: "x", body: "" }, store, send, grant), /sujet non declare/);
  await assert.rejects(() => push.notifyAccount("mod-x", "a@exemple.fr", { topic: "mod-x.info", title: "x", body: "", url: "//ailleurs.exemple" }, store, send, grant), /adresse/);
  granted = false; sent.length = 0;
  assert.equal(await push.notifyAccount("mod-x", "a@exemple.fr", { topic: "mod-x.alerte", title: "x", body: "" }, store, send, grant), 0);
  assert.deepEqual(sent, [], "sans droit a l'option, rien ne part");
  await push.notifyAccount("mod-x", "a@exemple.fr", { topic: "mod-x.info", title: "x", body: "" }, store, send, grant);
  assert.equal(await store.getPushSubscription("https://fcm.googleapis.com/fcm/send/t2"), null, "410 : abonnement retire");
  assert.deepEqual((await push.topicsFor("a@exemple.fr", grant)).map((t) => t.id), ["mod-x.info"]);
});

test("ecrans : declarations verifiees, valeurs saisies verifiees contre les champs", async () => {
  const fields = [{ kind: "toggle", key: "on", label: T("Suivre") }, { kind: "number", key: "seuil", label: T("Seuil"), min: 0, max: 40, under: "on" },
    { kind: "choice", key: "vent", label: T("Vent"), options: [{ value: "ouvrir", label: T("ouvrir") }] }];
  const panel = { id: "soleil", label: T("Soleil"), fields, applies: () => true, load: async () => ({}), save: async () => ({ ok: true }) };
  assert.doesNotThrow(() => surfaces.asDevicePanel(panel, "mod-x"));
  assert.throws(() => surfaces.asDevicePanel({ ...panel, fields: [{ kind: "number", key: "seuil", label: T("S"), min: 0, max: 1, under: "on" }] }, "mod-x"), /under/);
  assert.throws(() => surfaces.asDevicePanel({ ...panel, fields: [{ kind: "secret", key: "k", label: T("K") }] }, "mod-x"), /non permise/);
  assert.throws(() => surfaces.asDevicePanel({ ...panel, save: undefined }, "mod-x"), /save/);
  assert.throws(() => surfaces.asBoxPanel({ ...panel, geo: { lat: "seuil", lon: "on" } }, "mod-x"), /geo/);
  // liste d'accueil : un identifiant de liste de famille, gardee telle quelle ; tout autre valeur est refusee
  assert.equal(surfaces.asDevicePanel({ ...panel, list: "horaires" }, "mod-x").list, "horaires");
  assert.equal(surfaces.asBoxPanel({ ...panel, list: "horaires" }, "mod-x").list, "horaires");
  assert.equal(surfaces.asDevicePanel(panel, "mod-x").list, undefined);
  assert.throws(() => surfaces.asDevicePanel({ ...panel, list: "a b" }, "mod-x"), /liste invalide/);
  assert.throws(() => surfaces.asBoxPanel({ ...panel, list: 3 }, "mod-x"), /liste invalide/);
  // onglet de boitier d'une page : le nom de son parametre, garde tel quel ; tout autre valeur est refusee
  const page = { id: "suivi", label: T("Suivi"), icon: { glyph: "S" }, view: async () => [] };
  assert.deepEqual(surfaces.asPageDecl({ ...page, boxTab: { param: "boitier" } }, "mod-x").boxTab, { param: "boitier" });
  assert.equal(surfaces.asPageDecl(page, "mod-x").boxTab, undefined);
  assert.throws(() => surfaces.asPageDecl({ ...page, boxTab: { param: "a b" } }, "mod-x"), /onglet de boitier invalide/);
  assert.throws(() => surfaces.asPageDecl({ ...page, boxTab: "boitier" }, "mod-x"), /onglet de boitier invalide/);
  // page d'un panneau (`tab`) : identifiant, libelle, icone ; tout autre valeur est refusee
  const tab = { id: "soleil", label: T("Soleil"), icon: { glyph: "S" } };
  assert.deepEqual(surfaces.asBoxPanel({ ...panel, tab }, "mod-x").tab, tab);
  assert.deepEqual(surfaces.asDevicePanel({ ...panel, tab }, "mod-x").tab, tab);
  assert.throws(() => surfaces.asDevicePanel({ ...panel, tab: { id: "soleil", label: T("Soleil") } }, "mod-x"), /icone d'onglet invalide/, "sans icone, aucune entree : refuse");
  assert.throws(() => surfaces.asDevicePanel({ ...panel, tab: { ...tab, id: "a b" } }, "mod-x"), / : onglet invalide/);
  assert.throws(() => surfaces.asBoxPanel({ ...panel, tab: { id: "soleil", icon: tab.icon } }, "mod-x"), / : onglet invalide/);
  assert.throws(() => surfaces.asBoxPanel({ ...panel, tab: { ...tab, icon: { glyph: "" } } }, "mod-x"), /icone d'onglet invalide/);
  const d = surfaces.asDevicePanel(panel, "mod-x");
  assert.deepEqual(surfaces.checkPanelValues(d.fields, { on: true, seuil: 25, vent: "ouvrir" }), { values: { on: true, seuil: 25, vent: "ouvrir" } });
  assert.ok("error" in surfaces.checkPanelValues(d.fields, { seuil: 41 }));
  assert.ok("error" in surfaces.checkPanelValues(d.fields, { vent: "fermer" }));
  assert.ok("error" in surfaces.checkPanelValues(d.fields, { autre: 1 }));
  // l'enregistrement verifie les valeurs AVANT de les remettre au module
  const saved: unknown[] = [];
  const toSave = { fields: d.fields, save: async (_c: unknown, v: unknown) => { saved.push(v); return { ok: true }; } };
  return Promise.all([surfaces.savePanelValues(toSave, {}, { seuil: 99 }), surfaces.savePanelValues(toSave, {}, { seuil: 30 })]).then(([bad, ok]) => {
    assert.equal(bad.ok, false);
    assert.equal(ok.ok, true);
    assert.deepEqual(saved, [{ seuil: 30 }], "une valeur hors bornes n'atteint pas le module");
    assert.throws(() => surfaces.asPageDecl({ id: "Suivi!", label: T("Suivi"), icon: { glyph: "S" }, view: async () => [] }, "mod-x"), /identifiant/);
  });
});

test("ecrans : chaque bloc verifie, un bloc mal forme ecarte seul", () => {
  const ok = surfaces.asBlocks([
    { kind: BLOCK.note, text: "Bonjour" },
    { kind: BLOCK.day, title: "Aujourd'hui", band: { from: 500, to: 1000 }, marks: [518, 1015], rows: [{ time: "08:38", label: "Ouvrir", detail: "lever" }, { time: null, label: "Chaleur", detail: "pas aujourd'hui", idle: true }] },
    { kind: BLOCK.day, title: "faux", marks: [2000], rows: [] },
    { kind: BLOCK.alerts, title: "Alertes", items: [{ level: ALERT_LEVEL.danger, title: "Volet", when: "07:12", text: "non transmis", actions: [{ id: "resend:b1:salon", label: "Renvoyer" }] }] },
    { kind: BLOCK.alerts, title: "Alertes", items: [{ level: "rouge", title: "x", when: "", text: "", actions: [] }] },
    { kind: BLOCK.history, title: "Historique", columns: ["Heure", "Appareil", "Ordre", "Origine", "Résultat"],
      groups: [{ title: "Aujourd'hui", rows: [{ time: "12:04", cells: ["Portail", "Ouvrir", "Application"], result: { text: "transmis", tone: TONE.ok } }] }] },
    { kind: BLOCK.history, title: "faux", columns: ["Heure", "Résultat"], groups: [{ title: "x", rows: [{ time: "1", cells: ["en trop"], result: { text: "x", tone: TONE.ok } }] }] },
    { kind: BLOCK.filters, param: "box", items: [{ value: "", label: "Tous" }], current: "" },
    { kind: BLOCK.now, title: "Maintenant", sky: SKY.partly, value: "6 °C", caption: "prévision de 17:00", rows: [{ label: "Vent", value: "8 km/h" }] },
    { kind: BLOCK.now, title: "faux", sky: "orage", value: "6 °C", caption: "", rows: [] },
    { kind: "html", html: "<script>" },
  ], "essai");
  assert.deepEqual(ok.map((b) => b.kind), [BLOCK.note, BLOCK.day, BLOCK.alerts, BLOCK.history, BLOCK.filters, BLOCK.now]);
});

test("api d'un plugin charge : chaque point d'accroche y est branche, au nom du plugin", async () => {
  writeFileSync(pluginFile, `
    export const seen = [];
    export default {
      id: "mod-test", title: { fr: "Module", en: "Module" }, description: { fr: "Essai", en: "Test" },
      register(api) {
        api.declareOption({ id: "mod-test.payant", label: { fr: "Payant", en: "Paid" }, base: "free" });
        api.declareNotificationTopic({ id: "mod-test.alerte", label: { fr: "Alerte", en: "Alert" } });
        api.onBoxEvent((e) => { globalThis.__modTestEvents = (globalThis.__modTestEvents ?? 0) + 1; });
        api.registerPage({ id: "suivi", label: { fr: "Suivi", en: "Tracking" }, icon: { glyph: "S" }, view: async () => [{ kind: "note", text: "x" }, { kind: "html", html: "<script>" }] });
        api.registerDevicePanel({ id: "soleil", label: { fr: "Soleil", en: "Sun" }, fields: [], applies: () => true, load: async () => ({}), save: async () => ({ ok: true }) });
        api.registerBoxPanel({ id: "lieu", label: { fr: "Lieu", en: "Place" }, fields: [], applies: () => true, load: async () => ({}), save: async () => ({ ok: true }) });
        globalThis.__modTestApi = api;
      },
    };`);
  surfaces.clearModuleSurfaces(); push.clearTopics();
  const { loadPlugins } = await import("./plugins.js");
  await loadPlugins([]);
  const api: unknown = Reflect.get(globalThis, "__modTestApi");
  assert.ok(api && typeof api === "object");
  assert.deepEqual(surfaces.modulePages().map((p) => `${p.plugin}/${p.id}`), ["mod-test/suivi"]);
  const blocks = await surfaces.modulePage("mod-test", "suivi")?.view({ account: "a@exemple.fr", lang: "fr", query: {} });
  assert.deepEqual(blocks, [{ kind: BLOCK.note, text: "x" }], "les blocs d'une page sont verifies, l'inconnu ecarte");
  assert.deepEqual(surfaces.deviceModulePanels().map((p) => `${p.plugin}/${p.id}`), ["mod-test/soleil"]);
  assert.deepEqual(surfaces.boxModulePanels().map((p) => `${p.plugin}/${p.id}`), ["mod-test/lieu"]);
  assert.deepEqual((await push.topicsFor("a@exemple.fr")).map((t) => t.id), ["mod-test.alerte"]);
  // ses donnees sont rangees a son nom
  const data: unknown = Reflect.get(api, "data");
  assert.ok(data && typeof data === "object");
  await Reflect.apply(Reflect.get(data, "set"), data, ["a@exemple.fr", "cle", 7]);
  assert.equal(await pluginData("mod-test").get("a@exemple.fr", "cle"), 7);
  // ses boitiers, ses ordres et ses listes passent par le chemin du compte
  const boxes: unknown = await Reflect.apply(Reflect.get(api, "accountBoxes"), api, ["a@exemple.fr"]);
  assert.ok(Array.isArray(boxes) && boxes.length === 1);
  const cmd: unknown = await Reflect.apply(Reflect.get(api, "sendCommand"), api, ["b@exemple.fr", { box: "b1", device: "salon" }, "up", null]);
  assert.deepEqual(cmd, { outcome: MODULE_COMMAND.notOwned });
  const list: unknown = await Reflect.apply(Reflect.get(api, "writeBoxList"), api, ["b@exemple.fr", "b1", "prog", []]);
  assert.deepEqual(list, { outcome: MODULE_LIST_NOT_OWNED });
  // ses notifications : seulement ses sujets (le portail le verifie)
  await assert.rejects(() => Reflect.apply(Reflect.get(api, "notify"), api, ["a@exemple.fr", { topic: "autre.sujet", title: "x", body: "" }]), /sujet non declare/);
  // ses evenements
  Reflect.set(globalThis, "__modTestEvents", 0);
  applyMessage("fm/b1/salon/pos", "30", false, 50);
  await flush();
  assert.equal(Reflect.get(globalThis, "__modTestEvents"), 1);
});
