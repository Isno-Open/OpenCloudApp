// Listes du boitier (boxLists) : schema declare par une famille, liste lue des faits, liste envoyee par
// un utilisateur verifiee ENTIERE avant d'atteindre la famille. Les essais d'envoi passent par
// sendBoxList, le seul chemin de la route /api/boitier/list vers writeList().
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CONTROL, FACT, FAMILY_CONTRACT, LIST_FIELD, WEEKDAY_PRESET, type BoxListDecl, type Fact, type ListChoiceOption, type FamilyDecl, type ListItem } from "./family-contract.js";
import { asFamily, registerDeviceFamily, clearDeviceFamilies, applyMessage, boxState, buildListWrite, sendBoxList, familyById, LIST_SEND, LIST_PAYLOAD_MAX } from "./device-families.js";
import { checkListItems, completeItem, fieldVisible, LIST_CHECK } from "./record-list.js";

const ORDER = { open: "open", close: "close", stop: "stop", position: "position" } as const;
const T = (fr: string): { fr: string; en: string } => ({ fr, en: fr });

const HORAIRES: BoxListDecl = {
  id: "horaires", label: T("Horaires"), addLabel: T("Ajouter un programme"), max: 4, enabled: "enabled",
  hint: T("Le boitier ouvre et ferme tout seul a ces heures."),
  fields: [
    { kind: LIST_FIELD.toggle, key: "enabled", label: T("Actif") },
    { kind: LIST_FIELD.choice, key: "device", label: T("Appareil") },
    { kind: LIST_FIELD.choice, key: "order", label: T("Ordre"), options: Object.values(ORDER).map((v) => ({ value: v, label: T(v) })) },
    { kind: LIST_FIELD.number, key: "position", label: T("Position"), min: 0, max: 100, step: 5, unit: "%", visibleWhen: { field: "order", equals: [ORDER.position] } },
    { kind: LIST_FIELD.time, key: "time", label: T("Heure") },
    { kind: LIST_FIELD.weekdays, key: "days", label: T("Jours") },
    { kind: LIST_FIELD.toggle, key: "vary", label: T("Heure variable"), short: T("heure variable") },
  ],
  defaults: { enabled: true, order: ORDER.open, time: "07:00", days: WEEKDAY_PRESET.week, vary: false },
};

/** Ce que writeList a recu : une liste qui n'y arrive pas n'a pas atteint la famille. */
let written: (readonly ListItem[])[] = [];
const FAM: FamilyDecl = {
  id: "famille-horaires", label: T("Horaires"), icon: { glyph: "H" }, contract: FAMILY_CONTRACT, topicRoot: "fh",
  kinds: [{ id: "volet", label: T("Volet"), icon: { glyph: "V" }, controls: [{ kind: CONTROL.action, id: "up", label: T("Monter") }] }],
  boxLists: [HORAIRES],
  read({ path, payload }): Fact[] {
    if (path === "status") return [{ fact: FACT.presence, online: payload === "online" }];
    if (path === "horaires/refus") return [{ fact: FACT.listRefused, list: "horaires", reason: { fr: payload, en: payload } }];
    if (path !== "horaires") return [];
    const o: unknown = JSON.parse(payload);
    if (!o || typeof o !== "object" || !("items" in o) || !("devices" in o) || !Array.isArray(o.devices) || !Array.isArray(o.items)) return [];
    return [{ fact: FACT.list, list: "horaires", items: o.items,
      options: { device: o.devices.map((d: unknown) => ({ value: String(d), label: T(String(d)), group: T("Volets") })) } }];
  },
  command: () => null,
  writeList(_target, _list, items) {
    written.push(items);
    return { path: "horaires/set", payload: JSON.stringify(items) };
  },
};

const PROG = { enabled: true, device: "salon", order: ORDER.open, time: "07:30", days: WEEKDAY_PRESET.week, vary: true };
/** Le boitier publie sa liste ; `retained` : rejouee par le broker (abonnement, reconnexion du relais). */
const publishBox = (items: unknown[], devices = ["salon", "chambre"], retained = true): string[] =>
  applyMessage("fh/b1/horaires", JSON.stringify({ items, devices }), retained, 1)?.refused ?? ["aucune famille"];

beforeEach(() => { clearDeviceFamilies(); written = []; });

test("listes : declaration verifiee (natures, visibilite, interrupteur, valeurs par defaut, bornes, writeList)", () => {
  assert.doesNotThrow(() => asFamily(FAM));
  const withList = (l: unknown): unknown => ({ ...FAM, boxLists: [l] });
  const f = HORAIRES.fields;
  assert.throws(() => asFamily({ ...FAM, writeList: undefined }), /sans writeList/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, max: 0 })), /nombre maximal/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, max: 65 })), /nombre maximal/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, addLabel: undefined })), /addLabel/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [] })), /champs/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: "couleur", key: "c", label: T("c") }] })), /nature/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, f[0]] })), /deux champs/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: LIST_FIELD.number, key: "n", label: T("n"), min: 5, max: 5, step: 1 }] })), /mal borne/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: LIST_FIELD.text, key: "t", label: T("t"), maxLength: 0 }] })), /longueur/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: LIST_FIELD.choice, key: "c", label: T("c"), options: [{ value: "a", label: T("a") }, { value: "a", label: T("b") }] }] })), /options/);
  // visibilite : liee a un champ declare AVANT, choix ou case, valeurs possibles pour lui
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [f[3], ...f.slice(0, 3)] })), /visibilite/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: LIST_FIELD.text, key: "t", label: T("t"), maxLength: 4, visibleWhen: { field: "time", equals: ["07:00"] } }] })), /visibilite/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: LIST_FIELD.text, key: "t", label: T("t"), maxLength: 4, visibleWhen: { field: "order", equals: ["ouvrir"] } }] })), /visibilite/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, fields: [...f, { kind: LIST_FIELD.text, key: "t", label: T("t"), maxLength: 4, visibleWhen: { field: "vary", equals: [] } }] })), /visibilite/);
  // interrupteur : une case toujours visible
  assert.throws(() => asFamily(withList({ ...HORAIRES, enabled: "time" })), /interrupteur/);
  // valeurs par defaut : champs connus, dans leurs bornes
  assert.throws(() => asFamily(withList({ ...HORAIRES, defaults: { inconnu: 1 } })), /champ inconnu/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, defaults: { time: "25:00" } })), /par defaut refusee/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, defaults: { order: "ouvrir" } })), /par defaut refusee/);
  assert.throws(() => asFamily(withList({ ...HORAIRES, defaults: { days: 128 } })), /par defaut refusee/);
});

test("listes : lues des faits, options du boitier gardees, refusees ENTIERES si un element sort du schema", () => {
  registerDeviceFamily(FAM);
  assert.deepEqual(publishBox([PROG, { ...PROG, order: ORDER.position, position: 70, device: "chambre" }]), []);
  const st = boxState("famille-horaires", "b1")!.lists.get("horaires")!;
  assert.equal(st.items?.length, 2);
  assert.deepEqual(st.options.device?.map((o) => o.value), ["salon", "chambre"]);
  // un champ masque publie par le boitier est ecarte (il ne veut rien dire), pas un refus
  assert.deepEqual(publishBox([{ ...PROG, position: 40 }]), []);
  assert.deepEqual(boxState("famille-horaires", "b1")!.lists.get("horaires")!.items, [PROG]);
  // un element hors schema : la liste entiere est refusee, la precedente reste
  for (const bad of [[{ ...PROG, device: "grenier" }], [{ ...PROG, time: "7h30" }], [PROG, PROG, PROG, PROG, PROG], [{ ...PROG, order: ORDER.position }]]) {
    assert.equal(publishBox(bad).length, 1, JSON.stringify(bad));
    assert.deepEqual(boxState("famille-horaires", "b1")!.lists.get("horaires")!.items, [PROG]);
  }
  // options d'un choix a options fixes, ou d'un champ inconnu : refusees
  const variants: Record<string, ListChoiceOption[]>[] = [{ order: [{ value: "x", label: T("x") }] }, { inconnu: [{ value: "x", label: T("x") }] }];
  for (const options of variants) {
    clearDeviceFamilies();
    registerDeviceFamily({ ...FAM, read: (): Fact[] => [{ fact: FACT.list, list: "horaires", options }] });
    assert.equal(applyMessage("fh/b1/y", "", true, 1)!.refused.length, 1, JSON.stringify(options));
  }
});

test("envoi : la liste est verifiee contre le schema (bornes, nombre, options, visibilite) avant la famille", () => {
  registerDeviceFamily(FAM);
  const f = familyById("famille-horaires")!;
  // la traduction de la famille n'est pas dans la declaration enregistree : aucun appelant (une route)
  // ne l'atteint sans passer par la verification
  assert.equal("writeList" in f, false);
  assert.match(String(Object.values(buildListWrite(f, "b1", "horaires", [PROG]))), /pas encore recue/, "liste jamais publiee par le boitier");
  publishBox([PROG]);
  const refuse = (items: unknown, why: RegExp): void => {
    const r = buildListWrite(f, "b1", "horaires", items);
    assert.ok("error" in r, JSON.stringify(items));
    assert.match(r.error, why);
  };
  refuse({ items: [] }, /liste/);
  refuse([PROG, PROG, PROG, PROG, PROG], /au plus/);
  refuse([{ ...PROG, time: "24:00" }], /time/);
  refuse([{ ...PROG, days: 128 }], /days/);
  refuse([{ ...PROG, days: 1.5 }], /days/);
  refuse([{ ...PROG, device: "grenier" }], /device/);
  refuse([{ ...PROG, order: "ouvrir" }], /order/);
  refuse([{ ...PROG, enabled: "oui" }], /enabled/);
  refuse([{ ...PROG, couleur: "rouge" }], /inconnu/);
  refuse([{ ...PROG, position: 50 }], /masque/);
  refuse([{ ...PROG, order: ORDER.position }], /requis/);
  refuse([{ ...PROG, order: ORDER.position, position: 101 }], /position/);
  refuse([{ ...PROG, order: ORDER.position, position: 52 }], /position/);
  const { vary: _v, ...noVary } = PROG;
  refuse([noVary], /requis/);
  refuse([null], /objet/);
  assert.equal(written.length, 0, "aucune liste refusee n'a atteint la famille");
  const ok = buildListWrite(f, "b1", "horaires", [PROG, { ...PROG, order: ORDER.position, position: 70 }]);
  assert.ok(!("error" in ok));
  assert.equal(ok.topic, "fh/b1/horaires/set");
  assert.equal(ok.retain, false);
  assert.deepEqual(written, [[PROG, { ...PROG, order: ORDER.position, position: 70 }]]);
  assert.ok("error" in buildListWrite(f, "b1", "inconnue", [PROG]));
  assert.ok("error" in buildListWrite(f, "../b2", "horaires", [PROG]));
});

test("envoi : la traduction de la famille reste bornee au boitier, jamais retenue, charge bornee", () => {
  const box = (w: FamilyDecl["writeList"]): FamilyDecl => { clearDeviceFamilies(); registerDeviceFamily({ ...FAM, writeList: w }); publishBox([PROG]); return familyById("famille-horaires")!; };
  assert.ok("error" in buildListWrite(box(() => ({ path: "../b2/horaires/set", payload: "[]" })), "b1", "horaires", [PROG]));
  assert.ok("error" in buildListWrite(box(() => ({ path: "horaires/set", payload: "[]", retain: true })), "b1", "horaires", [PROG]));
  assert.ok("error" in buildListWrite(box(() => ({ path: "horaires/set", payload: "x".repeat(LIST_PAYLOAD_MAX + 1) })), "b1", "horaires", [PROG]));
  assert.ok(!("error" in buildListWrite(box(() => ({ path: "horaires/set", payload: "x".repeat(LIST_PAYLOAD_MAX) })), "b1", "horaires", [PROG])));
});

test("envoi de bout en bout (chemin de la route) : liste fausse jamais publiee ; enregistree ou refusee a la reponse du boitier", async () => {
  registerDeviceFamily(FAM);
  const f = familyById("famille-horaires")!;
  publishBox([PROG]);
  const published: string[] = [];
  const io = (answer: (() => void) | null, online = true): Parameters<typeof sendBoxList>[4] => ({
    online, timeoutMs: 50, publish: (topic) => { published.push(topic); if (answer) answer(); },
  });
  // liste hors schema : ni la famille ni le relais ne la voient
  const bad = await sendBoxList(f, "b1", "horaires", [{ ...PROG, time: "25:61" }], io(null));
  assert.equal(bad.outcome, LIST_SEND.invalid);
  assert.equal(written.length, 0);
  assert.equal(published.length, 0);
  // hors ligne : rien ne part
  assert.equal((await sendBoxList(f, "b1", "horaires", [PROG], io(null, false))).outcome, LIST_SEND.offline);
  assert.equal(published.length, 0);
  // le boitier republie sa liste : enregistree, et la liste gardee est la SIENNE
  const next = [{ ...PROG, time: "08:00" }];
  // la liste RETENUE rejouee pendant l'attente (reconnexion du relais) met l'etat a jour sans repondre
  const replayed = await sendBoxList(f, "b1", "horaires", next, io(() => publishBox([PROG])));
  assert.equal(replayed.outcome, LIST_SEND.noAnswer);
  const saved = await sendBoxList(f, "b1", "horaires", next, io(() => publishBox(next, undefined, false)));
  assert.equal(saved.outcome, LIST_SEND.saved);
  assert.deepEqual(boxState("famille-horaires", "b1")!.lists.get("horaires")!.items, next);
  // le boitier refuse : la raison revient, la liste gardee ne change pas
  const refused = await sendBoxList(f, "b1", "horaires", [PROG], io(() => applyMessage("fh/b1/horaires/refus", "une position ne vise qu'un volet", false, 1)));
  assert.deepEqual(refused, { outcome: LIST_SEND.refused, reason: { fr: "une position ne vise qu'un volet", en: "une position ne vise qu'un volet" } });
  assert.deepEqual(boxState("famille-horaires", "b1")!.lists.get("horaires")!.items, next);
  // un refus RETENU sur le broker n'est pas une reponse (il y resterait et se rejouerait)
  assert.equal((await sendBoxList(f, "b1", "horaires", [PROG], io(() => applyMessage("fh/b1/horaires/refus", "vieux", true, 1)))).outcome, LIST_SEND.noAnswer);
  // deux envois de la meme liste : le second est refuse tant que le premier attend (la reponse du
  // boitier ne dit pas a quel envoi elle repond)
  let release: () => void = () => undefined;
  const first = sendBoxList(f, "b1", "horaires", next, { online: true, timeoutMs: 1000, publish: () => { release = () => publishBox(next, undefined, false); } });
  assert.equal((await sendBoxList(f, "b1", "horaires", [PROG], io(null))).outcome, LIST_SEND.busy);
  release();
  assert.equal((await first).outcome, LIST_SEND.saved);
  // relais indisponible
  const down = await sendBoxList(f, "b1", "horaires", [PROG], { online: true, timeoutMs: 50, publish: () => { throw new Error("relais"); } });
  assert.equal(down.outcome, LIST_SEND.relayDown);
});

test("visibilite et element neuf : valeurs par defaut, champ masque absent, champ revenu complete", () => {
  const opts = { device: [{ value: "salon", label: T("salon") }] };
  const fresh = completeItem(HORAIRES, opts, {}, "2026-12-02");
  assert.deepEqual(fresh, { enabled: true, device: "salon", order: ORDER.open, time: "07:00", days: WEEKDAY_PRESET.week, vary: false });
  assert.ok(!("error" in checkListItems(HORAIRES, opts, [fresh], LIST_CHECK.write)));
  const pos = HORAIRES.fields.find((x) => x.key === "position")!;
  assert.equal(fieldVisible(HORAIRES, fresh, pos), false);
  // l'ordre passe a « position » : le champ apparait, avec sa plus petite valeur
  const moved = completeItem(HORAIRES, opts, { ...fresh, order: ORDER.position }, "2026-12-02");
  assert.equal(moved.position, 0);
  // et repart quand l'ordre change de nouveau (une valeur gardee dans le brouillon ne part pas)
  assert.equal("position" in completeItem(HORAIRES, opts, { ...moved, order: ORDER.close }, "2026-12-02"), false);
  // date : seulement une date qui existe
  const dated: BoxListDecl = { ...HORAIRES, fields: [{ kind: LIST_FIELD.date, key: "day", label: T("Jour") }], enabled: undefined, defaults: undefined };
  assert.ok(!("error" in checkListItems(dated, {}, [{ day: "2028-02-29" }], LIST_CHECK.write)));
  assert.ok("error" in checkListItems(dated, {}, [{ day: "2026-02-29" }], LIST_CHECK.write));
  assert.ok("error" in checkListItems(dated, {}, [{ day: "2026-2-1" }], LIST_CHECK.write));
  // une propriete heritee n'est pas une valeur
  assert.ok("error" in checkListItems(dated, {}, [Object.create({ day: "2026-01-01" })], LIST_CHECK.write));
});
