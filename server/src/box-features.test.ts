// Fonctions d'un firmware (features) et listes qui en exigent une (requires) : la famille les declare et
// dit, boitier par boitier, s'il les gere ; le coeur n'envoie pas une liste a un boitier qui a dit ne pas
// la gerer, et le portail le montre (missingFeature, le seul juge).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CONTROL, FACT, FAMILY_CONTRACT, LIST_FIELD, type BoxListDecl, type Fact, type FamilyDecl, type FeatureDecl } from "./family-contract.js";
import { asFamily, registerDeviceFamily, clearDeviceFamilies, applyMessage, boxState, buildListWrite, familyById, missingFeature } from "./device-families.js";

const T = (fr: string): { fr: string; en: string } => ({ fr, en: fr });
/** Les fonctions de la famille d'essai, nommees une fois. */
const FEATURE_ID = { schedules: "schedules", other: "autre" } as const;
const SCHEDULES: FeatureDecl = { id: FEATURE_ID.schedules, label: T("Horaires"), since: "0.2.21" };
const LIST: BoxListDecl = { id: "horaires", label: T("Horaires"), addLabel: T("Ajouter"), max: 4, requires: FEATURE_ID.schedules,
  fields: [{ kind: LIST_FIELD.time, key: "time", label: T("Heure") }] };
const UPDATE = { id: "maj", label: T("Mettre a jour"), update: true } as const;

const FAM: FamilyDecl = {
  id: "famille-fonctions", label: T("Fonctions"), icon: { glyph: "F" }, contract: FAMILY_CONTRACT, topicRoot: "ff",
  kinds: [{ id: "volet", label: T("Volet"), icon: { glyph: "V" }, controls: [{ kind: CONTROL.action, id: "up", label: T("Monter") }] }],
  boxControls: [UPDATE], features: [SCHEDULES, { id: FEATURE_ID.other, label: T("Autre"), since: "1.0.0" }], boxLists: [LIST],
  // « box » : un fait boitier tel quel (JSON) ; « horaires » : la liste publiee
  read({ path, payload }): Fact[] {
    if (path === "box") return [{ fact: FACT.box, ...(JSON.parse(payload) as object) }];
    if (path === "horaires") return [{ fact: FACT.list, list: LIST.id, items: JSON.parse(payload) as [] }];
    return [];
  },
  command: () => null,
  writeList: (_t, _l, items) => ({ path: "horaires/set", payload: JSON.stringify(items) }),
};
const box = (fact: object, b = "b1"): string[] => applyMessage(`ff/${b}/box`, JSON.stringify(fact), true, 1)?.refused ?? ["aucune famille"];

beforeEach(() => { clearDeviceFamilies(); });

test("fonctions : declaration verifiee (identifiant, libelle, version, doublon), liste qui exige une fonction declaree", () => {
  assert.doesNotThrow(() => asFamily(FAM));
  assert.deepEqual(asFamily(FAM).features?.map((x) => x.since), ["0.2.21", "1.0.0"]);
  assert.equal(asFamily(FAM).boxLists?.[0]?.requires, FEATURE_ID.schedules);
  assert.equal(asFamily(FAM).boxControls?.[0]?.update, true);
  assert.doesNotThrow(() => asFamily({ ...FAM, features: [{ ...SCHEDULES, since: "0.2.21-test171" }] }));
  assert.throws(() => asFamily({ ...FAM, features: SCHEDULES }), /en liste/);
  assert.throws(() => asFamily({ ...FAM, features: [{ ...SCHEDULES, id: "a b" }] }), /fonction sans identifiant/);
  assert.throws(() => asFamily({ ...FAM, features: [{ ...SCHEDULES, label: "Horaires" }] }), /libelle/);
  for (const since of [undefined, "", " 0.2.21", "0.2.21<b>", 21, "v".repeat(65)])
    assert.throws(() => asFamily({ ...FAM, features: [{ ...SCHEDULES, since }] }), /since/, String(since));
  assert.throws(() => asFamily({ ...FAM, features: [SCHEDULES, SCHEDULES] }), /deux fonctions/);
  // une liste qui exige une fonction : declaree par la famille, sinon refusee
  assert.throws(() => asFamily({ ...FAM, features: undefined }), /non declaree/);
  assert.throws(() => asFamily({ ...FAM, boxLists: [{ ...LIST, requires: "inconnue" }] }), /non declaree/);
  assert.throws(() => asFamily({ ...FAM, boxLists: [{ ...LIST, requires: 3 }] }), /requires/);
  // l'action qui installe la mise a jour : marquee true, une seule
  assert.throws(() => asFamily({ ...FAM, boxControls: [{ ...UPDATE, update: false }] }), /update vaut true/);
  assert.throws(() => asFamily({ ...FAM, boxControls: [UPDATE, { ...UPDATE, id: "maj2" }] }), /une seule/);
});

test("fonctions : lues des faits boitier, un fait partiel ne touche que celles qu'il nomme, une fonction non declaree est ignoree", () => {
  registerDeviceFamily(FAM);
  const st = (): Map<string, boolean> => boxState("famille-fonctions", "b1")!.features;
  assert.deepEqual(box({ firmware: "0.2.20" }), []);
  assert.equal(st().size, 0, "rien dit : aucune fonction connue");
  assert.deepEqual(box({ features: { [FEATURE_ID.schedules]: false, [FEATURE_ID.other]: true } }), []);
  assert.deepEqual([...st()], [[FEATURE_ID.schedules, false], [FEATURE_ID.other, true]]);
  assert.deepEqual(box({ features: { [FEATURE_ID.schedules]: true } }), []);
  assert.deepEqual([...st()], [[FEATURE_ID.schedules, true], [FEATURE_ID.other, true]]);
  // non declaree, ou pas un booleen : ecartee seule (journal), le reste du fait s'applique
  assert.equal(box({ firmware: "0.2.21", features: { inconnue: true, [FEATURE_ID.other]: "oui" } }).length, 2);
  assert.equal(boxState("famille-fonctions", "b1")!.firmware, "0.2.21");
  assert.equal(st().has("inconnue"), false);
  assert.equal(st().get(FEATURE_ID.other), true);
  assert.equal(box({ features: [true] }).length, 1);
});

test("liste qui exige une fonction : refusee a l'envoi seulement si le boitier a dit ne pas la gerer", () => {
  registerDeviceFamily(FAM);
  const f = familyById("famille-fonctions")!;
  const decl = f.boxLists![0]!;
  applyMessage("ff/b1/horaires", JSON.stringify([{ time: "07:00" }]), true, 1);
  const items = [{ time: "08:00" }];
  // rien dit : comportement d'avant, la liste s'envoie
  assert.equal(missingFeature(f, "b1", decl), null);
  assert.ok(!("error" in buildListWrite(f, "b1", decl.id, items)));
  // le boitier ne la gere pas : la fonction manquante est rendue, et l'envoi refuse en disant la version
  box({ features: { [FEATURE_ID.schedules]: false } });
  assert.deepEqual(missingFeature(f, "b1", decl), SCHEDULES);
  const r = buildListWrite(f, "b1", decl.id, items);
  assert.ok("error" in r);
  assert.match(r.error, /0\.2\.21/);
  // un autre boitier n'est pas concerne
  applyMessage("ff/b2/horaires", JSON.stringify([]), true, 1);
  assert.equal(missingFeature(f, "b2", decl), null);
  // il la gere (mis a jour) : la liste repart
  box({ features: { [FEATURE_ID.schedules]: true } });
  assert.equal(missingFeature(f, "b1", decl), null);
  assert.ok(!("error" in buildListWrite(f, "b1", decl.id, items)));
  // une liste qui n'exige rien n'est jamais bloquee
  assert.equal(missingFeature(f, "b1", { ...decl, requires: undefined }), null);
});
