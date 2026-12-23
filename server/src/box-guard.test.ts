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
const { publishCommand, admit, deviceUsable, deviceOnline } = await import("./mqtt.js");
const { sendCommandFor } = await import("./account-actions.js");

registerDeviceFamily(asFamily({ id: FAM, label: { fr: "F", en: "F" }, icon: { glyph: "F" }, contract: FAMILY_CONTRACT, topicRoot: ROOT,
  kinds: [{ id: "volet", label: { fr: "V", en: "V" }, icon: { glyph: "V" }, controls: [{ kind: CONTROL.action, id: "haut", label: { fr: "H", en: "U" } }] }],
  boxControls: [{ id: "maj", label: { fr: "M", en: "U" }, update: true }, { id: "autre", label: { fr: "A", en: "O" } }],
  read: () => [], command: () => ({ path: "cmd", payload: "x" }), unpair: () => ({ path: "oubli", payload: "1" }) }));
const f = familyById(FAM)!;
const T0 = Date.parse("2026-12-23T12:00:00Z"), AFTER = Date.parse("2027-01-15T12:00:00Z");

test("quota : un usage normal passe ; debit, octets et nombre de sujets sont bornes", () => {
  for (let i = 0; i < 300; i++) assert.equal(g.meterMessage("normal", `s/${i}`, 10, true, T0), null);
  for (let i = 0; i < g.QUOTA.messagesPerMinute; i++) assert.equal(g.meterMessage("limite", "etat", 10, false, T0 + i), null);
  assert.equal(g.meterMessage("limite", "etat", 10, false, T0 + 59_000), g.BLOCK_REASON.rate);
  assert.equal(g.meterMessage("limite", "etat", 10, false, T0 + 61_000), null, "la minute suivante repart de zero");
  for (let i = 0; i < g.QUOTA.messagesPerMinute + 10; i++) assert.equal(g.meterMessage("retenus", "etat", 10, true, T0), null, "un retenu resservi n'est pas un message emis");
  let seen: string | null = null;
  for (let i = 0; i < 200 && !seen; i++) seen = g.meterMessage("lourd", "etat", 65536, false, T0);
  assert.equal(seen, g.BLOCK_REASON.rate, "peu de messages, mais tres gros");
  for (let i = 0; i < g.QUOTA.topics; i++) assert.equal(g.meterMessage("sujets", `s/${i}`, 10, true, T0), null);
  assert.equal(g.meterMessage("sujets", "s/trop", 10, false, T0), g.BLOCK_REASON.topics);
  assert.equal(g.meterMessage("long", "x".repeat(g.TOPIC_MAX), 10, false, T0), null);
  assert.equal(g.meterMessage("long", "x".repeat(g.TOPIC_MAX + 1), 10, false, T0), g.BLOCK_REASON.topics);
  // le sujet pese autant que la charge
  seen = null; let sent = 0;
  for (; sent < g.QUOTA.messagesPerMinute && !seen; sent++) seen = g.meterMessage("bavard", "x".repeat(250), 2000, false, T0);
  assert.equal(sent, Math.floor(g.QUOTA.bytesPerMinute / 2250) + 1);
  // une commande du portail relue par le relais n'est pas un sujet de la carte : elle ne s'efface jamais
  g.meterMessage("cmd", "set", 2, false, T0, true); g.meterMessage("cmd", "set", 0, false, T0, true);
  assert.equal(g.clearedTopics(T0 + 60_000).includes("set"), false);
});

test("quota : vider un sujet ne libere sa place qu'une fois le sujet efface du broker", () => {
  let r: string | null = null, n = 0;
  for (; n < 2000 && !r; n++) { r = g.meterMessage("ruse", `s/${n}`, 10, false, T0); r ??= g.meterMessage("ruse", `s/${n}`, 0, false, T0); }
  assert.equal(r, g.BLOCK_REASON.topics);
  assert.equal(n, g.QUOTA.topics + 1);
  g.meterMessage("propre", "a", 10, false, T0); g.meterMessage("propre", "a", 0, false, T0);
  g.meterMessage("propre", "b", 10, false, T0); g.meterMessage("propre", "b", 0, false, T0); g.meterMessage("propre", "b", 10, false, T0 + 5);
  const mine = (t: number): string[] => g.clearedTopics(t).filter((p) => p === "a" || p === "b");
  assert.deepEqual(mine(T0 + 59_000), []);
  assert.deepEqual(mine(T0 + 60_000), ["a"], "republie entre-temps : garde");
  assert.deepEqual(mine(T0 + 61_000), []);
});

test("mise a l'ecart : au passage du relais, appliquee au broker, gardee, puis levee toute seule", async () => {
  const log: string[] = [];
  let fail = false, broken = true;
  const applies = (): string[] => log.filter((l) => l.startsWith("acl"));
  g.startBoxGuard({
    apply: async () => { if (fail) throw new Error("superviseur absent"); await new Promise((r) => setTimeout(r, 5)); log.push(`acl ${g.blockedBoxes().join()}`); },
    erase: (topics) => { if (topics.length) log.push(`efface ${topics.length}${topics.some((x) => x.endsWith("/oubli")) ? " OUBLI" : ""}`); },
    kick: async (box) => { log.push(`coupe ${box}${broken ? " manquee" : ""}`); return !broken; },
  }, 1);
  await g.releaseDue(T0);
  assert.deepEqual(log, ["acl "], "au demarrage, l'ACL est relue meme sans changement");
  log.length = 0;
  // un sujet trop long, retenu, est efface lui aussi : resservi plus tard, il ferait ecarter la carte de nouveau
  const long = `${ROOT}/bavarde/${"x".repeat(g.TOPIC_MAX)}`;
  assert.equal(admit(long, 5, false, T0), false);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(log, ["acl bavarde", "efface 1"]);
  broken = false;
  await g.releaseDue(T0 + g.BLOCK_MS);
  log.length = 0; broken = true;
  applyFacts(f, "mauvais", [{ fact: FACT.presence, online: true }], T0);
  for (let i = 0; i < g.QUOTA.topics; i++) assert.equal(admit(i ? `${ROOT}/mauvais/s/${i}` : `${ROOT}/mauvais`, 5, false, T0), true);
  assert.equal(admit(`${ROOT}/mauvais/s/trop`, 5, false, T0), false, "le sujet sans chemin compte aussi");
  assert.equal(admit(`${ROOT}/mauvais/s/1`, 5, false, T0), false, "plus rien de lui n'est lu");
  assert.equal(admit(`${ROOT}/bon/s/1`, 5, false, T0), true, "les autres ne sont pas touches");
  assert.equal(admit(`${ROOT}/relay/s/1`, 5, false, T0), false);
  assert.equal(admit(`${ROOT}/a b/s/1`, 5, false, T0), false);
  assert.equal(deviceOnline(FAM, "mauvais"), false, "hors ligne des l'ecart : son testament ne passera pas");
  await new Promise((r) => setImmediate(r));   // l'ACL est en cours d'application : un tour de garde tombe la
  await g.releaseDue(T0 - 1);
  assert.equal(log.findIndex((l) => l.startsWith("efface")) > log.findIndex((l) => l.startsWith("acl")), true, "l'ACL d'abord : avant elle, la carte recevrait des commandes vides");
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(log, ["acl mauvais", `efface ${g.QUOTA.topics + 1}`], "une seule fois, et personne n'est coupe");
  assert.equal(admit(`${ROOT}/mauvais/oubli`, 5, false, T0), false);
  admit(`${ROOT}/mauvais/reste`, 5, true, T0);
  await g.releaseDue(T0);
  assert.equal(log.at(-1), "efface 1", "un reste vu plus tard part au tour suivant, l'ordre d'oubli attend la carte");
  assert.equal(g.gateOf(FAM, "mauvais"), g.GATE.blocked);
  assert.throws(() => publishCommand(`${ROOT}/mauvais/cmd`, "x", false, true), /non admise/);
  assert.throws(() => publishCommand(`${ROOT}/mauvais/oubli`, "x", true, true), /relais/, "l'ordre d'oubli, retenu, l'attend");
  await store.saveBoxBlock({ deviceId: "relay", reason: "rate", until: T0 + g.BLOCK_MS });
  await g.loadBlocks();
  assert.deepEqual(g.blockedBoxes(), ["mauvais"], "un redemarrage du portail ne le readmet pas, et le relais n'est jamais ecarte");
  await store.removeBoxBlock("relay");
  await g.releaseDue(T0 + g.BLOCK_MS - 1);
  assert.equal(applies().length, 1, "pas avant terme");
  fail = true;
  await g.releaseDue(T0 + g.BLOCK_MS);
  assert.equal(applies().length, 1);
  fail = false;
  await g.releaseDue(T0 + g.BLOCK_MS + 1);
  assert.deepEqual(log.slice(-2), ["acl ", "coupe mauvais manquee"], "ACL retentee au tour suivant, puis cette carte seule est rebranchee");
  broken = false;
  await g.releaseDue(T0 + g.BLOCK_MS + 2);
  await g.releaseDue(T0 + g.BLOCK_MS + 3);
  assert.deepEqual(log.slice(-2), ["coupe mauvais manquee", "coupe mauvais"], "coupure manquee : retentee une fois, pas plus");
  assert.equal(g.gateOf(FAM, "mauvais"), g.GATE.open);
  assert.deepEqual(await store.listBoxBlocks(), []);
});

test("ACL : un boitier ecarte est interdit a son nom ; un nom fautif est ignore sans bloquer les autres", () => {
  const acl = brokerAcl(["a", "b"], ["relay", "x\nuser relay", "a b", "opf-1"]);
  assert.match(acl, /^user opf-1\ntopic deny a\/opf-1\/#\ntopic deny b\/opf-1\/#$/m);
  assert.match(acl, /^pattern readwrite a\/%u\/#$/m);
  assert.equal(acl.match(/deny/g)?.length, 2);
  assert.equal(acl.match(/^user /gm)?.length, 2, "le relais et le boitier ecarte");
  assert.doesNotMatch(brokerAcl(["a"]), /deny/);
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
    setPublished(FAM, ["1.0.0"], AFTER - 1);
    assert.equal(g.gateOf(FAM, "perso"), g.GATE.open, "version jamais vue : pas jugee sur une liste lue avant elle");
    setPublished(FAM, ["1.0.0"], AFTER);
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
