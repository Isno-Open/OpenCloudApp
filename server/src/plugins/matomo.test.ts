import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Config et secrets dans un dossier jetable, poses AVANT de charger le coeur (il lit PORTAL_CONFIG a l'import).
const dir = mkdtempSync(join(tmpdir(), "matomo-"));
process.env.PORTAL_CONFIG = join(dir, "portal.config.json");
const TOKEN = "0123456789abcdef0123456789abcdef";
writeFileSync(process.env.PORTAL_CONFIG, JSON.stringify({
  publicAppUrl: "https://app.exemple.fr",
  pluginSettings: { matomo: { url: "https://stats.exemple.fr/m", siteId: 8 } },
}));

const m = await import("./matomo.js");
const { storedPluginSecret } = await import("../plugin-secrets.js");
const { BUILTIN_PLUGINS, DEFAULT_PLUGINS, loadPlugins } = await import("../plugins.js");
const { MATOMO_SETTING: K } = m;

/** Lit un fichier du depot depuis server/ (dossier ou tournent les essais). */
const source = (rel: string): string => readFileSync(new URL(`../${rel}`, `file://${process.cwd()}/`), "utf8");

const TARGET = { endpoint: "https://stats.exemple.fr/matomo.php", siteId: 8, token: TOKEN, origin: "https://app.exemple.fr" };
const hit = <R extends string | null>(route: R, extra: Partial<{ referer: string | null; ua: string; ip: string }> = {}) => ({
  origin: "http://interne:3000", route, referer: extra.referer ?? null, ua: extra.ua ?? "Mozilla/5.0", lang: "fr-FR,fr;q=0.9", ip: extra.ip ?? "203.0.113.7",
});
const PAGE = { method: "GET", status: 200, contentType: "text/html; charset=utf-8" };
const DAY = new Date("2026-12-15T10:00:00Z");

/** Un faux fetch qui retient ses appels. */
function recorder(status = 204) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetcher: typeof fetch = async (input, init) => { calls.push({ url: String(input), init }); return new Response(null, { status }); };
  return { calls, fetcher };
}

test("matomo : integre, desactive par defaut", () => {
  assert.equal(BUILTIN_PLUGINS[m.MATOMO_ID], m.matomoPlugin);
  assert.ok(!DEFAULT_PLUGINS.includes(m.MATOMO_ID));
});

test("matomo : reglages bornes (https seul, site entier strictement positif)", () => {
  assert.equal(m.normalizeMatomo({ [K.url]: "http://stats.exemple.fr/" }).url, "", "http refuse");
  assert.equal(m.normalizeMatomo({ [K.url]: "ftp://stats.exemple.fr/" }).url, "");
  assert.equal(m.normalizeMatomo({ [K.url]: "pas une adresse" }).url, "");
  assert.equal(m.normalizeMatomo({ [K.url]: "https://u:p@stats.exemple.fr/" }).url, "", "identifiants dans l'adresse refuses");
  assert.equal(m.normalizeMatomo({ [K.url]: " https://stats.exemple.fr " }).url, "https://stats.exemple.fr/");
  assert.equal(m.normalizeMatomo({ [K.url]: "https://stats.exemple.fr/m?x=1#a" }).url, "https://stats.exemple.fr/m/", "sous-dossier garde, query et ancre retirees");
  for (const bad of ["abc", 1.5, 0, -3, "", "8x", null, true]) assert.equal(m.normalizeMatomo({ [K.siteId]: bad }).siteId, 0, `site ${String(bad)}`);
  assert.equal(m.normalizeMatomo({ [K.siteId]: 8 }).siteId, 8);
  assert.equal(m.normalizeMatomo({ [K.siteId]: " 12 " }).siteId, 12);
  assert.deepEqual(m.normalizeMatomo(undefined), { url: "", siteId: 0 });
});

test("matomo : jeton saisi range a part, jamais dans la config ni reaffiche", () => {
  const s = m.matomoPlugin.settings!;
  assert.equal(m.readMatomoToken({ [K.token]: "a b" }), "", "jeton hors forme ignore");
  const stored = s.fromForm({ [K.url]: "https://stats.exemple.fr/m", [K.siteId]: 8, [K.token]: TOKEN });
  assert.deepEqual(stored, { url: "https://stats.exemple.fr/m/", siteId: 8 }, "la valeur rangee ne contient pas le jeton");
  assert.ok(!JSON.stringify(stored).includes(TOKEN));
  assert.equal(storedPluginSecret(m.MATOMO_ID, dir), TOKEN, "jeton dans le fichier des secrets");
  assert.equal(s.toForm(stored)[K.token], "", "jamais reaffiche");
  s.fromForm({ [K.url]: "https://stats.exemple.fr/m", [K.siteId]: 8, [K.token]: "" });
  assert.equal(storedPluginSecret(m.MATOMO_ID, dir), TOKEN, "champ vide : l'ancien jeton reste");
  for (const f of s.fields) assert.ok(Object.values(K).some((k) => k === f.key), `champ hors vocabulaire : ${f.key}`);
});

test("matomo : corps du POST (motif de route, jeton dans le corps, empreinte stable du jour)", () => {
  const b = m.matomoBody(TARGET, hit("/google/authorize", { referer: "https://accounts.google.com/o/oauth2?client_id=1&state=XYZ" }), null, DAY, "r1");
  assert.equal(b.get("url"), "https://app.exemple.fr/google/authorize", "origine publique + motif de route");
  assert.equal(b.get("urlref"), "https://accounts.google.com/o/oauth2", "referent reduit de meme");
  assert.ok(!b.toString().includes("SECRET") && !b.toString().includes("XYZ"));
  assert.equal(b.get("token_auth"), TOKEN);
  assert.ok(!TARGET.endpoint.includes(TOKEN));
  assert.deepEqual([b.get("idsite"), b.get("rec"), b.get("apiv"), b.get("send_image"), b.get("cip"), b.get("lang"), b.get("ua")],
    ["8", "1", "1", "0", "203.0.113.7", "fr-FR,fr;q=0.9", "Mozilla/5.0"]);
  assert.equal(b.get("e_c"), null, "page vue : pas d'evenement");
  const id = b.get("_id");
  assert.match(id ?? "", /^[0-9a-f]{16}$/);
  const again = m.matomoBody(TARGET, hit("/autre"), null, new Date("2026-12-15T23:59:00Z"), "r2");
  assert.equal(again.get("_id"), id, "meme adresse, meme navigateur, meme jour : meme visiteur");
  assert.notEqual(m.matomoBody(TARGET, hit("/"), null, new Date("2026-12-16T00:00:00Z"), "r").get("_id"), id, "autre jour");
  assert.notEqual(m.matomoBody(TARGET, hit("/", { ip: "203.0.113.8" }), null, DAY, "r").get("_id"), id, "autre adresse");
  assert.notEqual(m.matomoBody(TARGET, hit("/", { ua: "curl/8" }), null, DAY, "r").get("_id"), id, "autre navigateur");
  assert.equal(m.matomoBody({ ...TARGET, origin: null }, hit("/x"), null, DAY, "r").get("url"), "http://interne:3000/x", "sans adresse publique : celle de la requete");
  const box = m.matomoBody(TARGET, hit("/boitier/[id]", { referer: "https://app.exemple.fr/utilisateurs/a%40b.fr" }), null, DAY, "r");
  assert.equal(box.get("url"), "https://app.exemple.fr/boitier/[id]", "segment variable : le motif, jamais l'identifiant");
  assert.equal(box.get("urlref"), null, "referent du portail : ne part pas (il porterait un compte ou un boitier)");
  assert.equal(m.matomoBody(TARGET, hit("/", { referer: "http://interne:3000/boitier/ABC" }), null, DAY, "r").get("urlref"), null, "ni par l'origine de la requete");
  const ev = m.matomoBody(TARGET, hit("/google/authorize/decide"), { category: m.MATOMO_EVENT_CATEGORY.googleLink, action: m.MATOMO_EVENT_ACTION.linkDenied }, DAY, "r");
  assert.deepEqual([ev.get("e_c"), ev.get("e_a")], [m.MATOMO_EVENT_CATEGORY.googleLink, m.MATOMO_EVENT_ACTION.linkDenied]);
});

test("matomo : adresse du client, premiere de X-Forwarded-For", () => {
  assert.equal(m.clientIp("198.51.100.1, 10.0.0.1", "10.0.0.2"), "198.51.100.1");
  assert.equal(m.clientIp(" 2001:db8::1 ", "10.0.0.2"), "2001:db8::1");
  assert.equal(m.clientIp("n'importe quoi", "10.0.0.2"), "10.0.0.2");
  assert.equal(m.clientIp(null, "10.0.0.2"), "10.0.0.2");
});

test("matomo : seules les pages HTML vues sont suivies", () => {
  assert.ok(m.isTrackedPage("/", PAGE));
  assert.ok(m.isTrackedPage("/google/authorize", PAGE), "la page de liaison est suivie");
  for (const p of ["/_app/immutable/x", "/api/state", "/api", "/setup", "/setup/x", "/google/token", "/google/fulfillment"])
    assert.ok(!m.isTrackedPage(p, PAGE), p);
  assert.ok(m.isTrackedPage("/utilisateurs/alice%40exemple.fr", PAGE), "un point dans un parametre (e-mail) ne fait pas ecarter la page");
  for (const r of ["/favicon.png", "/service-worker.js", "/manifest.webmanifest", "/pwa/[icon].png"]) assert.ok(!m.isTrackedRoute(r), `fichier : ${r}`);
  assert.ok(m.isTrackedRoute("/utilisateurs/[id]"));
  assert.ok(m.isTrackedPage("/setupx", PAGE), "un prefixe ne vaut que pour un segment entier");
  assert.ok(!m.isTrackedPage("/", { ...PAGE, method: "POST" }));
  assert.ok(!m.isTrackedPage("/", { ...PAGE, status: 404 }));
  assert.ok(m.isTrackedPage("/", { ...PAGE, status: 302 }));
  assert.ok(!m.isTrackedPage("/", { ...PAGE, contentType: "application/json" }));
  assert.ok(!m.isTrackedPage("/", { ...PAGE, contentType: null }));
});

test("matomo : envoi (POST, jeton hors de l'adresse), rien hors des pages suivies ou sans cible", async () => {
  const r = recorder();
  const deps = { target: () => TARGET, fetch: r.fetcher, now: () => DAY };
  assert.equal(await m.trackPageView(hit("/boitier/[id]"), "/boitier/ABC123", PAGE, deps), true);
  assert.equal(r.calls.length, 1);
  const call = r.calls[0]!;
  assert.equal(call.url, TARGET.endpoint);
  assert.equal(call.init?.method, "POST");
  assert.ok(call.init?.body instanceof URLSearchParams && call.init.body.get("token_auth") === TOKEN);
  assert.ok(!call.init.body.toString().includes("ABC123"), "le chemin reel ne part pas");
  assert.equal(await m.trackPageView(hit("/utilisateurs/[id]"), "/utilisateurs/alice%40exemple.fr", PAGE, deps), true, "fiche d'un compte ouverte directement : comptee");
  assert.equal(await m.trackPageView(hit("/api/x"), "/api/x", PAGE, deps), false);
  assert.equal(await m.trackPageView(hit(null), "/", PAGE, deps), false, "sans motif de route : rien");
  assert.equal(await m.trackPageView(hit("/"), "/", { ...PAGE, contentType: "application/json" }, deps), false, "reponse qui n'est pas une page : rien");
  assert.equal(await m.trackPageView(hit("/"), "/", PAGE, { ...deps, target: () => null }), false, "plugin inactif : rien");
  assert.equal(await m.trackEvent(hit("/"), { category: m.MATOMO_EVENT_CATEGORY.googleLink, action: m.MATOMO_EVENT_ACTION.linkAllowed }, { ...deps, target: () => null }), false);
  assert.equal(r.calls.length, 2, "aucun autre envoi");
  const failing: typeof fetch = async () => { throw new Error("injoignable"); };
  assert.equal(await m.trackPageView(hit("/"), "/", PAGE, { ...deps, fetch: failing }), false, "une panne ne leve pas");
  assert.equal(await m.trackPageView(hit("/"), "/", PAGE, { ...deps, fetch: recorder(400).fetcher }), false, "refus de Matomo : echec, sans lever");
});

test("matomo : navigation cote client, seul un motif de route accepte", async () => {
  const r = recorder();
  const deps = { target: () => TARGET, fetch: r.fetcher, now: () => DAY };
  assert.equal(await m.trackNavigation(hit("/utilisateurs/[id]"), deps), true);
  assert.equal(new URLSearchParams(String(r.calls[0]?.init?.body)).get("url"), "https://app.exemple.fr/utilisateurs/[id]");
  for (const bad of ["/utilisateurs/a@b.fr", "/boitier/x?y=1", "boitier", "/api/state", "/setup", "/google/token", "/x/../y", "/" + "a".repeat(300), ""])
    assert.equal(await m.trackNavigation(hit(bad), deps), false, bad);
  assert.equal(r.calls.length, 1);
  assert.equal(await m.trackNavigation(hit("/"), { ...deps, target: () => null }), false, "plugin inactif : rien");
});

test("matomo : aucune cible tant que le plugin n'est pas active, puis celle des reglages", async () => {
  assert.equal(m.matomoTarget(), null, "desactive : rien, meme reglages complets et jeton range");
  await loadPlugins([m.MATOMO_ID]);   // le chemin reel : le moteur charge le plugin active
  assert.deepEqual(m.matomoTarget(), { endpoint: "https://stats.exemple.fr/m/matomo.php", siteId: 8, token: TOKEN, origin: "https://app.exemple.fr" });
});

// Les points d'appel, dans le portail (web/) : un appel retire doit faire tomber un essai.
test("matomo : le portail signale chaque page vue apres resolve", () => {
  const hooks = source("web/src/hooks.server.ts");
  const at = hooks.indexOf("const response = await resolve(event");
  assert.ok(at > 0, "la reponse est gardee pour etre examinee");
  assert.match(hooks.slice(at), /^\s*trackPage\(event, response\);/m, "trackPage(event, response) apres resolve");
  const audience = source("web/src/lib/server/audience.ts");
  assert.match(audience, /route: string \| null = event\.route\.id\)/, "le motif de la route, jamais le chemin reel");
  assert.match(audience, /void trackNavigation\(hitOf\(event, route\)\);/);
  assert.match(audience, /void trackPageView\(hitOf\(event\), event\.url\.pathname, \{ method: event\.request\.method, status: response\.status, contentType: response\.headers\.get\('content-type'\) \}\);/);
  assert.match(audience, /void trackEvent\(hitOf\(event\), \{ category: MATOMO_EVENT_CATEGORY\.googleLink, action: LINK_DECISION_EVENT\[decision\] \}\);/);
});

test("matomo : chaque decision de liaison Google est signalee", () => {
  const keys = [...source("web/src/lib/google-link.ts").matchAll(/^\s{2}(\w+): '[^']+',$/gm)].map((x) => x[1]);
  assert.ok(keys.length >= 3, "decisions lues dans LINK_DECISION");
  const decide = source("web/src/routes/google/authorize/decide/+server.ts");
  for (const k of keys) assert.ok(decide.includes(`return trackedDecision(event, LINK_DECISION.${k}, `), `decision ${k} non signalee`);
});

test("matomo : les navigations cote client sont signalees, si le plugin enverrait", () => {
  const layout = source("web/src/routes/+layout.svelte");
  assert.match(layout, /afterNavigate\(\(\{ type, to \}\) => \{/);
  assert.match(layout, /if \(!data\.audience \|\| type === SERVER_COUNTED_NAVIGATION \|\| !route\) return;/);
  assert.match(layout, /navigator\.sendBeacon\(AUDIENCE_PATH, JSON\.stringify\(\{ \[AUDIENCE_ROUTE_FIELD\]: route \}\)\);/);
  assert.match(source("web/src/routes/+layout.server.ts"), /audience: isConfigured\(\) && matomoActive\(\)/);
  const endpoint = source("web/src/routes/api/audience/+server.ts");
  assert.match(endpoint, /if \(route !== null\) trackClientNavigation\(event, route\);/);
  assert.match(source("web/src/lib/audience.ts"), /export const AUDIENCE_PATH = '\/api\/audience';/, "l'endpoint du signal est sous /api (jamais compte comme page)");
});
