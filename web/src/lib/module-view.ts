// Ce que les ecrans de modules recoivent du serveur (lib/server/modules.ts) : des donnees simples, partagees par
// le serveur et le navigateur. Aucun import du serveur ici (types seulement).
import type { Block } from '@opencloudapp/core/module-contract.js';
import type { Icon, SettingField, SettingValue } from '@opencloudapp/core/plugin-contract.js';

/** Ou vit un panneau : sous un appareil, ou sur le boitier. */
export const PANEL_SCOPE = { device: 'device', box: 'box' } as const;
export type PanelScope = (typeof PANEL_SCOPE)[keyof typeof PANEL_SCOPE];

/** Un panneau de module, tel que l'ecran le dessine. `included` faux : ni champs ni blocs (le module n'est pas
 *  appele). `withOption` : le panneau depend d'une option (l'ecran dit alors « inclus »). */
export type PanelData = { plugin: string; id: string; label: string; hint: string | null; withOption: boolean; included: boolean;
  fields: SettingField[]; values: Record<string, SettingValue>; blocks: Block[]; geo: { lat: string; lon: string } | null;
  /** Liste du boitier dans l'onglet de laquelle le panneau s'affiche (null : sa place ordinaire). */
  list: string | null;
  /** Onglet propre au module, deja traduit (null : aucun ; prime sur `list`). */
  /** colonne d'informations de la page Appareils (panneau de boitier) */
  aside: boolean };

/** Ce qu'une page de module montre. */
export type ModulePageData = { plugin: string; id: string; label: string; lead: string | null; icon: Icon; withOption: boolean; included: boolean; blocks: Block[] };

/** Page Compte : les options declarees par les modules et le droit du compte sur chacune ; les sujets de
 *  notification qu'il peut cocher ; et la cle publique des notifications web, si elles sont possibles ici. */
export type AccountModules = { options: { id: string; label: string; description: string | null; included: boolean }[];
  topics: { id: string; label: string }[]; push: { publicKey: string } | null };
