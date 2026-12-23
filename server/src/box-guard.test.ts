import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "garde-"));
process.env.DB_PATH = join(dir, "t.db");
process.env.PORTAL_CONFIG = join(dir, "portal.config.json");
const FAM = "fam-garde", ROOT = "racine-garde";
writeFileSync(process.env.PORTAL_CONFIG, JSON.stringify({ configured: true, db: { kind: "sqlite" }, officialVersions: { [FAM]: {
  releasesUrl: "https://exemple.invalid/r", from: "2027-01-15", installUrl: "https://exemple.org/i", contributeUrl: "https://exemple.org/c" } } }));
const store = await import("./store.js");
await store.init();
const g = await import("./box-guard.js");
const { registerDeviceFamily, familyById, applyFacts, asFamily } = await import("./device-families.js");
const { FACT, FAMILY_CONTRACT, CONTROL } = await import("./family-contract.js");
const { setPublished } = await import("./official-versions.js");
const { brokerAcl } = await import("./broker-config.js");
const { publishCommand, admit, deviceUsable } = await import("./mqtt.js");
const { sendCommandFor } = await import("./account-actions.js");

registerDeviceFamily(asFamily({ id: FAM, label: { fr: "F", en: "F" }, icon: { glyph: "F" }, contract: FAMILY_CONTRACT, topicRoot: ROOT,
  kinds: [{ id: "volet", label: { fr: "V", en: "V" }, icon: { glyph: "V" }, controls: [{ kind: CONTROL.action, id: "haut", label: { fr: "H", en: "U" } }] }],
  boxControls: [{ id: "maj", label: { fr: "M", en: "U" }, update: true }, { id: "autre", label: { fr: "A", en: "O" } }],
  read: () => [], command: () => ({ path: "cmd", payload: "x" }) }));
const f = familyById(FAM)!;
const T0 = Date.parse("2026-12-23T12:00:00Z"), AFTER = Date.parse("2027-01-15T12:00:00Z");

test("quota : un usage normal passe, le debit et le nombre de sujets sont bornes", () => {
  for (let i = 0; i < 300; i++) assert.equal(g.meterMessage("normal", `s/${i}`, false, true, T0), null);
  for (let i = 0; i < g.QUOTA.messagesPerMinute; i++) assert.equal(g.meterMessage("limite", "etat", false, false, T0 + i), null);
  assert.equal(g.meterMessage("limite", "etat", false, false, T0 + 59_000), g.BLOCK_REASON.rate);
  assert.equal(g.meterMessage("limite", "etat", false, false, T0 + 61_000), null, "la minute suivante repart de zero");
  for (let i = 0; i < g.QUOTA.messagesPerMinute + 10; i++) assert.equal(g.meterMessage("retenus", "etat", false, true, T0), null, "un retenu resservi n'est pas un message emis");
  for (let i = 0; i < g.QUOTA.topics; i++) assert.equal(g.meterMessage("sujets", `s/${i}`, false, true, T0), null);
  g.meterMessage("sujets", "s/0", true, false, T0);
  assert.equal(g.meterMessage("sujets", "s/neuf", false, false, T0), null, "un sujet efface laisse sa place");
  assert.equal(g.meterMessage("sujets", "s/trop", false, false, T0), g.BLOCK_REASON.topics);
});

test("mise a l'ecart : au passage du relais, appliquee au broker, gardee, puis levee toute seule", async () => {
  let applied: string[][] = [];
  let fail = false;
  g.startBoxGuard(async () => { if (fail) throw new Error("superviseur absent"); applied.push(g.blockedBoxes(T0)); });
  for (let i = 0; i < g.QUOTA.topics; i++) assert.equal(admit(`${ROOT}/mauvais/s/${i}`, false, false, T0), true);
  assert.equal(admit(`${ROOT}/mauvais/s/trop`, false, false, T0), false);
  assert.equal(admit(`${ROOT}/mauvais/s/1`, false, false, T0), false, "plus rien de lui n'est lu");
  assert.equal(admit(`${ROOT}/bon/s/1`, false, false, T0), true, "les autres ne sont pas touches");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(applied, [["mauvais"]]);
  assert.equal(g.gateOf(FAM, "mauvais", T0), g.GATE.blocked);
  await g.loadBlocks();
  assert.deepEqual(g.blockedBoxes(T0), ["mauvais"], "un redemarrage du portail ne le readmet pas");
  await g.releaseDue(T0 + g.BLOCK_MS - 1);
  assert.equal(applied.length, 1, "pas avant terme");
  fail = true;
  await g.releaseDue(T0 + g.BLOCK_MS);
  assert.equal(applied.length, 1);
  fail = false;
  await g.releaseDue(T0 + g.BLOCK_MS + 1);
  assert.deepEqual(applied.at(-1), [], "ACL non appliquee : retentee au tour suivant");
  assert.equal(applied.length, 2);
  assert.equal(g.gateOf(FAM, "mauvais", T0), g.GATE.open);
  assert.deepEqual(await store.listBoxBlocks(), []);
});

test("ACL : un boitier ecarte est interdit a son nom, jamais le relais ni un nom invalide", () => {
  const acl = brokerAcl(["a", "b"], ["opf-1"]);
  assert.match(acl, /^user opf-1\ntopic deny a\/opf-1\/#\ntopic deny b\/opf-1\/#$/m);
  assert.match(acl, /^pattern readwrite a\/%u\/#$/m);
  assert.doesNotMatch(brokerAcl(["a"]), /deny/);
  assert.throws(() => brokerAcl(["a"], ["relay"]), /invalide/);
  assert.throws(() => brokerAcl(["a"], ["x\nuser relay"]), /invalide/);
});

test("version non officielle : commandee jusqu'a la date, plus apres, sauf pour se mettre a jour ou s'oublier", async () => {
  const now = Date.now;
  const at = (t: number): void => { Date.now = () => t; };
  try {
    at(T0);
    setPublished(FAM, ["1.0.0"], AFTER);
    applyFacts(f, "perso", [{ fact: FACT.presence, online: true }, { fact: FACT.box, firmware: "1.0.0-perso" }], T0);
    applyFacts(f, "off", [{ fact: FACT.presence, online: true }, { fact: FACT.box, firmware: "1.0.0" }], T0);
    assert.equal(deviceUsable(FAM, "perso"), true, "avant la date, rien ne change");
    at(AFTER);
    assert.equal(g.gateOf(FAM, "perso"), g.GATE.unofficial);
    assert.equal(deviceUsable(FAM, "perso"), false);
    assert.equal(deviceUsable(FAM, "off"), true);
    assert.throws(() => publishCommand(`${ROOT}/perso/cmd`, "x", false), /non admise/);
    assert.throws(() => publishCommand(`${ROOT}/perso/cmd`, "x", false, true), /relais/, "mise a jour et oubli passent (il ne manque que le relais)");
    assert.throws(() => publishCommand(`${ROOT}/off/cmd`, "x", false), /relais/);
    // la mise a jour se reconnait a sa declaration, pas a son nom
    await store.createAccount("c", "C", null, 5, false);
    await store.addDevice({ deviceId: "perso", accountId: "c", name: "P", firmware: FAM });
    applyFacts(f, "perso", [{ fact: FACT.box, firmware: "1.0.0-perso", actions: { maj: true, autre: true } }], T0);
    const flags: (boolean | undefined)[] = [];
    const io = { publish: (_t: string, _p: string, _r: boolean, even?: boolean) => { flags.push(even); }, online: () => true };
    const { COMMAND_ORIGIN } = await import("./module-contract.js");
    for (const c of ["maj", "autre"]) await sendCommandFor("c", { box: "perso" }, c, null, COMMAND_ORIGIN.voice, io);
    assert.deepEqual(flags, [true, false]);
    applyFacts(f, "perso", [{ fact: FACT.box, firmware: "1.0.0" }], AFTER);
    assert.equal(deviceUsable(FAM, "perso"), true, "revenu a une version officielle : admis tout de suite");
  } finally { Date.now = now; }
});
