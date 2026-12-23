import { test } from "node:test";
import assert from "node:assert/strict";
import { officialRule, officialNotice, publishedVersions, fetchPublished, checkedNotice, setPublished, RECHECK_MS } from "./official-versions.js";

const RAW = { fam: { releasesUrl: "https://exemple.org/releases", from: "2027-01-15", installUrl: "https://exemple.org/i", contributeUrl: "https://exemple.org/c", exempt: ["demo"] } };
const rule = officialRule(RAW, "fam");

test("version officielle : seule une version absente des publiees est signalee", () => {
  const pub = new Set(publishedVersions([{ tag_name: "v0.2.23" }, { tag_name: "v0.2.23-io5", prerelease: true }, { tag_name: "v0.3.0", draft: true }]));
  const flagged = (v: string | null, box = "b1"): boolean => officialNotice(rule, box, v, pub) !== null;
  assert.equal(flagged("0.2.23"), false);
  assert.equal(flagged("0.2.23-io5"), false, "une pre-version publiee est officielle");
  assert.equal(flagged("0.2.23-solaire1"), true);
  assert.equal(flagged("0.3.0"), true, "un brouillon n'est pas publie");
  assert.equal(flagged("0.2.23-solaire1", "demo"), false, "boitier admis");
  assert.equal(flagged(null), false, "version pas encore annoncee");
});

test("version officielle : sans regle, ou sans liste lue, personne n'est signale", () => {
  assert.equal(officialRule(undefined, "fam"), null);
  assert.equal(officialRule(RAW, "autre"), null);
  assert.equal(officialNotice(null, "b", "x", new Set(["1"])), null);
  assert.equal(officialNotice(rule, "b", "x", null), null);
  assert.equal(officialNotice(rule, "b", "x", new Set()), null);
});

test("version officielle : une regle mal ecrite est refusee", () => {
  assert.throws(() => officialRule({ fam: { ...RAW.fam, from: "15 janvier" } }, "fam"), /date/);
  assert.throws(() => officialRule({ fam: { ...RAW.fam, installUrl: "javascript:alert(1)" } }, "fam"), /https/);
});

test("version officielle : toutes les pages sont lues, une erreur n'est pas une liste vide", async () => {
  const page = (n: number, from: number): unknown[] => Array.from({ length: n }, (_, i) => ({ tag_name: `v0.${from}.${i}` }));
  const get = (async (u: URL) => new Response(JSON.stringify(u.searchParams.get("page") === "1" ? page(100, 1) : page(3, 2)))) as unknown as typeof fetch;
  assert.equal((await fetchPublished(RAW.fam.releasesUrl, get)).size, 103);
  await assert.rejects(fetchPublished(RAW.fam.releasesUrl, (async () => new Response("", { status: 403 })) as unknown as typeof fetch), /403/);
});

test("version officielle : une version tout juste publiee n'est pas signalee, et la liste n'est pas relue sans fin", async () => {
  let calls = 0;
  const get = (async () => { calls++; return new Response(JSON.stringify([{ tag_name: "v1.0.0" }, { tag_name: "v1.0.1" }])); }) as unknown as typeof fetch;
  setPublished("fam", ["1.0.0"], 0);
  assert.equal(await checkedNotice(rule, "fam", "b", "1.0.1", RECHECK_MS, get), null, "relue avant d'accuser");
  assert.equal(calls, 1);
  assert.equal((await checkedNotice(rule, "fam", "b", "1.0.1-perso", RECHECK_MS + 1, get))?.version, "1.0.1-perso");
  assert.equal(calls, 1, "relue il y a peu : pas de nouvelle demande");
});
