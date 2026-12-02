import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// La configuration est lue au premier appel : elle doit exister AVANT l'import.
const L = { fr: "x", en: "x" };
const dir = mkdtempSync(join(tmpdir(), "options-"));
const cfg = join(dir, "portal.config.json");
writeFileSync(cfg, JSON.stringify({
  configured: true,
  options: { "plugin-p.option-y": { base: "free" } },
  offers: [
    { id: "offer-a", label: L, options: ["plugin-p.option-x"] },
    { id: "offer-b", label: L, options: ["plugin-p.option-z"], includes: "offer-a" },
  ],
}));
process.env.PORTAL_CONFIG = cfg;
const { declareOption, optionGrantedFor, setAccountOfferResolver, configuredOffers } = await import("./option-access.js");
const { saveConfig, loadConfig } = await import("./config.js");

for (const o of ["option-x", "option-y", "option-z"]) declareOption("plugin-p", { id: `plugin-p.${o}`, label: L, base: "off" });
const offerOf: Record<string, string | null> = { "base@exemple.fr": null, "a@exemple.fr": "offer-a", "b@exemple.fr": "offer-b" };
setAccountOfferResolver(async (id) => offerOf[id] ?? null);

test("sans offre : seulement les options gratuites (la base de la configuration s'applique)", async () => {
  assert.equal(await optionGrantedFor("base@exemple.fr", "plugin-p.option-y"), true);
  assert.equal(await optionGrantedFor("base@exemple.fr", "plugin-p.option-x"), false);
});

test("l'offre du compte donne ses options, et celles de l'offre incluse", async () => {
  assert.equal(await optionGrantedFor("a@exemple.fr", "plugin-p.option-x"), true);
  assert.equal(await optionGrantedFor("a@exemple.fr", "plugin-p.option-z"), false);
  assert.equal(await optionGrantedFor("b@exemple.fr", "plugin-p.option-x"), true);
  assert.equal(await optionGrantedFor("b@exemple.fr", "plugin-p.option-z"), true);
});

test("une option jamais déclarée n'est accordée à personne", async () => {
  assert.equal(await optionGrantedFor("b@exemple.fr", "plugin-p.option-inconnue"), false);
});

test("l'enregistrement vérifie la déclaration", () => {
  assert.throws(() => declareOption("plugin-p", { id: "autre.option-w", label: L, base: "free" }));
});

test("une configuration circulaire est refusée : aucune offre, seule la base", async () => {
  const c = loadConfig()!;
  saveConfig({ ...c, offers: [{ id: "offer-a", label: L, options: ["plugin-p.option-x"], includes: "offer-b" }, { id: "offer-b", label: L, options: [], includes: "offer-a" }] });
  assert.equal(configuredOffers().size, 0);
  assert.equal(await optionGrantedFor("a@exemple.fr", "plugin-p.option-x"), false);
  assert.equal(await optionGrantedFor("base@exemple.fr", "plugin-p.option-y"), true);
  saveConfig(c);
});

test("l'API des plugins passe par le registre (déclaration et droit sont APPELÉS)", () => {
  const src = readFileSync(join(process.cwd(), "src", "plugins.ts"), "utf8");
  assert.match(src, /^\s*declareOption: \(decl\) => declareOption\(id, decl\),$/m);
  assert.match(src, /^\s*optionGranted: optionGrantedFor,$/m);
});
