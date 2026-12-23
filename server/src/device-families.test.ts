import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CONTROL, FACT, EVENT_LEVEL, FAMILY_CONTRACT, BOX_FILE_TYPE, UPDATE_PERCENT_MAX, type FamilyDecl, type FamilyMessage, type Fact } from "./family-contract.js";
import { asFamily, registerDeviceFamily, clearDeviceFamilies, applyMessage, applyFacts, buildCommand, boxState, familyById, onFamilyRegistered, buildFileRequest, awaitBoxFile, BOX_FILE_MAX, BOX_DEVICES_CAP, homeDeviceCount, buildUnpair, buildBoxName, type BoxState } from "./device-families.js";
import { isLiveActivity, isSettled } from "./mqtt.js";

// Petite famille de test : « store » publie `<boitier>/en_ligne` et `<boitier>/store/<id>/{type,pos,etat}` ;
// elle se commande par `store/<id>/cmd` et `store/<id>/aller`.
const STORE: FamilyDecl = {
  id: "famille-test", label: { fr: "Famille de test", en: "Test family" }, icon: { glyph: "T" },
  contract: FAMILY_CONTRACT, topicRoot: "test-famille",
  kinds: [{
    id: "store", label: { fr: "Store", en: "Blind" }, icon: { glyph: "S" },
    controls: [
      { kind: CONTROL.action, id: "monter", label: { fr: "Monter", en: "Up" } },
      { kind: CONTROL.position, id: "pos", label: { fr: "Position", en: "Position" }, settable: true },
      { kind: CONTROL.reading, id: "etat", label: { fr: "État", en: "State" } },
    ],
  }],
  read({ path, payload }): Fact[] {
    if (path === "en_ligne") return [{ fact: FACT.presence, online: payload === "1" }];
    const m = /^store\/([^/]+)\/(type|pos|etat)$/.exec(path);
    if (!m) return [];
    if (m[2] === "type") return [{ fact: FACT.device, device: m[1]!, kind: payload, hidden: payload === "store" ? [] : ["pos"] }];
    if (m[2] === "pos") return [{ fact: FACT.state, device: m[1]!, control: "pos", value: Number(payload) }];
    return [{ fact: FACT.state, device: m[1]!, control: "etat", value: payload }];
  },
  command({ device }, control, value) {
    if (!device) return { path: "maj", payload: "go" };
    return control === "monter" ? { path: `store/${device}/cmd`, payload: "UP" } : { path: `store/${device}/aller`, payload: String(value) };
  },
};

beforeEach(() => clearDeviceFamilies());

test("une famille valable est enregistree ; une seconde a la meme racine est refusee", () => {
  registerDeviceFamily(STORE);
  assert.equal(familyById("famille-test")?.topicRoot, "test-famille");
  assert.throws(() => registerDeviceFamily({ ...STORE, id: "autre" }), /racine de topics/);
  assert.throws(() => registerDeviceFamily(STORE), /deja declaree/);
});

test("declaration verifiee piece par piece : contrat, racine, controles, icone", () => {
  assert.throws(() => asFamily({ ...STORE, contract: 2 }), /contrat 2/);
  assert.throws(() => asFamily({ ...STORE, topicRoot: "a/#" }), /racine/);
  assert.throws(() => asFamily({ ...STORE, kinds: [] }), /au moins un type/);
  const k = STORE.kinds[0]!;
  assert.throws(() => asFamily({ ...STORE, kinds: [{ ...k, controls: [{ kind: "curseur-magique", id: "x", label: k.label }] }] }), /controle inconnu/);
  assert.throws(() => asFamily({ ...STORE, kinds: [{ ...k, controls: [...k.controls, k.controls[0]] }] }), /meme identifiant/);
  assert.throws(() => asFamily({ ...STORE, kinds: [{ ...k, controls: [{ kind: CONTROL.setpoint, id: "c", label: k.label, min: 5, max: 5, step: 1, unit: "°C" }] }] }), /consigne/);
  assert.throws(() => asFamily({ ...STORE, icon: { path: "M0 0\"/><script>" } }), /icone/);
  assert.throws(() => asFamily({ ...STORE, read: undefined }), /read\(\)/);
});

test("les messages deviennent des faits : presence, appareil, etat", () => {
  registerDeviceFamily(STORE);
  applyMessage("test-famille/b1/en_ligne", "1", true, 1);
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  applyMessage("test-famille/b1/store/salon/pos", "40", true, 1);
  applyMessage("test-famille/b1/store/salon/etat", "ferme", true, 1);
  const s = boxState("famille-test", "b1")!;
  assert.equal(s.online, true);
  const d = s.devices.get("salon")!;
  assert.deepEqual([d.kind, d.values.get("pos"), d.values.get("etat")], ["store", 40, "ferme"]);
});

test("un fait mal forme est ecarte seul et signale ; les autres passent", () => {
  registerDeviceFamily(STORE);
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  const r = applyMessage("test-famille/b1/store/salon/pos", "250", true, 1)!;
  assert.equal(r.refused.length, 1, "position hors de 0..100");
  assert.equal(boxState("famille-test", "b1")!.devices.get("salon")!.values.has("pos"), false);
  // un type que la famille ne connait pas : appareil montre « inconnu », sans etat ni commande
  assert.deepEqual(applyMessage("test-famille/b1/store/x/type", "fusee", true, 1)!.refused, []);
  const x = boxState("famille-test", "b1")!.devices.get("x")!;
  assert.deepEqual([x.kind, x.known], ["fusee", false]);
  assert.equal(applyMessage("test-famille/b1/store/x/pos", "10", true, 1)!.refused.length, 1);
  assert.ok("error" in buildCommand(familyById("famille-test")!, { box: "b1", device: "x" }, "monter", null));
  assert.equal(applyMessage("test-famille/b1/store/y/type", "a b", true, 1)!.refused.length, 1, "type au nom invalide");
  assert.deepEqual(applyMessage("test-famille/b1/store/z/type", "", true, 1)!.refused, [], "aucun type declare : appareil inconnu");
  assert.equal(boxState("famille-test", "b1")!.devices.get("z")!.known, false);
  // l'etat d'un appareil pas encore annonce attend son annonce : ni refuse, ni createur d'appareil
  assert.deepEqual(applyMessage("test-famille/b1/store/fantome/pos", "10", true, 1)!.refused, [], "etat d'un appareil jamais vu : il attend");
});

test("une famille qui leve une erreur ne casse pas le relais", () => {
  registerDeviceFamily({ ...STORE, read: () => { throw new Error("boum"); } });
  const r = applyMessage("test-famille/b1/en_ligne", "1", false, 1)!;
  assert.match(r.refused[0]!, /boum/);
});

test("un topic hors de toute famille, ou d'un boitier au nom suspect, est ignore", () => {
  registerDeviceFamily(STORE);
  assert.equal(applyMessage("homeassistant/cover/x/config", "{}", true, 1), null);
  assert.equal(applyMessage("test-famille/+/en_ligne", "1", true, 1), null);
});

test("commande : traduite par la famille, toujours sous <racine>/<boitier>/", () => {
  registerDeviceFamily(STORE);
  const f = familyById("famille-test")!;
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  assert.deepEqual(buildCommand(f, { box: "b1", device: "salon" }, "monter", null), { topic: "test-famille/b1/store/salon/cmd", payload: "UP", retain: false });
  assert.deepEqual(buildCommand(f, { box: "b1", device: "salon" }, "pos", 30), { topic: "test-famille/b1/store/salon/aller", payload: "30", retain: false });
});

test("action du boitier entier : declaree par la famille, et seulement quand le boitier la dit possible", () => {
  registerDeviceFamily({ ...STORE, boxControls: [{ id: "maj", label: { fr: "Mettre à jour", en: "Update" }, confirm: { fr: "Il va redémarrer.", en: "It will restart." } }],
    read: ({ path, payload }: FamilyMessage): readonly Fact[] => path === "maj_dispo" ? [{ fact: FACT.box, actions: { maj: payload === "1" }, trial: false, previous: "0.2.15" }] : STORE.read({ box: "b1", path, payload, retained: true }) });
  const f = familyById("famille-test")!;
  assert.ok("error" in buildCommand(f, { box: "b1" }, "maj", null), "jamais dite possible : refusee");
  applyMessage("test-famille/b1/maj_dispo", "1", true, 1);
  assert.deepEqual(buildCommand(f, { box: "b1" }, "maj", null), { topic: "test-famille/b1/maj", payload: "go", retain: false });
  assert.deepEqual([boxState("famille-test", "b1")!.trial, boxState("famille-test", "b1")!.previous], [false, "0.2.15"]);
  applyMessage("test-famille/b1/maj_dispo", "0", true, 1);
  assert.ok("error" in buildCommand(f, { box: "b1" }, "maj", null), "plus possible : refusee");
  assert.ok("error" in buildCommand(f, { box: "b1" }, "effacer", null), "non declaree : refusee");
});

test("installation en cours : suivie avec son avancement, finie quand le boitier le dit ou devient injoignable", () => {
  // une famille qui rapporte l'installation comme le fait OpenProfalux (update/state)
  registerDeviceFamily({ ...STORE, read: ({ path, payload }: FamilyMessage): readonly Fact[] => {
    if (path === "installe") { const [on, pct] = payload.split(","); return [{ fact: FACT.box, update: { inProgress: on === "1", ...(pct ? { percent: Number(pct) } : {}) } }]; }
    if (path === "presence") return [{ fact: FACT.presence, online: payload === "1" }];
    if (path === "vieux") return [{ fact: FACT.box, firmware: "0.2.19" }];
    return STORE.read({ box: "b1", path, payload, retained: true });
  } });
  const st = (): BoxState => boxState("famille-test", "b1")!;
  // un ancien greffon, qui ne connait pas le champ : accepte, rien n'est en cours
  assert.deepEqual(applyMessage("test-famille/b1/vieux", "", true, 1)!.refused, []);
  assert.equal(st().update, null);
  assert.deepEqual(applyMessage("test-famille/b1/installe", "1,35", false, 1)!.refused, []);
  assert.deepEqual(st().update, { inProgress: true, percent: 35 });
  applyMessage("test-famille/b1/installe", "1", false, 1);
  assert.deepEqual(st().update, { inProgress: true }, "avancement inconnu (verification avant le telechargement)");
  applyMessage("test-famille/b1/installe", "1,100", false, 1);
  assert.deepEqual(st().update, { inProgress: true, percent: UPDATE_PERCENT_MAX });
  applyMessage("test-famille/b1/installe", "0", false, 1);
  assert.equal(st().update, null, "terminee, annoncee par le boitier avant son redemarrage");
  // hors bornes : refuse, l'etat precedent reste
  applyMessage("test-famille/b1/installe", "1,20", false, 1);
  assert.equal(applyMessage("test-famille/b1/installe", "1,101", false, 1)!.refused.length, 1);
  assert.equal(applyMessage("test-famille/b1/installe", "1,-1", false, 1)!.refused.length, 1);
  assert.deepEqual(st().update, { inProgress: true, percent: 20 });
  // injoignable en pleine installation : plus suivie
  applyMessage("test-famille/b1/presence", "0", true, 1);
  assert.equal(st().update, null);
});

test("actions du boitier : declaration verifiee, action non declaree refusee dans un fait", () => {
  assert.throws(() => asFamily({ ...STORE, boxControls: [{ id: "x", label: { fr: "", en: "" } }] }), /libelle/);
  assert.throws(() => asFamily({ ...STORE, boxControls: [{ id: "x", label: { fr: "X", en: "X" } }, { id: "x", label: { fr: "X", en: "X" } }] }), /meme identifiant/);
  registerDeviceFamily({ ...STORE, read: (): readonly Fact[] => [{ fact: FACT.box, actions: { pirate: true } }] });
  assert.equal(applyMessage("test-famille/b1/x", "", true, 1)!.refused.length, 1);
});

test("commande refusee : appareil ou controle inconnu, lecture seule, valeur hors bornes, controle masque", () => {
  registerDeviceFamily(STORE);
  const f = familyById("famille-test")!;
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  assert.ok("error" in buildCommand(f, { box: "b1", device: "cuisine" }, "monter", null));
  assert.ok("error" in buildCommand(f, { box: "b1", device: "salon" }, "voler", null));
  assert.ok("error" in buildCommand(f, { box: "b1", device: "salon" }, "etat", "x"), "un releve ne se commande pas");
  assert.ok("error" in buildCommand(f, { box: "b1", device: "salon" }, "pos", 101));
  assert.ok("error" in buildCommand(f, { box: "b1", device: "salon" }, "pos", "30"), "une position est un nombre");
  assert.ok("error" in buildCommand(f, { box: "b1/../b2", device: "salon" }, "monter", null), "boitier au nom suspect");
});

test("isolation : une famille ne peut pas publier hors de son boitier", () => {
  for (const path of ["../b2/cmd", "a/+/b", "#", "/abs", "a//b", "x".repeat(200)]) {
    clearDeviceFamilies();
    registerDeviceFamily({ ...STORE, command: () => ({ path, payload: "x" }) });
    applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
    assert.ok("error" in buildCommand(familyById("famille-test")!, { box: "b1", device: "salon" }, "monter", null), `chemin refuse : ${path.slice(0, 20)}`);
  }
  clearDeviceFamilies();
  registerDeviceFamily({ ...STORE, command: () => ({ path: "ok", payload: "x".repeat(600) }) });
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  assert.ok("error" in buildCommand(familyById("famille-test")!, { box: "b1", device: "salon" }, "monter", null), "charge trop longue");
});

test("controle masque sur un appareil : ni commande, ni etat", () => {
  registerDeviceFamily(STORE);
  const f = familyById("famille-test")!;
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  // la famille dit : cet appareil n'a pas de position (hidden)
  const d = boxState("famille-test", "b1")!.devices.get("salon")!;
  boxState("famille-test", "b1")!.devices.set("salon", { ...d, hidden: new Set(["pos"]) });
  assert.ok("error" in buildCommand(f, { box: "b1", device: "salon" }, "pos", 10));
});

test("evenements : niveau et code verifies, les plus recents en tete", () => {
  registerDeviceFamily({ ...STORE, read: ({ payload }: FamilyMessage) => [{ fact: FACT.event, level: payload === "x" ? "panique" as never : EVENT_LEVEL.alert, code: "pile", text: { fr: "Pile faible", en: "Low battery" } }] });
  applyMessage("test-famille/b1/ev", "a", false, 5);
  applyMessage("test-famille/b1/ev", "x", false, 6);
  const ev = boxState("famille-test", "b1")!.events;
  assert.equal(ev.length, 1, "niveau inconnu refuse");
  assert.equal(ev[0]!.code, "pile");
});

test("le relais s'abonne aussi aux familles enregistrees apres lui", () => {
  const seen: string[] = [];
  onFamilyRegistered((f) => seen.push(f.topicRoot));
  registerDeviceFamily(STORE);
  assert.deepEqual(seen, ["test-famille"]);
});

test("activite : un message direct, ou une presence en ligne retenue ; pas un message retenu seul", () => {
  assert.equal(isLiveActivity(false, null), true);
  assert.equal(isLiveActivity(true, true), true);
  assert.equal(isLiveActivity(true, null), false);
  assert.equal(isLiveActivity(true, false), false);
});

test("etat peuple : chaque racine abonnee, et plus de message retenu depuis le delai", () => {
  assert.equal(isSettled([], 0, 10_000, 2000), true, "aucune famille : rien a attendre");
  assert.equal(isSettled([null], 0, 10_000, 2000), false, "abonnement pas encore acquitte");
  assert.equal(isSettled([1000, null], 0, 10_000, 2000), false, "une seule racine en retard suffit");
  assert.equal(isSettled([9000], 0, 10_000, 2000), false, "abonne depuis 1 s : les retenus arrivent");
  assert.equal(isSettled([1000], 9500, 10_000, 2000), false, "un retenu il y a 0,5 s : le flot continue");
  assert.equal(isSettled([1000], 7999, 10_000, 2000), true, "silence de 2 s apres le dernier retenu");
  assert.equal(isSettled([8000], 1000, 10_000, 2000), true, "pile au delai");
});

test("ACL du broker : une racine par famille, le relais partout, chaque boitier chez lui seulement", async () => {
  const { brokerAcl } = await import("./broker-config.js");
  const acl = brokerAcl(["openprofalux", "test-famille", "openprofalux"]);
  assert.match(acl, /^user relay$/m);
  assert.equal((acl.match(/^topic readwrite openprofalux\/#$/gm) ?? []).length, 1, "une racine en double n'ecrit qu'une ligne");
  assert.match(acl, /^pattern readwrite test-famille\/%u\/#$/m);
  assert.doesNotMatch(acl, /^pattern readwrite #/m);
  assert.throws(() => brokerAcl(["a/#"]), /racine/);
  assert.throws(() => brokerAcl(["x\npattern readwrite #"]), /racine/);
});

// Reglages d'appareil : un store dont on regle la course (secondes), traduite en `store/<id>/reglages`.
const COURSE = { key: "course", kind: "number", label: { fr: "Course (s)", en: "Travel (s)" }, min: 1, max: 180 } as const;
const REGLABLE = {
  ...STORE,
  kinds: [{ ...STORE.kinds[0]!, settings: [COURSE] }],
  read: (m: FamilyMessage): readonly Fact[] => m.path === "store/salon/type"
    ? [{ fact: FACT.device, device: "salon", kind: "store", settings: { course: Number(m.payload) } }]
    : STORE.read(m),
  configure: ({ device }: { box: string; device: string }, values: Readonly<Record<string, unknown>>) => ({ path: `store/${device}/reglages`, payload: JSON.stringify(values) }),
};

test("reglages : declares par le type, valeurs lues dans le fait appareil", async () => {
  const { buildConfigure } = await import("./device-families.js");
  registerDeviceFamily(REGLABLE);
  applyMessage("test-famille/b1/store/salon/type", "19", true, 1);
  assert.equal(boxState("famille-test", "b1")!.devices.get("salon")!.settings.get("course"), 19);
  assert.equal(applyMessage("test-famille/b1/store/salon/type", "500", true, 1)!.refused.length, 1, "valeur publiee hors bornes : refusee");
  assert.equal(boxState("famille-test", "b1")!.devices.get("salon")!.settings.get("course"), 19, "et l'ancienne valeur reste");
  const f = familyById("famille-test")!;
  assert.deepEqual(buildConfigure(f, { box: "b1", device: "salon" }, { course: 21 }), { topic: "test-famille/b1/store/salon/reglages", payload: '{"course":21}', retain: false });
});

test("reglages refuses : cle inconnue, hors bornes, appareil inconnu, type sans reglages, valeurs absentes", async () => {
  const { buildConfigure } = await import("./device-families.js");
  registerDeviceFamily(REGLABLE);
  applyMessage("test-famille/b1/store/salon/type", "19", true, 1);
  const f = familyById("famille-test")!;
  assert.ok("error" in buildConfigure(f, { box: "b1", device: "salon" }, { vitesse: 3 }));
  assert.ok("error" in buildConfigure(f, { box: "b1", device: "salon" }, { course: 0 }));
  assert.ok("error" in buildConfigure(f, { box: "b1", device: "salon" }, { course: "21" }), "un nombre attendu");
  assert.ok("error" in buildConfigure(f, { box: "b1", device: "cuisine" }, { course: 21 }));
  assert.ok("error" in buildConfigure(f, { box: "b1", device: "salon" }, {}));
  clearDeviceFamilies();
  registerDeviceFamily(STORE);
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  assert.ok("error" in buildConfigure(familyById("famille-test")!, { box: "b1", device: "salon" }, { course: 21 }), "type sans reglages");
});

test("reglages : declaration verifiee (nature permise, cles uniques, configure present)", () => {
  const k = REGLABLE.kinds[0]!;
  assert.throws(() => asFamily({ ...REGLABLE, kinds: [{ ...k, settings: [{ key: "mdp", kind: "secret", label: COURSE.label }] }] }), /non permise/);
  assert.throws(() => asFamily({ ...REGLABLE, kinds: [{ ...k, settings: [COURSE, COURSE] }] }), /meme cle/);
  assert.throws(() => asFamily({ ...REGLABLE, kinds: [{ ...k, settings: [{ ...COURSE, min: 5, max: 5 }] }] }), /bornes/);
  assert.throws(() => asFamily({ ...REGLABLE, configure: undefined }), /sans configure/);
});

// Choix d'appareils : une « centrale » choisit ses membres parmi les stores du meme boitier.
const MEMBRES = { key: "membres", kind: "devices", label: { fr: "Membres", en: "Members" }, kinds: ["store"] } as const;
const AVEC_CENTRALE = {
  ...REGLABLE,
  kinds: [REGLABLE.kinds[0]!, { id: "centrale", label: { fr: "Centrale", en: "Central" }, icon: { glyph: "C" }, controls: [STORE.kinds[0]!.controls[0]!], settings: [MEMBRES] }],
  read: (m: FamilyMessage): readonly Fact[] => {
    const c = /^store\/(tout|autre)\/type$/.exec(m.path);
    return c ? [{ fact: FACT.device, device: c[1]!, kind: "centrale", settings: { membres: JSON.parse(m.payload) as string[] } }] : REGLABLE.read(m);
  },
};

test("choix d'appareils : membres lus, et a l'enregistrement seulement des appareils du boitier d'un type permis", async () => {
  const { buildConfigure } = await import("./device-families.js");
  registerDeviceFamily(AVEC_CENTRALE);
  applyMessage("test-famille/b1/store/salon/type", "19", true, 1);
  applyMessage("test-famille/b1/store/cuisine/type", "store", true, 1);
  applyMessage("test-famille/b2/store/chambre/type", "store", true, 1);
  // une centrale annoncee AVANT un de ses membres garde la liste (forme seulement a la lecture)
  applyMessage("test-famille/b1/store/tout/type", '["salon","bureau"]', true, 1);
  assert.deepEqual(boxState("famille-test", "b1")!.devices.get("tout")!.settings.get("membres"), ["salon", "bureau"]);
  assert.equal(applyMessage("test-famille/b1/store/tout/type", '["salon","salon"]', true, 1)!.refused.length, 1, "doublon refuse");
  const f = familyById("famille-test")!, t = { box: "b1", device: "tout" };
  assert.deepEqual(buildConfigure(f, t, { membres: ["salon", "cuisine"] }), { topic: "test-famille/b1/store/tout/reglages", payload: '{"membres":["salon","cuisine"]}', retain: false });
  assert.deepEqual(buildConfigure(f, t, { membres: [] }), { topic: "test-famille/b1/store/tout/reglages", payload: '{"membres":[]}', retain: false }, "vider la liste est permis");
  assert.ok("error" in buildConfigure(f, t, { membres: ["bureau"] }), "appareil absent du boitier");
  assert.ok("error" in buildConfigure(f, t, { membres: ["chambre"] }), "appareil d'un AUTRE boitier");
  assert.ok("error" in buildConfigure(f, t, { membres: ["tout"] }), "lui-meme");
  applyMessage("test-famille/b1/store/autre/type", '["salon"]', true, 1);
  assert.equal(boxState("famille-test", "b1")!.devices.get("autre")!.kind, "centrale");
  assert.ok("error" in buildConfigure(f, t, { membres: ["autre"] }), "type non permis (une centrale)");
  assert.ok("error" in buildConfigure(f, t, { membres: "salon" }), "une liste attendue");
});

test("choix d'appareils : declaration verifiee (types choisissables connus de la famille)", () => {
  const c = AVEC_CENTRALE.kinds[1]!;
  assert.doesNotThrow(() => asFamily(AVEC_CENTRALE), "la declaration valable passe");
  assert.throws(() => asFamily({ ...AVEC_CENTRALE, kinds: [AVEC_CENTRALE.kinds[0]!, { ...c, settings: [{ ...MEMBRES, kinds: ["inconnu"] }] }] }), /inconnu/);
  assert.throws(() => asFamily({ ...AVEC_CENTRALE, kinds: [AVEC_CENTRALE.kinds[0]!, { ...c, settings: [{ ...MEMBRES, kinds: [] }] }] }), /choisissables/);
});

test("reorganiser : rang de 1 au nombre d'appareils du boitier, traduit par la famille ; tri par rang puis ordre des types", async () => {
  const { buildReorder, compareDevices } = await import("./device-families.js");
  const MOBILE = { ...AVEC_CENTRALE, reorder: ({ device }: { box: string; device: string }, rank: number) => ({ path: `store/${device}/rang`, payload: String(rank) }) };
  registerDeviceFamily(MOBILE);
  applyMessage("test-famille/b1/store/salon/type", "19", true, 1);
  applyMessage("test-famille/b1/store/cuisine/type", "store", true, 1);
  applyMessage("test-famille/b1/store/tout/type", '["salon"]', true, 1);
  const f = familyById("famille-test")!, t = { box: "b1", device: "tout" };
  assert.deepEqual(buildReorder(f, t, 1), { topic: "test-famille/b1/store/tout/rang", payload: "1", retain: false });
  assert.deepEqual(buildReorder(f, t, 3), { topic: "test-famille/b1/store/tout/rang", payload: "3", retain: false });
  assert.ok("error" in buildReorder(f, t, 4), "au-dela du nombre d'appareils");
  assert.ok("error" in buildReorder(f, t, 0));
  assert.ok("error" in buildReorder(f, t, 1.5));
  assert.ok("error" in buildReorder(f, t, "1"), "un nombre attendu");
  assert.ok("error" in buildReorder(f, { box: "b1", device: "bureau" }, 1), "appareil inconnu");
  assert.ok("error" in buildReorder(f, { box: "b2", device: "tout" }, 1), "autre boitier");
  // sans rang : dans l'ordre des types declares (store avant centrale ici), puis par nom
  const devs = boxState("famille-test", "b1")!.devices;
  assert.deepEqual([...devs.values()].sort((a, b) => compareDevices(f, a, b)).map((d) => d.name), ["cuisine", "salon", "tout"]);
  const inverse = { ...f, kinds: [...f.kinds].reverse() };
  assert.deepEqual([...devs.values()].sort((a, b) => compareDevices(inverse, a, b)).map((d) => d.name), ["tout", "cuisine", "salon"], "centrale declaree d'abord : en tete");
  clearDeviceFamilies();
  registerDeviceFamily(AVEC_CENTRALE);
  assert.ok("error" in buildReorder(familyById("famille-test")!, t, 1), "famille sans reorder");
  assert.throws(() => asFamily({ ...AVEC_CENTRALE, reorder: 3 }), /reorder/);
});

test("appareil disparu : sa carte s'en va ; types sur la page du boitier : onglet requis ; bouton a confirmer verifie", () => {
  const GERE = {
    ...STORE,
    kinds: [...STORE.kinds, { id: "tel", label: { fr: "Télécommande", en: "Remote" }, icon: { glyph: "R" }, place: "box", group: { fr: "Télécommandes", en: "Remotes" },
      controls: [{ kind: CONTROL.action, id: "oublier", label: { fr: "Supprimer", en: "Delete" }, confirm: { fr: "Supprimer ?", en: "Delete?" } }] }],
    read: (m: FamilyMessage): readonly Fact[] => m.path === "parti/salon" ? [{ fact: FACT.gone, device: "salon" }] : STORE.read(m),
  };
  registerDeviceFamily(GERE);
  const f = familyById("famille-test")!;
  const tel = f.kinds.find((k) => k.id === "tel")!;
  assert.deepEqual([tel.place, tel.group?.fr, tel.controls[0]!.kind === CONTROL.action ? tel.controls[0]!.confirm?.fr : null], ["box", "Télécommandes", "Supprimer ?"]);
  assert.equal(f.kinds.find((k) => k.id === "store")!.place, undefined, "par defaut : l'accueil");
  applyMessage("test-famille/b1/store/salon/type", "store", true, 1);
  applyMessage("test-famille/b1/store/cuisine/type", "store", true, 1);
  assert.deepEqual(applyMessage("test-famille/b1/parti/salon", "", true, 1)!.refused, []);
  assert.deepEqual([...boxState("famille-test", "b1")!.devices.keys()], ["cuisine"]);
  const k = GERE.kinds[1]!;
  assert.throws(() => asFamily({ ...GERE, kinds: [STORE.kinds[0]!, { ...k, group: undefined }] }), /onglet/);
  assert.throws(() => asFamily({ ...GERE, kinds: [STORE.kinds[0]!, { ...k, place: "cave" }] }), /emplacement/);
  assert.throws(() => asFamily({ ...GERE, kinds: [STORE.kinds[0]!, { ...k, controls: [{ ...k.controls[0]!, confirm: "Supprimer ?" }] }] }), /confirmation/);
  // action qui donne acces : gardee telle que la famille la declare, jamais ajoutee, et rien d'autre que true
  const secured = asFamily({ ...GERE, kinds: [STORE.kinds[0]!, { ...k, controls: [{ ...k.controls[0]!, secure: true }] }] }).kinds[1]!.controls[0]!;
  assert.equal(secured.kind === CONTROL.action ? secured.secure : null, true);
  assert.equal(tel.controls[0]!.kind === CONTROL.action ? tel.controls[0]!.secure : null, undefined);
  assert.throws(() => asFamily({ ...GERE, kinds: [STORE.kinds[0]!, { ...k, controls: [{ ...k.controls[0]!, secure: "oui" }] }] }), /secure/);
});

test("isolation : un reglage traduit hors du boitier est refuse", async () => {
  const { buildConfigure } = await import("./device-families.js");
  registerDeviceFamily({ ...REGLABLE, configure: () => ({ path: "../b2/reglages", payload: "x" }) });
  applyMessage("test-famille/b1/store/salon/type", "19", true, 1);
  assert.ok("error" in buildConfigure(familyById("famille-test")!, { box: "b1", device: "salon" }, { course: 21 }));
});

test("sante et reseau du boitier : verifies, et un fait partiel garde les autres valeurs", () => {
  registerDeviceFamily({ ...STORE, read: ({ path, payload }: FamilyMessage): readonly Fact[] =>
    path === "hb" ? [{ fact: FACT.box, health: { rssiDbm: Number(payload), uptimeS: 60 } }]
    : path === "sys" ? [{ fact: FACT.box, health: { lastReset: { fr: "Logiciel", en: "Software" } }, network: { ssid: "Maison", ip: "192.168.1.9", broker: "ha.local:1883" } }]
    : [] });
  applyMessage("test-famille/b1/hb", "-67", true, 1);
  applyMessage("test-famille/b1/sys", "", true, 1);
  const s = boxState("famille-test", "b1")!;
  assert.deepEqual([s.health.rssiDbm, s.health.uptimeS, s.health.lastReset?.fr], [-67, 60, "Logiciel"]);
  assert.deepEqual(s.network, { ssid: "Maison", ip: "192.168.1.9", broker: "ha.local:1883" });
  assert.equal(applyMessage("test-famille/b1/hb", "12", true, 1)!.refused.length, 1, "un signal positif n'existe pas");
  assert.equal(s.health.rssiDbm, -67, "la valeur d'avant reste");
});

test("rang d'affichage : entier dans ses bornes, garde quand un fait ne le dit pas", () => {
  registerDeviceFamily({ ...STORE, read: ({ path, payload }: FamilyMessage): readonly Fact[] =>
    path === "r" ? [{ fact: FACT.device, device: "salon", kind: "store", ...(payload ? { rank: Number(payload) } : {}) }] : [] });
  applyMessage("test-famille/b1/r", "2", true, 1);
  assert.equal(boxState("famille-test", "b1")!.devices.get("salon")!.rank, 2);
  applyMessage("test-famille/b1/r", "", true, 1);
  assert.equal(boxState("famille-test", "b1")!.devices.get("salon")!.rank, 2, "fait sans rang : le rang reste");
  assert.equal(applyMessage("test-famille/b1/r", "1.5", true, 1)!.refused.length, 1, "un rang est un entier");
});

test("presence : cloud coupe sur le boitier, dit tel quel ; repasse en ligne, l'indication s'efface", () => {
  registerDeviceFamily({ ...STORE, read: ({ path, payload }: FamilyMessage): Fact[] =>
    path === "en_ligne" ? [{ fact: FACT.presence, online: payload === "1", ...(payload === "coupe" ? { disabled: true } : {}) }] : [] });
  applyMessage("test-famille/b1/en_ligne", "coupe", true, 1);
  assert.deepEqual([boxState("famille-test", "b1")!.online, boxState("famille-test", "b1")!.disabled], [false, true]);
  applyMessage("test-famille/b1/en_ligne", "1", true, 2);
  assert.deepEqual([boxState("famille-test", "b1")!.online, boxState("famille-test", "b1")!.disabled], [true, false]);
  applyMessage("test-famille/b1/en_ligne", "0", true, 3);
  assert.equal(boxState("famille-test", "b1")!.disabled, false, "simple panne : pas « desactive »");
});

test("presence : boitier oublie sur lui-meme, marque pour retrait ; en ligne, il ne l'est plus", () => {
  registerDeviceFamily({ ...STORE, read: ({ path, payload }: FamilyMessage): Fact[] =>
    path === "en_ligne" ? [{ fact: FACT.presence, online: payload === "1", ...(payload === "oublie" ? { forgotten: true } : {}) }] : [] });
  applyMessage("test-famille/b2/en_ligne", "oublie", true, 1);
  assert.deepEqual([boxState("famille-test", "b2")!.forgotten, boxState("famille-test", "b2")!.disabled], [true, false]);
  applyMessage("test-famille/b2/en_ligne", "1", true, 2);
  assert.equal(boxState("famille-test", "b2")!.forgotten, false, "reappaire et reconnecte : plus oublie");
  applyMessage("test-famille/b2/en_ligne", "0", true, 3);
  assert.equal(boxState("famille-test", "b2")!.forgotten, false, "simple panne : pas « oublie »");
});

test("ordre d'oubli : traduit, borne au boitier, toujours retenu ; vide refuse ; absent, rien", () => {
  const avec: FamilyDecl = { ...STORE, unpair: () => ({ path: "cloud/forget", payload: "FORGET" }) };
  assert.deepEqual(buildUnpair(avec, "b1"), { topic: "test-famille/b1/cloud/forget", payload: "FORGET", retain: true });
  assert.equal(buildUnpair(STORE, "b1"), null, "famille qui ne sait pas le dire : rien a publier");
  assert.ok("error" in (buildUnpair({ ...STORE, unpair: () => ({ path: "cloud/forget", payload: "" }) }, "b1") ?? {}), "retenu vide = effacement, pas un ordre");
  assert.ok("error" in (buildUnpair({ ...STORE, unpair: () => ({ path: "../b2/cloud/forget", payload: "X" }) }, "b1") ?? {}), "jamais hors du boitier");
  assert.ok("error" in (buildUnpair(avec, "b/1") ?? {}), "boitier invalide");
});

test("nom du boitier : transmis retenu, borne au boitier ; vide ou trop long refuse ; absent, rien", () => {
  const avec: FamilyDecl = { ...STORE, boxName: (_t: { box: string }, name: string) => ({ path: "cloud/name", payload: name }) };
  assert.deepEqual(buildBoxName(avec, "b1", "Maison"), { topic: "test-famille/b1/cloud/name", payload: "Maison", retain: true });
  assert.equal(buildBoxName(STORE, "b1", "Maison"), null, "famille qui ne sait pas le dire : rien a publier");
  assert.ok("error" in (buildBoxName(avec, "b1", "  ") ?? {}), "nom vide refuse");
  assert.ok("error" in (buildBoxName(avec, "b1", "x".repeat(61)) ?? {}), "nom trop long refuse");
});

// Famille qui rend sa sauvegarde a la demande : `sauvegarde/demande` -> `sauvegarde/contenu`.
const AVEC_FICHIER: FamilyDecl = {
  ...STORE,
  boxFiles: [{ id: "sauvegarde", label: { fr: "Sauvegarde", en: "Backup" }, type: BOX_FILE_TYPE.json }],
  requestFile: (_t, file) => (file === "sauvegarde" ? { path: "sauvegarde/demande", payload: "GET" } : null),
  read(msg: FamilyMessage): Fact[] {
    return msg.path === "sauvegarde/contenu" ? [{ fact: FACT.file, file: "sauvegarde", content: msg.payload }] : [...STORE.read(msg)];
  },
};

test("fichiers du boitier : declaration verifiee (type connu, requestFile requis, identifiants uniques)", () => {
  const f = AVEC_FICHIER.boxFiles![0]!;
  assert.throws(() => asFamily({ ...AVEC_FICHIER, requestFile: undefined }), /sans requestFile/);
  assert.throws(() => asFamily({ ...AVEC_FICHIER, boxFiles: [{ ...f, type: "exe" }] }), /type « exe » inconnu/);
  assert.throws(() => asFamily({ ...AVEC_FICHIER, boxFiles: [f, f] }), /meme identifiant/);
  assert.throws(() => asFamily({ ...AVEC_FICHIER, boxFiles: [{ ...f, label: { fr: "Sauvegarde" } }] }), /libelle/);
  assert.equal(asFamily(AVEC_FICHIER).boxFiles?.length, 1);
});

test("fichiers du boitier : demande bornee au boitier, jamais retenue ; fichier inconnu refuse", () => {
  registerDeviceFamily(AVEC_FICHIER);
  const f = familyById("famille-test")!;
  assert.deepEqual(buildFileRequest(f, "b1", "sauvegarde"), { topic: "test-famille/b1/sauvegarde/demande", payload: "GET", retain: false });
  assert.ok("error" in buildFileRequest(f, "b1", "journal"), "fichier non declare");
  assert.ok("error" in buildFileRequest(f, "../b2", "sauvegarde"), "boitier invalide");
  clearDeviceFamilies();
  registerDeviceFamily({ ...AVEC_FICHIER, requestFile: () => ({ path: "sauvegarde/demande", payload: "GET", retain: true }) });
  assert.match(String((buildFileRequest(familyById("famille-test")!, "b1", "sauvegarde") as { error: string }).error), /retenue/);
  clearDeviceFamilies();
  registerDeviceFamily({ ...AVEC_FICHIER, requestFile: () => ({ path: "../b2/sauvegarde/demande", payload: "GET" }) });
  assert.ok("error" in buildFileRequest(familyById("famille-test")!, "b1", "sauvegarde"), "hors du boitier : refuse");
});

test("fichiers du boitier : remis a qui l'attend, puis oublie ; retenu, mal forme ou d'un autre boitier : refuse", async () => {
  registerDeviceFamily(AVEC_FICHIER);
  const attente = awaitBoxFile("famille-test", "b1", "sauvegarde", 1000);
  const autre = awaitBoxFile("famille-test", "b2", "sauvegarde", 50);
  // retenu sur le broker : refuse, et l'attente continue
  assert.match(applyMessage("test-famille/b1/sauvegarde/contenu", '{"v":0}', true, 1)!.refused.join(), /retenu/);
  assert.match(applyMessage("test-famille/b1/sauvegarde/contenu", "pas du json", false, 1)!.refused.join(), /mal forme/);
  assert.match(applyMessage("test-famille/b1/sauvegarde/contenu", JSON.stringify({ x: "a".repeat(BOX_FILE_MAX) }), false, 1)!.refused.join(), /trop gros/);
  assert.deepEqual(applyMessage("test-famille/b1/sauvegarde/contenu", '{"volets":[]}', false, 1)!.refused, []);
  assert.equal(await attente, '{"volets":[]}');
  assert.equal(await autre, null, "la sauvegarde de b1 n'est pas remise a qui attend b2");
  // rien n'est garde : une nouvelle attente n'obtient pas l'ancienne reponse
  assert.equal(await awaitBoxFile("famille-test", "b1", "sauvegarde", 30), null);
  // personne n'attend : rien a faire, aucun refus
  assert.deepEqual(applyMessage("test-famille/b1/sauvegarde/contenu", '{"volets":[]}', false, 1)!.refused, []);
});

test("carte declaree par le firmware : gardee si c'est un identifiant, refusee sinon", () => {
  registerDeviceFamily({ ...STORE, read: ({ path, payload }: FamilyMessage): Fact[] => (path === "carte" ? [{ fact: FACT.box, board: payload }] : []) });
  applyMessage("test-famille/b1/carte", "isno-super", true, 1);
  assert.equal(boxState("famille-test", "b1")!.board, "isno-super");
  assert.match(applyMessage("test-famille/b1/carte", "<script>", true, 2)!.refused.join(), /carte invalide/);
  assert.equal(boxState("famille-test", "b1")!.board, "isno-super", "un fait refuse ne change rien");
});

test("explication d'onglet : seulement pour un type range sur la page du boitier, en fr et en", () => {
  const k = STORE.kinds[0]!;
  const hint = { fr: "Ce que sont ces appareils.", en: "What these devices are." };
  assert.equal(asFamily({ ...STORE, kinds: [{ ...k, place: "box", group: { fr: "Onglet", en: "Tab" }, hint }] }).kinds[0]!.hint?.fr, hint.fr);
  assert.throws(() => asFamily({ ...STORE, kinds: [{ ...k, hint }] }), /explication/);
  assert.throws(() => asFamily({ ...STORE, kinds: [{ ...k, place: "box", group: { fr: "Onglet", en: "Tab" }, hint: { fr: "seul" } }] }), /fr et en/);
  assert.throws(() => asFamily({ ...STORE, kinds: [{ ...k, place: "box", group: { fr: "Onglet", en: "Tab" }, hint: { fr: "x".repeat(601), en: "y" } }] }), /600/);
  assert.equal(asFamily({ ...STORE, kinds: [{ ...k, place: "box", group: { fr: "Onglet", en: "Tab" }, hint: { fr: "x".repeat(400), en: "y" } }] }).kinds[0]!.hint?.fr.length, 400, "plus long qu'un libelle");
});

test("identifiant stable : un appareil renomme sur le boitier reste le meme appareil, sans doublon", () => {
  clearDeviceFamilies();
  registerDeviceFamily(STORE);
  const f = familyById("famille-test")!;
  const uids = (): (string | null)[][] => [...boxState("famille-test", "b1")!.devices].map(([slug, d]) => [slug, d.uid, d.name]);
  assert.deepEqual(applyFacts(f, "b1", [{ fact: FACT.device, device: "Salon", kind: "store", uid: "Salon", name: "Salon" }, { fact: FACT.device, device: "Cuisine", kind: "store", name: "Cuisine" }], 0), []);
  assert.deepEqual(uids(), [["Salon", "Salon", "Salon"], ["Cuisine", null, "Cuisine"]], "sans identifiant annonce : aucun (son identifiant de boitier en tiendra lieu)");
  assert.deepEqual(applyFacts(f, "b1", [{ fact: FACT.state, device: "Salon", control: "pos", value: 30 }], 0), []);
  // renomme : le boitier annonce le nouveau nom avec le MEME identifiant, AVANT de retirer l'ancien
  assert.deepEqual(applyFacts(f, "b1", [{ fact: FACT.device, device: "Sejour", kind: "store", uid: "Salon", name: "Séjour" }], 0), []);
  assert.deepEqual(uids(), [["Cuisine", null, "Cuisine"], ["Sejour", "Salon", "Séjour"]], "l'ancien identifiant de boitier s'en va : jamais deux appareils de meme identite");
  assert.deepEqual(applyFacts(f, "b1", [{ fact: FACT.gone, device: "Salon" }], 0), [], "le retrait de l'ancien, arrive apres, ne casse rien");
  assert.equal(boxState("famille-test", "b1")!.devices.get("Sejour")!.values.get("pos"), 30, "sa position connue le suit sous son nouveau nom");
  assert.equal(boxState("famille-test", "b1")!.devices.size, 2);
  // un identifiant invalide est refuse et ne vaut rien, l'appareil reste
  assert.deepEqual(applyFacts(f, "b1", [{ fact: FACT.device, device: "Bureau", kind: "store", uid: "pas valable" }], 0), ["identifiant stable refuse (Bureau)"]);
  assert.equal(boxState("famille-test", "b1")!.devices.get("Bureau")!.uid, null);
  // identites toujours distinctes, et jamais reattribuees : c'est le nouvel arrivant qui s'adapte
  const identities = (box: string): [string, string][] => [...boxState("famille-test", box)!.devices].map(([slug, d]): [string, string] => [slug, d.identity]).sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(identities("b1"), [["Bureau", "Bureau"], ["Cuisine", "Cuisine"], ["Sejour", "Salon"]], "renomme : l'identite d'origine ; sans identifiant stable : l'identifiant de boitier");
  // son identifiant stable est deja l'identite d'un autre : il prend son identifiant de boitier
  assert.deepEqual(applyFacts(f, "b3", [{ fact: FACT.device, device: "Salon", kind: "store" }, { fact: FACT.device, device: "Sejour", kind: "store", uid: "Salon" }], 0), []);
  assert.deepEqual(identities("b3"), [["Salon", "Salon"], ["Sejour", "Sejour"]]);
  // un appareil sans identifiant stable arrive sous l'identite d'un autre : refuse, l'autre garde la sienne
  assert.deepEqual(applyFacts(f, "b4", [{ fact: FACT.device, device: "Sejour", kind: "store", uid: "Salon" }, { fact: FACT.device, device: "Salon", kind: "store" }], 0), ["appareil refuse, son identite est celle d'un autre (Salon)"]);
  assert.deepEqual(identities("b4"), [["Sejour", "Salon"]]);
  // ni son identifiant stable ni son identifiant de boitier ne sont libres : refuse
  applyFacts(f, "b5", [{ fact: FACT.device, device: "B", kind: "store", uid: "A" }, { fact: FACT.device, device: "C", kind: "store" }], 0);
  assert.deepEqual(applyFacts(f, "b5", [{ fact: FACT.device, device: "A", kind: "store", uid: "C" }], 0), ["appareil refuse, son identite est celle d'un autre (A)"]);
  assert.deepEqual(identities("b5"), [["B", "A"], ["C", "C"]]);
  // une nouvelle annonce du meme appareil ne change rien a son identite
  applyFacts(f, "b3", [{ fact: FACT.device, device: "Sejour", kind: "store", uid: "Salon", name: "Séjour" }], 0);
  assert.deepEqual(identities("b3"), [["Salon", "Salon"], ["Sejour", "Sejour"]]);
  // renomme alors que son identite etait son identifiant de boitier (identifiant stable deja pris) : il la garde
  applyFacts(f, "b3", [{ fact: FACT.device, device: "Bureau", kind: "store", uid: "Salon" }], 0);
  assert.deepEqual(identities("b3"), [["Bureau", "Sejour"], ["Salon", "Salon"]]);
  // un autre boitier peut porter le meme identifiant : l'identite est par boitier
  applyFacts(f, "b2", [{ fact: FACT.device, device: "Salon", kind: "store", uid: "Salon" }], 0);
  assert.equal(boxState("famille-test", "b1")!.devices.get("Sejour")!.uid, "Salon");
});

test("un etat arrive AVANT l'annonce de son appareil n'est pas perdu (messages retenus sans ordre garanti)", () => {
  clearDeviceFamilies();
  registerDeviceFamily(STORE);
  const f = familyById("famille-test")!;
  assert.deepEqual(applyFacts(f, "b9", [{ fact: FACT.state, device: "Salon", control: "pos", value: 40 }], 0), [], "l'etat attend, il n'est pas refuse");
  assert.equal(boxState("famille-test", "b9")!.devices.size, 0, "aucun appareil n'est cree par un etat");
  assert.deepEqual(applyFacts(f, "b9", [{ fact: FACT.state, device: "Salon", control: "pos", value: 71 }], 0), [], "le dernier etat recu remplace le precedent");
  assert.deepEqual(applyFacts(f, "b9", [{ fact: FACT.device, device: "Salon", kind: "store", name: "Salon" }], 0), []);
  assert.equal(boxState("famille-test", "b9")!.devices.get("Salon")!.values.get("pos"), 71, "l'annonce applique l'etat en attente");
  // un etat en attente reste verifie contre le type : valeur hors bornes ou controle inconnu, refuses a l'annonce
  applyFacts(f, "b9", [{ fact: FACT.state, device: "Cuisine", control: "pos", value: 400 }, { fact: FACT.state, device: "Cuisine", control: "autre", value: 1 }], 0);
  assert.equal(applyFacts(f, "b9", [{ fact: FACT.device, device: "Cuisine", kind: "store", name: "Cuisine" }], 0).length, 2);
  assert.equal(boxState("famille-test", "b9")!.devices.get("Cuisine")!.values.size, 0);
  // ce qui n'a pas la forme d'une valeur de controle n'attend pas : refuse tout de suite, rien n'est garde
  assert.equal(applyFacts(f, "b9", [{ fact: FACT.state, device: "Garage", control: "pos", value: "x".repeat(5000) }, { fact: FACT.state, device: "Garage", control: "pos", value: { gros: [1, 2, 3] } }], 0).length, 2);
  assert.equal(boxState("famille-test", "b9")!.early.has("Garage"), false);
  // un appareil retire emporte son etat en attente
  applyFacts(f, "b9", [{ fact: FACT.state, device: "Bureau", control: "pos", value: 10 }, { fact: FACT.gone, device: "Bureau" }, { fact: FACT.device, device: "Bureau", kind: "store", name: "Bureau" }], 0);
  assert.equal(boxState("famille-test", "b9")!.devices.get("Bureau")!.values.size, 0);
});

test("nombre d'appareils : borne par la famille, dite une fois, et ceux deja la restent", () => {
  clearDeviceFamilies();
  assert.throws(() => asFamily({ ...STORE, devicesMax: 0 }), /devicesMax/);
  assert.throws(() => asFamily({ ...STORE, devicesMax: BOX_DEVICES_CAP + 1 }), /devicesMax/, "une famille ne depasse pas la borne du coeur");
  const k = STORE.kinds[0]!;
  registerDeviceFamily({ ...STORE, devicesMax: 2, kinds: [...STORE.kinds, { ...k, id: "telecommande", place: "box", group: { fr: "Télécommandes", en: "Remotes" } }] });
  const f = familyById("famille-test")!;
  const add = (device: string, kind = "store", uid?: string) => applyFacts(f, "b-plein", [{ fact: FACT.device, device, kind, ...(uid ? { uid } : {}) }], 0);
  const names = (): string[] => [...boxState("famille-test", "b-plein")!.devices.keys()];
  assert.deepEqual([add("a", "store", "a"), add("b")], [[], []]);
  assert.match(add("c")[0] ?? "", /maximum/);
  assert.deepEqual(add("d"), [], "le refus ne se repete pas au journal");
  assert.deepEqual(names(), ["a", "b"]);
  assert.deepEqual(add("b"), [], "un appareil deja la s'annonce encore");
  assert.deepEqual(add("a2", "store", "a"), [], "renomme : il garde sa place");
  assert.deepEqual(add("t1", "telecommande"), [], "les telecommandes de la page du boitier se comptent a part");
  assert.deepEqual(names(), ["b", "a2", "t1"]);
  assert.equal(homeDeviceCount("famille-test", "b-plein"), 2, "« N appareils » ne compte pas les telecommandes");
  applyFacts(f, "b-plein", [{ fact: FACT.gone, device: "b" }], 0);
  assert.deepEqual(add("c"), [], "une place liberee sert au suivant");
  // changer de type ne contourne pas la borne : t1 ne passe pas a l'accueil, deja plein
  add("t1");
  assert.equal(homeDeviceCount("famille-test", "b-plein"), 2);
  applyFacts(f, "b-plein", [{ fact: FACT.gone, device: "jamais-vu" }], 0);
  assert.deepEqual(add("e"), [], "le retrait d'un inconnu ne relance pas le journal");
  // sans borne declaree, et pour les types de la page du boitier : celle du coeur
  for (let i = 0; i < BOX_DEVICES_CAP + 10; i++) add(`r${i}`, "telecommande");
  assert.equal(names().filter((n) => /^[rt]\d/.test(n)).length, BOX_DEVICES_CAP);
});

test("broker : la taille maximale d'un message laisse passer le plus gros fichier d'un boitier, et rien de plus", async () => {
  const { readFileSync } = await import("node:fs");
  const conf = readFileSync("../config/mosquitto.conf", "utf8");
  assert.equal(Number(/^message_size_limit (\d+)$/m.exec(conf)?.[1]), BOX_FILE_MAX);
});

test("broker : un mosquitto.conf change demande son redemarrage, un fichier identique non", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "broker-")), template = mkdtempSync(join(tmpdir(), "modele-"));
  // les dossiers sont lus a l'import du module : un process neuf a chaque ecriture
  const write = (): string => execFileSync(process.execPath, [...process.execArgv.filter((a) => !a.startsWith("--test")), "--input-type=module", "-e",
    `const m = await import(${JSON.stringify(new URL("./broker-config.js", import.meta.url).href)}); console.log(m.writeBrokerConfig(["fam"]));`],
    { env: { ...process.env, BROKER_CONFIG_DIR: dir, BROKER_CONFIG_TEMPLATE: template }, encoding: "utf8" }).trim();
  writeFileSync(join(template, "mosquitto.conf"), "a\n");
  assert.equal(write(), "true", "premiere ecriture");
  assert.equal(write(), "false");
  writeFileSync(join(template, "mosquitto.conf"), "b\n");
  assert.equal(write(), "true", "conf changee, ACL identique");
});
