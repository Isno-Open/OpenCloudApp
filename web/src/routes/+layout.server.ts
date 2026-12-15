// Ce que le gabarit montre sur toute page : nom du portail, navigation (items operateur si le compte
// courant l'est) et theme choisi. Tant que l'instance n'est pas configuree, rien a lire (pas de base).
import type { LayoutServerLoad } from './$types';
import { isConfigured, loadConfig } from '@opencloudapp/core/config.js';
import { theme, themeCss, themeFontsHref, activeTheme } from '@opencloudapp/core/themes.js';
import { hasCapability, CAPABILITY } from '@opencloudapp/core/plugins.js';
import { matomoActive } from '@opencloudapp/core/plugins/matomo.js';
import { currentAccount, plugins } from '#lib/server/auth.ts';
import { portalName, portalNameIsCustom } from '#lib/server/portal.ts';
import { navItems, adminNavItems } from '#lib/i18n.ts';
import { moduleNav } from '#lib/server/modules.ts';
import type { Shell, ShellTheme, ShellApp } from '#lib/shell.ts';
import { installableEnabled, favicon, appleIcon, MANIFEST_PATH, DEFAULT_FAVICON } from '#lib/server/pwa.ts';
import type { Lang, NavItem } from '#lib/i18n.ts';

const NO_THEME: ShellTheme = { css: '', fontsHref: null, logo: null, icon: DEFAULT_FAVICON };

/** Theme choisi dans Parametres (sinon ISNO), pret a appliquer. Avant l'installation : aucun. */
async function shellTheme(lang: Lang): Promise<ShellTheme> {
  if (!isConfigured()) return NO_THEME;
  await plugins();
  const t = activeTheme(loadConfig()?.theme);
  if (!t) return NO_THEME;
  return { css: themeCss(t), fontsHref: themeFontsHref(t), logo: t.logo ? { src: t.logo.src, srcLight: t.logo.srcLight ?? null, alt: t.logo.alt?.[lang] ?? '' } : null, icon: favicon() };
}

/** Application installable (plugin) : manifeste et icone iOS, ou rien. */
async function shellApp(): Promise<ShellApp> {
  if (!isConfigured() || !(await installableEnabled())) return null;
  return { manifest: MANIFEST_PATH, appleIcon: appleIcon() };
}

async function withModules(nav: NavItem[], account: string | null, lang: Lang): Promise<NavItem[]> {
  if (!account) return nav;
  const [home, ...rest] = nav;
  return home ? [home, ...await moduleNav(account, lang), ...rest] : nav;
}

export const load: LayoutServerLoad = async ({ request, locals }) => {
  const lang = locals.lang;
  const account = isConfigured() ? await currentAccount(request) : null;
  const shell: Shell = {
    portalName: portalName(), portalNameIsCustom: portalNameIsCustom(),
    // les pages des modules auxquels le compte a droit, juste apres l'accueil (Mes appareils)
    nav: await withModules(navItems(lang), account?.id ?? null, lang),
    adminNav: account?.admin ? adminNavItems(lang) : [],
    theme: await shellTheme(lang),
    app: await shellApp(),
  };
  // statistiques : le gabarit ne signale les navigations cote client que si le plugin Matomo enverrait
  return { lang, shell, audience: isConfigured() && matomoActive() };
};
