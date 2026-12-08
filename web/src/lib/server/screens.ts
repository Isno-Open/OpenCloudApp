// Donnees de chaque ecran, lues cote serveur (rendu SSR). Une fonction par ecran, partagee par ses
// adresses francaise et anglaise : la page ne fait que la nommer avec sa langue. Les gardes (connexion,
// operateur) et les renvois vivent ici, une fois.
import { redirect, type Cookies } from '@sveltejs/kit';
import { isConfigured, loadConfig, setupWindowRemaining, SETUP_WINDOW_S, DB_KIND } from '@opencloudapp/core/config.js';
import { installedPlugins, BUILTIN_PLUGINS, enabledPlugins, pluginSettingsForm, accountSourceLabel, builtinInfo } from '@opencloudapp/core/plugins.js';
import { listAccounts, countDevices, getDeviceAuthByUserCode, getAccount } from '@opencloudapp/core/store.js';
import { DEVICE_AUTH_STATE } from '@opencloudapp/core/types.js';
import { normalizeUserCode, displayUserCode } from '@opencloudapp/core/device-code.js';
import { localAccountsSettings, totpAllowed, totpRequiredFor } from '@opencloudapp/core/plugins/local-accounts-settings.js';
import { newChallenge, captchaSvg } from '@opencloudapp/core/captcha.js';
import { signingKey } from '@opencloudapp/core/session.js';
import { mailEnabled, smtpConfig, SMTP_SECURITY } from '@opencloudapp/core/mail.js';
import { resolveAccountId, requireAdmin, accountCreationEnabled, loginRedirect, localLoginEnabled, plugins } from '#lib/server/auth.ts';
import { theme, activeTheme, BASE_THEME } from '@opencloudapp/core/themes.js';
import type { Icon } from '@opencloudapp/core/plugin-contract.js';
import { PLUGIN_CATEGORY } from '@opencloudapp/core/plugin-contract.js';
import { syncExternalDirectory, accountHardware, HARDWARE_STATUS, type HardwareStatus } from '@opencloudapp/core/plugins/external-auth.js';
import type { AdminHardware } from '#lib/users-view.ts';
import { getAccountInfo, listBoitiers, listAppareils, getBoitier, adminBoxes, adminBoxDetails } from '#lib/server/cloud-data.ts';
import type { FleetSummary } from '#lib/users-view.ts';
import { listCatalogPlugins } from '#lib/server/supervisor.ts';
import { devicePanels, boxPanels, boxPages, accountModules, modulePageData } from '#lib/server/modules.ts';
import { accountFromLink } from '#lib/server/password.ts';
import { boot } from '#lib/server/boot.ts';
import { googleHomeReady } from '#lib/server/google-oauth.ts';
import { withGooglePinState } from '#lib/server/google-smarthome.ts';
import { HOST_CHECK, requestScheme, type HostCheck } from '#lib/server/hosts.ts';
import { LANG, ROUTES, t, type Lang } from '#lib/i18n.ts';
import { LINK_VIEW, LINK_COOKIE, type LinkView } from '#lib/link.ts';
import { parseLoginError, LOGIN_INFO } from '#lib/login.ts';
import { PASSWORD_MODE, type PasswordMode } from '#lib/password-view.ts';
import { PLUGIN_STATE, type PluginCardData, type SourceRow } from '#lib/plugins-view.ts';
import type { UserRow } from '#lib/users-view.ts';

/** Logo de la carte du theme de base : les ondes ISNO (comme la marque, au trait). */
const BASE_THEME_ICON: Icon = { path: 'M6 14h.01M11 8a8 8 0 0 1 0 12M15.5 5a12.5 12.5 0 0 1 0 18M20 2.5a16.5 16.5 0 0 1 0 23' };

const LINK_COOKIE_MAX_AGE_S = 600;   // le code scanne attend 10 minutes pendant un detour par la connexion

async function requireAccount(request: Request, lang: Lang): Promise<string> {
  const acc = await resolveAccountId(request);
  if (!acc) redirect(302, ROUTES.connexion[lang]);
  return acc;
}
async function requireOperator(request: Request, lang: Lang): Promise<string> {
  const acc = await requireAdmin(request);
  if (!acc) redirect(302, ROUTES.appareils[lang]);
  return acc;
}

/** Accueil « Mes appareils » : les boitiers du compte et leurs appareils. */
export async function devicesScreen(lang: Lang, request: Request, cookies: Cookies) {
  const acc = await requireAccount(request, lang);
  // un code scanne avant la connexion attend : on reprend la liaison
  const pending = cookies.get(LINK_COOKIE);
  if (pending) redirect(302, `${ROUTES.lier[lang]}?code=${encodeURIComponent(pending)}`);
  const [account, boitiers, all] = await Promise.all([getAccountInfo(acc), listBoitiers(acc), listAppareils(acc)]);
  return { account, boitiers, appareils: await withGooglePinState(acc, all), now: Date.now() };
}

export async function addScreen(lang: Lang, request: Request) {
  await requireAccount(request, lang);
  return {};
}

export async function accountScreen(lang: Lang, request: Request) {
  const acc = await requireAccount(request, lang);
  const account = await getAccountInfo(acc);
  const sec = localAccountsSettings();
  // Google Home actif : la page regle le code du compte ; le code propre d'un portail se regle sur sa carte
  return { account, totpOn: totpAllowed(sec), totpRequired: totpRequiredFor(sec, account.admin), googleHome: await googleHomeReady(),
    modules: await accountModules(acc, lang) };
}

/** Connexion : renvoi vers le site externe s'il y en a un (sauf ?local=1, l'entree de l'operateur). */
export async function loginScreen(lang: Lang, request: Request, url: URL) {
  if (await resolveAccountId(request)) redirect(302, ROUTES.appareils[lang]);
  const local = await localLoginEnabled();
  const ext = local && url.searchParams.get('local') === '1' ? null : await loginRedirect();
  // SvelteKit refuse par defaut une redirection vers un autre site : on autorise exactement l'origine
  // de l'adresse de connexion reglee par l'operateur, rien d'autre
  if (ext) redirect(302, ext, { external: [new URL(ext).origin] });
  // captcha : un nouveau defi a chaque affichage, si le reglage est active
  const captcha = local && localAccountsSettings().captcha ? (() => { const c = newChallenge(signingKey()); return { svg: captchaSvg(c.code), token: c.token }; })() : null;
  return {
    error: parseLoginError(url.searchParams.get('e')), step: url.searchParams.get('step'), captcha,
    forgot: local && mailEnabled(),   // mot de passe oublie : seulement si un e-mail peut partir
    info: url.searchParams.get('ok') === LOGIN_INFO.passwordSet,
    none: !local,                     // aucun plugin ne fournit de connexion
  };
}

export async function usersScreen(lang: Lang, request: Request) {
  const self = await requireAdmin(request);
  if (!self) redirect(302, ROUTES.appareils[lang]);
  const canCreate = await accountCreationEnabled();
  await plugins();   // les familles de boitiers (etat et libelles des boitiers de chaque compte)
  await syncExternalDirectory();   // comptes du site externe crees d'avance (au plus une lecture par minute)
  const accounts = await listAccounts();
  const operators = accounts.filter((a) => a.admin).length;
  const now = Date.now();
  const rows: UserRow[] = await Promise.all(accounts.map(async (a) => ({
    id: a.id, name: a.name ?? a.id, admin: a.admin, totpEnabled: !!a.totpEnabled,
    locked: !!a.lockedUntil && a.lockedUntil > now, invited: !a.passHash && a.source === null,
    cap: a.deviceCap, devices: await countDevices(a.id),
    isSelf: a.id === self, canChange: a.id !== self && !(a.admin && operators <= 1),
    source: a.source ? accountSourceLabel(a.source, lang) : null, missing: a.missingSince !== null,
    createdAt: a.createdAt, lastActiveAt: a.lastActiveAt, boxes: await adminBoxes(a.id),
  })));
  const boxes = rows.flatMap((r) => r.boxes);
  const summary: FleetSummary = {
    accounts: rows.length, boxes: boxes.length, online: boxes.filter((b) => b.online).length,
    cloudDisabled: boxes.filter((b) => b.cloudDisabled).length, updates: boxes.filter((b) => b.updateAvailable).length,
    trial: boxes.filter((b) => b.trial).length,
  };
  // par ordre alphabetique du nom (l'e-mail a defaut), comme la liste des clients de la boutique
  rows.sort((x, y) => x.name.localeCompare(y.name, lang, { sensitivity: 'base' }));
  // messagerie configuree : le mot de passe devient facultatif (invitation)
  return { rows, summary, now, minPass: localAccountsSettings().passwordMinLength, canInvite: mailEnabled(), canCreate };
}

/** Fiche d'un compte pour l'operateur : le compte et le detail de ses boitiers, en lecture seule.
 *  Chaque consultation est journalisee (qui, quel compte, quand) : trace d'un acces operateur aux
 *  donnees d'un utilisateur (RGPD). */
export async function userDetailScreen(lang: Lang, request: Request, id: string) {
  const self = await requireAdmin(request);
  if (!self) redirect(302, ROUTES.appareils[lang]);
  const a = await getAccount(id);
  if (!a) redirect(302, ROUTES.utilisateurs[lang]);
  await plugins();
  await syncExternalDirectory();   // achats a jour (au plus une lecture par minute)
  const known = (x: string): x is HardwareStatus => Object.values(HARDWARE_STATUS).some((v) => v === x);
  const tr = t(lang);
  const hardware: AdminHardware[] = accountHardware(a.id).map((h) => ({ label: h.label, sku: h.sku, quantity: h.quantity, invoice: h.invoice,
    date: Date.parse(h.date), status: known(h.status) ? tr.hardwareStatus[h.status] : h.status }));
  console.log(`[operateur] ${self} consulte la fiche du compte ${a.id} (${new Date().toISOString()})`);
  const now = Date.now();
  return {
    account: { id: a.id, name: a.name ?? a.id, admin: a.admin, totpEnabled: !!a.totpEnabled, locked: !!a.lockedUntil && a.lockedUntil > now,
      invited: !a.passHash && a.source === null, cap: a.deviceCap, source: a.source ? accountSourceLabel(a.source, lang) : null,
      missing: a.missingSince !== null, createdAt: a.createdAt, lastActiveAt: a.lastActiveAt, isSelf: a.id === self },
    boxes: await adminBoxDetails(a.id), hardware, now,
  };
}

export async function settingsScreen(lang: Lang, request: Request) {
  await requireOperator(request, lang);
  const s = t(lang);
  const cfg = loadConfig();
  const smtp = smtpConfig();
  const secLabel = { [SMTP_SECURITY.starttls]: 'STARTTLS', [SMTP_SECURITY.tls]: 'TLS', [SMTP_SECURITY.none]: s.smtpSecNone };
  return {
    appName: cfg?.appName ?? '',
    // valeurs initiales de la messagerie ; le mot de passe n'est jamais renvoye au navigateur
    smtp: {
      host: smtp?.host ?? '', port: smtp?.port ?? 587, security: smtp?.security ?? SMTP_SECURITY.starttls, user: smtp?.user ?? '',
      passKept: !!smtp?.pass, fromEmail: smtp?.fromEmail ?? '', fromName: smtp?.fromName ?? '',
    },
    smtpOn: !!smtp,
    securityOptions: Object.values(SMTP_SECURITY).map((v) => ({ value: v, label: secLabel[v] })),
    appHost: (cfg?.publicAppUrl ?? '').replace(/^[a-z]+:\/\//, ''),
    brokerUrl: cfg?.brokerPublicUrl ?? '',
    dbLabel: cfg?.db.kind === DB_KIND.mongoExternal ? s.dbMongoExternal : cfg?.db.kind === DB_KIND.mongoBundled ? s.dbMongoBundled : s.dbSqlite,
  };
}

export async function pluginsScreen(lang: Lang, request: Request) {
  await requireOperator(request, lang);
  await plugins();   // themes et categories viennent des plugins charges
  const s = t(lang);
  const enabled = enabledPlugins();
  const sourceUrls = loadConfig()?.pluginSources ?? [];
  const catalog = await listCatalogPlugins(sourceUrls);
  // une carte par plugin : les integres, puis ceux des catalogues ; l'etat vient de la config (actif ou
  // non) et de ce qui est charge. Un integre se regle meme inactif (ses reglages sont declares).
  const loaded = new Map(installedPlugins().map((p) => [p.id, p]));
  const state = (id: string): PluginCardData['state'] => (enabled.includes(id) ? PLUGIN_STATE.active : PLUGIN_STATE.available);
  const currentTheme = activeTheme(loadConfig()?.theme);
  const card = (p: Omit<PluginCardData, 'state' | 'configurable' | 'category'>): PluginCardData => {
    const info = loaded.get(p.id);
    const st = state(p.id);
    const applies = info?.appliesTheme ?? BUILTIN_PLUGINS[p.id]?.appliesTheme;
    const th = applies && st !== PLUGIN_STATE.available ? theme(applies) : null;
    const icon = info?.icon ?? builtinInfo(p.id)?.icon;
    return {
      ...p, state: st, configurable: !!info?.configurable || !!BUILTIN_PLUGINS[p.id]?.settings,
      ...(icon ? { icon } : {}),
      category: info?.category ?? BUILTIN_PLUGINS[p.id]?.category ?? PLUGIN_CATEGORY.other,
      ...(th ? { theme: { id: th.id, label: th.label[lang], inUse: th.id === currentTheme?.id } } : {}),
    };
  };
  const cards: PluginCardData[] = [
    ...Object.values(BUILTIN_PLUGINS).map((p) => card({ id: p.id, title: p.title[lang], description: p.description, origin: s.pluginBuiltin, builtin: true })),
    ...(catalog.ok ? catalog.plugins.map((p) => card({
      id: p.id, title: p.title, description: p.description, origin: p.official ? s.pluginCatalog : p.local ? s.pluginLocal : new URL(p.source).host,
      builtin: false, version: p.version, installedVersion: p.installedVersion, updateAvailable: p.updateAvailable,
    })) : []),
  ];
  // le theme de base, au coeur : une carte sans activation (rien a desactiver), pour y revenir
  if (BASE_THEME) cards.unshift({
    id: BASE_THEME.id, title: s.baseThemeTitle, description: s.baseThemeDescription, origin: s.pluginCore, builtin: true,
    icon: BASE_THEME_ICON,
    state: PLUGIN_STATE.core, configurable: false, category: PLUGIN_CATEGORY.appearance,
    theme: { id: BASE_THEME.id, label: BASE_THEME.label[lang], inUse: BASE_THEME.id === currentTheme?.id },
  });
  // charges sans figurer dans un catalogue (developpement : HARNESS_MODULE)
  for (const p of loaded.values()) if (!cards.some((c) => c.id === p.id)) cards.push(card({ id: p.id, title: p.title[lang], description: p.description, origin: s.pluginExternal, builtin: false }));
  const errors = catalog.ok ? catalog.errors : [];
  const sources: SourceRow[] = sourceUrls.map((url) => {
    const err = errors.find((e) => e.source === url);
    return err ? { url, error: err.error } : { url };
  });
  return { cards, sources, catalogError: catalog.ok ? null : catalog.error };
}

export async function pluginSettingsScreen(lang: Lang, request: Request, id: string) {
  await requireOperator(request, lang);
  // charge, ou integre inactif (ses reglages se preparent avant de l'activer)
  const plugin = installedPlugins().find((p) => p.id === id) ?? builtinInfo(id);
  const form = plugin ? pluginSettingsForm(id) : null;
  if (!plugin || !form) redirect(302, ROUTES.plugins[lang]);
  return { plugin, fields: form.fields, values: form.values, previewable: form.previewable };
}

/** /lier : saisir un code, confirmer l'appareil trouve, ou code invalide/expire. */
export async function linkScreen(lang: Lang, request: Request, url: URL, cookies: Cookies) {
  const raw = url.searchParams.get('code') ?? cookies.get(LINK_COOKIE) ?? '';
  const acc = await resolveAccountId(request);
  if (!acc) {
    // detour par la connexion : on garde le code scanne pour y revenir ensuite
    const n = normalizeUserCode(raw);
    if (n) cookies.set(LINK_COOKIE, n, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: LINK_COOKIE_MAX_AGE_S, secure: requestScheme(request) === 'https' });
    redirect(302, ROUTES.connexion[lang]);
  }
  cookies.delete(LINK_COOKIE, { path: '/' });
  let view: LinkView = LINK_VIEW.enter, code = '', deviceId = '';
  if (raw) {
    const n = normalizeUserCode(raw);
    const rec = n ? await getDeviceAuthByUserCode(n) : null;
    if (n && rec && rec.state === DEVICE_AUTH_STATE.pending && rec.expiresAt > Date.now()) {
      view = LINK_VIEW.confirm; code = displayUserCode(n); deviceId = rec.deviceId;
    } else { view = LINK_VIEW.invalid; code = raw.slice(0, 12); }
  }
  return { view, code, deviceId };
}

/** Donnees communes des deux ecrans du mot de passe (choix depuis un lien, ou oubli). */
type PasswordScreen = { mode: PasswordMode; token: string; valid: boolean; minLength: number };

export async function passwordScreen(url: URL): Promise<PasswordScreen> {
  const token = url.searchParams.get('t') ?? '';
  return { mode: PASSWORD_MODE.set, token, valid: !!token && !!(await accountFromLink(token)), minLength: localAccountsSettings().passwordMinLength };
}

export async function forgotScreen(lang: Lang): Promise<PasswordScreen> {
  await boot();
  if (!mailEnabled()) redirect(302, `${ROUTES.connexion[lang]}?local=1`);
  return { mode: PASSWORD_MODE.forgot, token: '', valid: true, minLength: localAccountsSettings().passwordMinLength };
}

export async function boxScreen(lang: Lang, request: Request, id: string, query: URLSearchParams = new URLSearchParams()) {
  const acc = await requireAccount(request, lang);
  const b = await getBoitier(id, acc);
  if (!b) redirect(302, ROUTES.appareils[lang]);
  // ses appareils : ceux que sa famille range sur la page du boitier y ont leurs onglets
  const appareils = await withGooglePinState(acc, (await listAppareils(acc)).filter((a) => a.boitierId === id));
  // les panneaux des modules : sous chaque appareil concerne, et sur le boitier (onglet Gerer)
  const [modules, boxModules, modulePages] = await Promise.all([devicePanels(acc, lang, id), boxPanels(acc, lang, id), boxPages(acc, lang, id, query)]);
  return { boitier: b, appareils, modules, boxModules, modulePages, now: Date.now() };
}

/** Page d'un module (plugin) : ses blocs, si le compte y a droit. Page inconnue : retour a l'accueil. */
export async function moduleScreen(lang: Lang, request: Request, plugin: string, page: string, url: URL) {
  const acc = await requireAccount(request, lang);
  const data = await modulePageData(acc, lang, plugin, page, url.searchParams);
  if (!data) redirect(302, ROUTES.appareils[lang]);
  return { page: data };
}

/** Installation : tant que l'instance n'est pas configuree. */
export function setupScreen() {
  if (isConfigured()) redirect(302, ROUTES.appareils[LANG.fr]);
  const s = t(LANG.fr);
  const checkLabels = {
    [HOST_CHECK.appFormat]: 'Portail : format', [HOST_CHECK.appDns]: 'Portail : DNS', [HOST_CHECK.appReach]: 'Portail : joignable',
    [HOST_CHECK.brokerFormat]: 'Broker : format', [HOST_CHECK.brokerCert]: 'Broker : certificat', [HOST_CHECK.brokerDns]: 'Broker : DNS', [HOST_CHECK.brokerPort]: 'Broker : joignable',
  } satisfies Record<HostCheck, string>;
  return {
    remaining: setupWindowRemaining(), windowMin: Math.round(SETUP_WINDOW_S / 60), kinds: DB_KIND, checkLabels,
    userAdminLabel: s.setupUserAdmin, userAdminHint: s.setupUserAdminHint, loginUrl: `${ROUTES.connexion[LANG.fr]}?local=1`,
  };
}

/** Page du menu d'un onglet de module : ses panneaux, pour chaque boitier du compte ou ils s'appliquent (le
 *  panneau du boitier, puis ceux des appareils). Onglet inconnu ou sans panneau : retour aux appareils. */
export async function moduleTabScreen(lang: Lang, request: Request, tab: string) {
  const acc = await requireAccount(request, lang);
  const all = await withGooglePinState(acc, await listAppareils(acc));
  const boxes = [];
  let label: string | null = null;
  for (const b of await listBoitiers(acc)) {
    const [modules, boxModules] = await Promise.all([devicePanels(acc, lang, b.id), boxPanels(acc, lang, b.id)]);
    const inTab = (p: { tab: { id: string; label: string } | null }): boolean => p.tab?.id === tab;
    const mine = boxModules.filter(inTab);
    const devices = Object.fromEntries(Object.entries(modules).map(([slug, m]) => [slug, { panels: m.panels.filter(inTab), badges: m.badges }]));
    if (mine.length === 0 && Object.values(devices).every((m) => m.panels.length === 0)) continue;
    label ??= mine[0]?.tab?.label ?? Object.values(devices).flatMap((m) => m.panels)[0]?.tab?.label ?? null;
    boxes.push({ boitier: { id: b.id, name: b.name }, appareils: all.filter((a) => a.boitierId === b.id), modules: devices, boxModules: mine });
  }
  if (!label) redirect(302, ROUTES.appareils[lang]);
  return { tab, label, boxes, now: Date.now() };
}
