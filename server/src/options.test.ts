import { test } from "node:test";
import assert from "node:assert/strict";
import { OPTION_BASE, asOptionDecl, optionBase, parseOffers, offerOptions, optionGranted } from "./options.js";

const L = { fr: "x", en: "x" };
const decl = asOptionDecl({ id: "plugin-p.option-x", label: L, base: OPTION_BASE.off }, "plugin-p");
const offers = parseOffers([
  { id: "offer-a", label: L, options: ["plugin-p.option-x", "plugin-p.option-y"], priceRef: "price_a" },
  { id: "offer-b", label: L, options: ["plugin-p.option-z"], includes: "offer-a" },
  { id: "offer-c", label: L, options: [], includes: "offer-b" },
]);

test("une option doit appartenir au plugin qui la déclare, avec une base connue", () => {
  assert.throws(() => asOptionDecl({ id: "autre.option-x", label: L, base: OPTION_BASE.free }, "plugin-p"));
  assert.throws(() => asOptionDecl({ id: "plugin-p.option-x", label: L, base: "payant" }, "plugin-p"));
});

test("la base vient de la configuration, sinon du plugin ; une entrée illisible ne change rien", () => {
  assert.equal(optionBase(decl, undefined), OPTION_BASE.off);
  assert.equal(optionBase(decl, { "plugin-p.option-x": { base: OPTION_BASE.free } }), OPTION_BASE.free);
  assert.equal(optionBase(decl, { "plugin-p.option-x": { base: "ouvert" } }), OPTION_BASE.off);
});

test("une offre contient ses options et celles des offres incluses, en chaîne", () => {
  assert.deepEqual([...offerOptions(offers, "offer-a")].sort(), ["plugin-p.option-x", "plugin-p.option-y"]);
  assert.deepEqual([...offerOptions(offers, "offer-c")].sort(), ["plugin-p.option-x", "plugin-p.option-y", "plugin-p.option-z"]);
  assert.equal(offerOptions(offers, null).size, 0);
  assert.equal(offerOptions(offers, "offer-inconnue").size, 0);
});

test("droit : option gratuite, ou contenue dans l'offre du compte (inclusions comprises)", () => {
  assert.equal(optionGranted("plugin-p.option-x", OPTION_BASE.free, offers, null), true);
  assert.equal(optionGranted("plugin-p.option-x", OPTION_BASE.off, offers, null), false);
  assert.equal(optionGranted("plugin-p.option-x", OPTION_BASE.off, offers, "offer-b"), true);
  assert.equal(optionGranted("plugin-p.option-z", OPTION_BASE.off, offers, "offer-a"), false);
});

test("configuration refusée : boucle, inclusion inconnue, doublon, offre mal formée", () => {
  assert.throws(() => parseOffers([{ id: "offer-a", label: L, options: [], includes: "offer-b" }, { id: "offer-b", label: L, options: [], includes: "offer-a" }]), /boucle/);
  assert.throws(() => parseOffers([{ id: "offer-a", label: L, options: [], includes: "offer-a" }]), /boucle/);
  assert.throws(() => parseOffers([{ id: "offer-a", label: L, options: [], includes: "offer-z" }]), /inconnue/);
  assert.throws(() => parseOffers([{ id: "offer-a", label: L, options: [] }, { id: "offer-a", label: L, options: [] }]), /deux fois/);
  assert.throws(() => parseOffers([{ id: "offer-a", label: L, options: ["sans-point"] }]));
  assert.equal(parseOffers(undefined).size, 0);
});
