// Ecrans des modules cote serveur (module-contract.ts du coeur) : ce que les pages, les panneaux et la page
// Compte montrent, prepare ici une fois. Le droit d'un compte sur l'option d'un module est verifie ici, avant
// tout appel au module ; un module sans droit n'est jamais appele, son panneau dit seulement qu'il n'est pas
// inclus. Le pilotage et les programmes horaires ne dependent JAMAIS de ces droits.
import { modulePages, modulePage, deviceModulePanels, deviceModulePanel, boxModulePanels, boxModulePanel, savePanelValues } from '@opencloudapp/core/module-surfaces.js';
import { moduleBox } from '@opencloudapp/core/module-boxes.js';
import { optionGrantedFor, declaredOptions } from '@opencloudapp/core/option-access.js';
import { topicsFor, pushSubject, vapidKeys } from '@opencloudapp/core/push.js';
import { deviceOnline } from '@opencloudapp/core/mqtt.js';
import { findDevice, listDevices } from '@opencloudapp/core/store.js';
import type { Block, ModuleBox, ModuleResult } from '@opencloudapp/core/module-contract.js';
import type { LocalizedText, Icon } from '@opencloudapp/core/plugin-contract.js';
import { PANEL_SCOPE, type PanelScope, type PanelData, type ModulePageData, type AccountModules } from '#lib/module-view.ts';
import { installableEnabled } from '#lib/server/pwa.ts';
import { plugins } from '#lib/server/auth.ts';
import { moduleHref, moduleTabHref, NAV_ICON, type Lang, type NavItem } from '#lib/i18n.ts';

/** Droit du compte : toujours vrai pour un ecran sans option. */
const granted = (account: string, option: string | undefined): Promise<boolean> => (option === undefined ? Promise.resolve(true) : optionGrantedFor(account, option));
const log = (where: string, e: unknown): void => console.error(`[modules] ${where} :`, e instanceof Error ? e.message : e);

/** Entrees de navigation des pages de modules auxquelles le compte a droit. */
export async function moduleNav(account: string, lang: Lang): Promise<NavItem[]> {
  await plugins();
  const out: NavItem[] = [];
  // les onglets de modules qui demandent leur entree (icone) : une page qui regroupe leurs panneaux de tous les
  // boitiers du compte (on regle des volets, peu importe le boitier qui les porte)
  const tabBoxes = new Map<string, { label: string; icon: Icon; boxes: string[] }>();
  for (const d of await listDevices(account)) {
    const box = moduleBox(d, deviceOnline(d.firmware, d.deviceId));
    // les panneaux de boitier et d'appareil : une page peut n'avoir que les uns ou que les autres (revue Codex)
    const applying = [...boxModulePanels().filter((p) => p.applies(box)),
      ...deviceModulePanels().filter((p) => box.devices.some((dev) => p.applies(box, dev)))];
    for (const p of applying) {
      if (!p.tab || !(await granted(account, p.option))) continue;
      const t = tabBoxes.get(p.tab.id) ?? { label: p.tab.label[lang], icon: p.tab.icon, boxes: [] };
      if (!t.boxes.includes(box.id)) t.boxes.push(box.id);
      tabBoxes.set(p.tab.id, t);
    }
  }
  for (const [id, t] of tabBoxes) {
    const href = moduleTabHref(id, lang);
    out.push({ href, label: t.label.toLowerCase(), prefix: null, icon: NAV_ICON.module, pluginIcon: t.icon });
  }
  for (const p of modulePages()) {
    if (p.boxTab) continue;   // page propre a un boitier : un onglet de sa page, pas le menu du haut
    if (!(await granted(account, p.option))) continue;
    const href = moduleHref(p.plugin, p.id, lang);
    out.push({ href, label: p.label[lang].toLowerCase(), prefix: null, icon: NAV_ICON.module, pluginIcon: p.icon });
  }
  return out;
}

/** Ce qu'une page de module montre. null : page inconnue. */
export async function modulePageData(account: string, lang: Lang, plugin: string, id: string, query: URLSearchParams): Promise<ModulePageData | null> {
  await plugins();
  const p = modulePage(plugin, id);
  if (!p) return null;
  const ok = await granted(account, p.option);
  let blocks: Block[] = [];
  if (ok) {
    try { blocks = [...await p.view({ account, lang, query: Object.fromEntries(query) })]; } catch (e) { log(`${plugin}/${id}`, e); }
  }
  return { plugin, id, label: p.label[lang], lead: p.lead ? p.lead[lang] : null, icon: p.icon, withOption: p.option !== undefined, included: ok, blocks };
}


/** Pages de modules propres a un boitier du compte (`boxTab`) : un onglet de sa page chacune, celles auxquelles
 *  le compte a droit. */
export async function boxPages(account: string, lang: Lang, boxId: string, query: URLSearchParams): Promise<ModulePageData[]> {
  await plugins();
  if (!(await findDevice(boxId, account))) return [];
  const out: ModulePageData[] = [];
  for (const p of modulePages()) {
    if (!p.boxTab || !(await granted(account, p.option))) continue;
    let blocks: Block[] = [];
    // les parametres de l'adresse (filtres des blocs), puis celui du boitier, qui a le dernier mot : c'est le sien
    try { blocks = [...await p.view({ account, lang, query: { ...Object.fromEntries(query), [p.boxTab.param]: boxId } })]; } catch (e) { log(`${p.plugin}/${p.id}`, e); }
    out.push({ plugin: p.plugin, id: p.id, label: p.label[lang], lead: p.lead ? p.lead[lang] : null, icon: p.icon, withOption: p.option !== undefined, included: true, blocks });
  }
  return out;
}

/** Panneaux des appareils d'un boitier du compte, par identifiant d'appareil sur le boitier, et le mot court
 *  que chaque panneau pose sur la ligne de l'appareil. */
export async function devicePanels(account: string, lang: Lang, boxId: string): Promise<Record<string, { panels: PanelData[]; badges: string[] }>> {
  await plugins();
  const d = await findDevice(boxId, account);
  if (!d) return {};
  const box = moduleBox(d, deviceOnline(d.firmware, d.deviceId));
  // une Map : un identifiant d'appareil comme « constructor » ne tombe pas sur une propriete heritee
  const out = new Map<string, { panels: PanelData[]; badges: string[] }>();
  for (const device of box.devices) {
    for (const p of deviceModulePanels()) {
      if (!p.applies(box, device)) continue;
      const ok = await granted(account, p.option);
      let slot = out.get(device.id);
      if (!slot) { slot = { panels: [], badges: [] }; out.set(device.id, slot); }
      const ctx = { account, lang, box, device };
      const data: PanelData = { plugin: p.plugin, id: p.id, label: p.label[lang], hint: null, withOption: p.option !== undefined, included: ok,
        fields: ok ? [...p.fields] : [], values: {}, blocks: [], geo: null, list: p.list ?? null, tab: p.tab ? { id: p.tab.id, label: p.tab.label[lang] } : null };
      if (ok) {
        try {
          data.values = await p.load(ctx);
          data.blocks = p.view ? [...await p.view(ctx)] : [];
          const badge = p.badge ? await p.badge(ctx) : null;
          // deux modules peuvent poser le meme mot : il ne s'affiche qu'une fois
          if (badge && !slot.badges.includes(badge)) slot.badges.push(badge);
        } catch (e) { log(`${p.plugin}/${p.id}`, e); }
      }
      slot.panels.push(data);
    }
  }
  return Object.fromEntries(out);
}

/** Panneaux d'un boitier du compte (onglet Gerer). */
export async function boxPanels(account: string, lang: Lang, boxId: string): Promise<PanelData[]> {
  await plugins();
  const d = await findDevice(boxId, account);
  if (!d) return [];
  const box = moduleBox(d, deviceOnline(d.firmware, d.deviceId));
  const out: PanelData[] = [];
  for (const p of boxModulePanels()) {
    if (!p.applies(box)) continue;
    const ok = await granted(account, p.option);
    const data: PanelData = { plugin: p.plugin, id: p.id, label: p.label[lang], hint: p.hint ? p.hint[lang] : null, withOption: p.option !== undefined, included: ok,
      fields: ok ? [...p.fields] : [], values: {}, blocks: [], geo: p.geo ?? null, list: p.list ?? null, tab: p.tab ? { id: p.tab.id, label: p.tab.label[lang] } : null };
    if (ok) {
      try { data.values = await p.load({ account, lang, box }); data.blocks = p.view ? [...await p.view({ account, lang, box })] : []; }
      catch (e) { log(`${p.plugin}/${p.id}`, e); }
    }
    out.push(data);
  }
  return out;
}

/** Issue d'un enregistrement de panneau : le statut HTTP et la reponse. */
export type PanelSave = { status: number; body: ModuleResult & { error?: string } };

/** Enregistre les valeurs d'un panneau : boitier du compte, appareil present, droit a l'option, valeurs
 *  verifiees contre les champs ; ensuite seulement le module. */
export async function savePanel(account: string, lang: Lang, scope: PanelScope, plugin: string, id: string, boxId: string, slug: string, raw: unknown): Promise<PanelSave> {
  await plugins();
  const d = await findDevice(boxId, account);
  if (!d) return { status: 403, body: { ok: false, error: 'boîtier non possédé' } };
  const box: ModuleBox = moduleBox(d, deviceOnline(d.firmware, d.deviceId));
  const unknown: PanelSave = { status: 404, body: { ok: false, error: 'panneau inconnu' } };
  const refused: PanelSave = { status: 403, body: { ok: false, error: 'module non inclus dans votre offre' } };
  try {
    if (scope === PANEL_SCOPE.box) {
      const p = boxModulePanel(plugin, id);
      if (!p || !p.applies(box)) return unknown;
      if (!(await granted(account, p.option))) return refused;
      const r = await savePanelValues(p, { account, lang, box }, raw);
      return { status: r.ok ? 200 : 400, body: r };
    }
    const p = deviceModulePanel(plugin, id);
    const device = box.devices.find((x) => x.id === slug);
    if (!p || !device || !p.applies(box, device)) return unknown;
    if (!(await granted(account, p.option))) return refused;
    const r = await savePanelValues(p, { account, lang, box, device }, raw);
    return { status: r.ok ? 200 : 400, body: r };
  } catch (e) { log(`${plugin}/${id}`, e); return { status: 500, body: { ok: false, error: 'le module a échoué' } }; }
}

/** Action d'une page de module (bouton d'une alerte). */
export async function pageAction(account: string, lang: Lang, plugin: string, id: string, action: string): Promise<PanelSave> {
  await plugins();
  const p = modulePage(plugin, id);
  if (!p?.act) return { status: 404, body: { ok: false, error: 'action inconnue' } };
  if (!(await granted(account, p.option))) return { status: 403, body: { ok: false, error: 'module non inclus dans votre offre' } };
  try { const r = await p.act({ account, lang }, action); return { status: r.ok ? 200 : 400, body: r }; }
  catch (e) { log(`${plugin}/${id}`, e); return { status: 500, body: { ok: false, error: 'le module a échoué' } }; }
}

/** Page Compte : options des modules, sujets de notification, notifications web possibles ou non. */
export async function accountModules(account: string, lang: Lang): Promise<AccountModules> {
  await plugins();
  const options = await Promise.all(declaredOptions().map(async (o) => ({ id: o.id, label: o.label[lang], description: o.description ? o.description[lang] : null,
    included: await optionGrantedFor(account, o.id) })));
  const topics = (await topicsFor(account)).map((t: { id: string; label: LocalizedText }) => ({ id: t.id, label: t.label[lang] }));
  // une notification web a besoin du service worker (application installable) et d'une adresse https
  let push: AccountModules['push'] = null;
  if (topics.length && pushSubject() && (await installableEnabled())) {
    try { push = { publicKey: vapidKeys().publicKey }; } catch (e) { log('cles des notifications', e); }
  }
  return { options, topics, push };
}
