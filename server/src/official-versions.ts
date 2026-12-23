// Versions officielles d'une famille de boitiers : celles que son projet a PUBLIEES. Une instance peut
// annoncer qu'a partir d'une date elle n'acceptera plus qu'elles ; d'ici la, l'ecran previent le titulaire.
// C'est un choix d'instance, dans sa configuration (`officialVersions`) : absent, rien n'est signale.
//
// La version est celle que le boitier ANNONCE. Un firmware malveillant peut mentir : ceci informe les
// utilisateurs, ce n'est pas une protection (celles-ci : ACL du broker, device-families.ts BOX_DEVICES_CAP).
import { loadConfig } from "./config.js";

export type OfficialRule = {
  releasesUrl: string;             // liste des versions publiees (API GitHub « releases »)
  from: string;                    // AAAA-MM-JJ : a partir de quand les autres ne sont plus acceptees
  installUrl: string;              // ou installer une version officielle
  contributeUrl: string;           // ou proposer ses modifications
  exempt: readonly string[];       // boitiers admis quelle que soit leur version (ex. boitier de demonstration)
};
export type OfficialNotice = Pick<OfficialRule, "from" | "installUrl" | "contributeUrl"> & { version: string; refused: boolean };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isHttps = (v: unknown): v is string => typeof v === "string" && URL.canParse(v) && new URL(v).protocol === "https:";

/** Regle d'une famille, relue de la configuration ; null si l'instance n'en pose pas. Mal ecrite : erreur. */
export function officialRule(raw: unknown, family: string): OfficialRule | null {
  if (raw === undefined) return null;
  if (!isObj(raw)) throw new Error("officialVersions : objet attendu");
  const r = raw[family];
  if (r === undefined) return null;
  if (!isObj(r) || !isHttps(r.releasesUrl) || !isHttps(r.installUrl) || !isHttps(r.contributeUrl)) throw new Error(`officialVersions.${family} : adresses https requises`);
  if (typeof r.from !== "string" || !DAY_RE.test(r.from) || Number.isNaN(Date.parse(r.from))) throw new Error(`officialVersions.${family} : date from AAAA-MM-JJ requise`);
  const exempt = r.exempt ?? [];
  if (!Array.isArray(exempt) || !exempt.every((x): x is string => typeof x === "string")) throw new Error(`officialVersions.${family} : exempt, liste de boitiers`);
  return { releasesUrl: r.releasesUrl, from: r.from, installUrl: r.installUrl, contributeUrl: r.contributeUrl, exempt };
}

/** Versions d'une page de l'API : l'etiquette sans son « v », brouillons exclus. */
export function publishedVersions(page: unknown): string[] {
  if (!Array.isArray(page)) throw new Error("liste de versions attendue");
  return page.flatMap((r: unknown) => (isObj(r) && r.draft !== true && typeof r.tag_name === "string" ? [r.tag_name.replace(/^v/, "")] : []));
}

/** L'avis a montrer pour ce boitier, ou null. Liste ou version inconnue : aucun, on n'accuse pas sans savoir. */
export function officialNotice(rule: OfficialRule | null, box: string, version: string | null, published: ReadonlySet<string> | null, now: number = Date.now()): OfficialNotice | null {
  if (!rule || !version || !published?.size || published.has(version) || rule.exempt.includes(box)) return null;
  return { version, refused: now >= Date.parse(rule.from), from: rule.from, installUrl: rule.installUrl, contributeUrl: rule.contributeUrl };
}

const PER_PAGE = 100, PAGES_MAX = 10, REFRESH_MS = 60 * 60 * 1000, TIMEOUT_MS = 5000;
/** Devant une version inconnue, la liste est relue avant d'accuser, au plus une fois par ce delai. */
export const RECHECK_MS = 5 * 60 * 1000;
const triedAt = new Map<string, number>(), readAt = new Map<string, number>();
/** Premiere annonce de chaque version inconnue. Borne : au-dela, on repart de zero (un simple delai de plus). */
const firstSeen = new Map<string, number>();
const FIRST_SEEN_MAX = 500;
const lists = new Map<string, ReadonlySet<string>>();
let timer: NodeJS.Timeout | null = null;

export async function fetchPublished(url: string, get: typeof fetch = fetch): Promise<ReadonlySet<string>> {
  const out = new Set<string>();
  for (let page = 1; page <= PAGES_MAX; page++) {
    const u = new URL(url);
    u.searchParams.set("per_page", String(PER_PAGE));
    u.searchParams.set("page", String(page));
    const r = await get(u, { headers: { accept: "application/vnd.github+json", "user-agent": "OpenCloudApp" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`versions publiees : ${r.status}`);
    const body: unknown = await r.json();
    for (const v of publishedVersions(body)) out.add(v);
    if (!Array.isArray(body) || body.length < PER_PAGE) break;
  }
  return out;
}

async function refresh(): Promise<void> {
  const raw = loadConfig()?.officialVersions;
  if (!isObj(raw)) return;
  for (const family of Object.keys(raw)) {
    try { const rule = officialRule(raw, family); if (rule) await reload(family, rule, Date.now()); }
    catch (e) { console.error(`[versions] ${family} :`, e instanceof Error ? e.message : e); }
  }
}
/** Relit la liste d'une famille. En echec : la derniere connue reste. */
async function reload(family: string, rule: OfficialRule, now: number, get: typeof fetch = fetch): Promise<void> {
  triedAt.set(family, now);
  try { lists.set(family, await fetchPublished(rule.releasesUrl, get)); readAt.set(family, now); }
  catch (e) { console.error(`[versions] ${family} :`, e instanceof Error ? e.message : e); }
}
/** Relit les versions publiees au demarrage puis chaque heure (une version neuve est vite reconnue). */
export function startOfficialVersions(): void {
  if (timer) return;
  void refresh();
  timer = setInterval(() => void refresh(), REFRESH_MS);
  timer.unref();
}

/** L'avis pour un boitier, d'apres cette regle. Une version toute neuve n'est pas encore dans la liste : elle est
 *  relue avant de montrer l'avis. */
export async function checkedNotice(rule: OfficialRule | null, family: string, box: string, version: string | null, now: number = Date.now(), get: typeof fetch = fetch): Promise<OfficialNotice | null> {
  const seen = (): OfficialNotice | null => officialNotice(rule, box, version, lists.get(family) ?? null, now);
  if (rule && seen() && now - (triedAt.get(family) ?? 0) >= RECHECK_MS) await reload(family, rule, now, get);
  return seen();
}
/** La date est passee et la version n'est pas officielle : le portail ne commande plus ce boitier. Une version qui
 *  vient d'apparaitre n'est jugee que sur une liste lue APRES sa premiere annonce (elle vient peut-etre de sortir) :
 *  d'ici la, le boitier reste admis. */
export function refusedSince(family: string, box: string, version: string | null, now: number = Date.now()): boolean {
  let rule: OfficialRule | null;
  try { rule = officialRule(loadConfig()?.officialVersions, family); } catch { return false; }
  if (officialNotice(rule, box, version, lists.get(family) ?? null, now)?.refused !== true) return false;
  void checkedNotice(rule, family, box, version, now);
  const k = `${family}\n${version}`;
  let seen = firstSeen.get(k);
  if (seen === undefined) { if (firstSeen.size >= FIRST_SEEN_MAX) firstSeen.clear(); firstSeen.set(k, seen = now); }
  return (readAt.get(family) ?? 0) >= seen;
}
/** L'avis pour un boitier de cette instance. */
export async function noticeFor(family: string, box: string, version: string | null): Promise<OfficialNotice | null> {
  let rule: OfficialRule | null;
  try { rule = officialRule(loadConfig()?.officialVersions, family); }
  catch { return null; }   // regle mal ecrite : deja dite au journal par refresh()
  return checkedNotice(rule, family, box, version);
}
/** Pour les essais : pose la liste connue d'une famille, lue a cette date. */
export function setPublished(family: string, versions: readonly string[], at: number): void { lists.set(family, new Set(versions)); triedAt.set(family, at); readAt.set(family, at); }
