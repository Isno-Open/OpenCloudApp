// Types de l'app cloud. Les valeurs de domaine (type d'appareil) sont une enumeration declaree ici,
// pas des chaines ecrites a la main (regle « pas de texte litteral dans le code »). Le cloud ne recode
// pas les types : ils viennent de ce que le DEVICE declare (profiles.json cote firmware).

import type { OfficialNotice } from '@opencloudapp/core/official-versions.js';
import type { KindDecl, ControlValue, BoxListDecl, ListItem } from '@opencloudapp/core/family-contract.js';
import type { ListOptions } from '@opencloudapp/core/record-list.js';
import type { SettingValue } from '@opencloudapp/core/plugin-contract.js';
import type { PanelData } from '#lib/module-view.ts';
/** Type d'appareil tel que sa FAMILLE le declare (nom, icone, controles de sa carte). */
export type DeviceKind = KindDecl;

/** Un appareil pilote (volet, portail...) rattache a un boitier, tel que la famille du boitier le lit.
 *  Sa carte se dessine depuis les controles de son type. */
export type Appareil = {
  id: string;
  boitierId: string;
  /** identifiant de l'appareil dans le boitier, sert a cibler la commande (/api/cmd) */
  slug: string;
  name: string;
  /** Type connu de la famille, ou null : montre comme « appareil inconnu », sans commandes, jamais
   *  deguise en un autre type. */
  kind: DeviceKind | null;
  /** Type tel que le boitier le declare, pour le dire a l'utilisateur. */
  declaredType: string;
  /** valeurs par controle (position, releves...) */
  values: Record<string, ControlValue>;
  /** controles masques sur CET appareil (ex. la position d'un volet qui ne la donne pas) */
  hidden: readonly string[];
  /** valeurs actuelles de ses reglages (champs declares par son type, kind.settings) */
  settings: Record<string, SettingValue>;
  online: boolean;
  /** detail optionnel (derriere la roue crantee) */
  rssiDbm?: number | null;
  /** Present seulement si Google exige un code pour ouvrir CET appareil : true s'il a son code propre,
   *  false s'il s'ouvre avec le code du compte. Sa carte montre alors le reglage. */
  googlePinSet?: boolean;
};
/** Appareil d'un type connu : le seul qu'une carte de commande accepte. */
export type KnownAppareil = Appareil & { kind: DeviceKind };
export const isKnownAppareil = (a: Appareil): a is KnownAppareil => a.kind !== null;

/** Un boitier appaire au compte. Nommable par l'utilisateur. */
export type Boitier = {
  id: string;            // ex. opf-5ec9d3968f
  /** famille de boitiers installee pour lui (son plugin), ou false : le portail ne sait pas le lire */
  familyKnown: boolean;
  /** ses appareils se reorganisent en glissant leurs cartes (sa famille sait les deplacer) */
  reorderable: boolean;
  name: string;          // nom donne par l'utilisateur (Maison 1...)
  online: boolean;
  /** hors ligne parce que le cloud a ete coupe SUR le boitier (il l'a annonce), pas une panne */
  cloudDisabled: boolean;
  firmware: string;      // ex. 0.2.15+cloud
  updateAvailable: boolean;
  /** installation du firmware en cours (boitier en ligne), avec son avancement en % s'il le donne ;
   *  null : aucune */
  installing: { percent: number | null } | null;
  /** version que le projet n'a pas publiee, et jusqu'a quand ce cloud l'accepte ; null : rien a dire */
  unofficial: OfficialNotice | null;
  /** ecarte du cloud jusqu'a cette date (ms) pour avoir depasse son quota ; null : admis */
  suspendedUntil: number | null;
  count: number;         // nombre d'appareils
  /** reseau et sante, en lecture seule, tels que le boitier les publie (fait « boitier » de sa famille) */
  wifi?: { ssid: string | null; ip: string | null; rssiDbm: number | null };
  broker?: string | null;
  uptimeS?: number | null;
  memory?: { free: number; min: number } | null;
  lastReset?: { fr: string; en: string } | null;
  /** version installee encore en essai, version precedente gardee par le boitier */
  trial?: boolean | null;
  previous?: string | null;
  /** actions du boitier entier POSSIBLES maintenant (declarees par sa famille), avec leur confirmation */
  actions?: readonly { id: string; label: { fr: string; en: string }; confirm?: { fr: string; en: string }; update?: true }[];
  /** fichiers que le boitier rend a la demande (declares par sa famille, ex. sa sauvegarde) */
  files?: readonly { id: string; label: { fr: string; en: string } }[];
  /** listes que le boitier garde (schema declare par sa famille), avec ce qu'il en a publie */
  lists?: readonly BoxListView[];
  uptime?: string;
  radios?: string;       // ex. "868 · 433"
  /** derniere activite vue par le relais (ms), null si jamais vu */
  lastSeenAt: number | null;
};

/** Entitlement (plafond d'appareils), aligne sur entitlement.ts du backend. */
export type Account = {
  email: string;
  name: string | null;
  admin: boolean;
  totpEnabled: boolean;
  /** Un code PIN Google Home est choisi (jamais le code lui-meme). */
  googlePinSet: boolean;
  boitiers: number;
  cap: number;
};

/** Une liste du boitier, pour son editeur : le schema que declare sa famille, les elements tels que le
 *  boitier les a publies (null : pas encore), et les options de ses choix qu'il a donnees. */
export type BoxListView = BoxListDecl & { items: readonly ListItem[] | null; options: ListOptions;
  /** la fonction qu'exige la liste et que ce boitier a dit ne pas gerer : la version qui l'apporte, et
   *  celle du boitier (null s'il ne l'a pas donnee). null : rien ne manque, l'editeur s'affiche. */
  missing: { since: string; firmware: string | null } | null };

/** Les panneaux de modules d'un boitier, par identifiant d'appareil sur le boitier, et les mots courts poses
 *  sur la ligne de l'appareil (lib/server/modules.ts devicePanels). */
export type DeviceModules = Readonly<Record<string, { panels: readonly PanelData[]; badges: readonly string[] }>>;
