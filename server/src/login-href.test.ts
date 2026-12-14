import { test } from "node:test";
import assert from "node:assert/strict";
import { externalLoginHref } from "./login-href.js";
import { preferredLang } from "./browser-lang.js";

const EXT = "https://www.isno.fr/compte?next=https://app.isno.fr/";
const HOST = "app.isno.fr";
const read = (href: string) => { const u = new URL(href); return { lang: u.searchParams.get("lang"), next: u.searchParams.get("next") }; };

test("langue choisie transmise, et retour sur l'accueil dans cette langue (en public, https)", () => {
  assert.deepEqual(read(externalLoginHref(EXT, { lang: "en", back: null, home: "/en", host: HOST })), { lang: "en", next: "https://app.isno.fr/en" });
  assert.deepEqual(read(externalLoginHref(EXT, { lang: "fr", back: null, home: "/", host: HOST })), { lang: "fr", next: "https://app.isno.fr/" });
});

test("sans langue choisie : rien d'impose, et retour sur la liaison en cours avec sa requete", () => {
  const back = "/google/authorize?client_id=x&redirect_uri=https%3A%2F%2Foauth-redirect.googleusercontent.com%2Fr%2Fp&state=a%26b";
  const r = read(externalLoginHref(EXT, { lang: null, back, home: "/", host: HOST }));
  assert.equal(r.lang, null);
  assert.equal(r.next, `https://app.isno.fr${back}`);
});

test("un retour qui sortirait du portail est remplace par l'accueil", () => {
  for (const back of ["//evil.example/x", "/\\evil.example", "/\t/evil.example", "https://evil.example/"]) {
    assert.equal(read(externalLoginHref(EXT, { lang: "en", back, home: "/en", host: HOST })).next, "https://app.isno.fr/en", back);
  }
});

test("un next vers un autre site reste celui de l'operateur", () => {
  const ext = "https://login.example/?next=https://ailleurs.example/x";
  assert.equal(read(externalLoginHref(ext, { lang: "en", back: "/google/authorize", home: "/en", host: HOST })).next, "https://ailleurs.example/x");
  assert.equal(read(externalLoginHref("https://login.example/", { lang: "en", back: null, home: "/en", host: HOST })).next, null);
});

test("langue du navigateur : la premiere parlee, dans l'ordre des q", () => {
  const L = ["fr", "en"] as const;
  assert.equal(preferredLang("fr-FR,fr;q=0.9,en;q=0.8", L), "fr");
  assert.equal(preferredLang("it-IT,it;q=0.9,en;q=0.5", L), "en");
  assert.equal(preferredLang("en;q=0.3,fr;q=0.9", L), "fr");
  assert.equal(preferredLang("en;q=0,fr", L), "fr");
  assert.equal(preferredLang("de-DE", L), null);
  assert.equal(preferredLang(null, L), null);
});
