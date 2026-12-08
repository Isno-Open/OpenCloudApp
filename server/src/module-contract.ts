// Contrat des MODULES : ce qu'un plugin peut ajouter au portail AUTOUR des boitiers, sans etre une famille
// (docs/PLUGINS.md, « Modules »). Un module suit ce qui arrive aux boitiers d'un compte (evenements du
// relais), garde ses propres donnees par compte, envoie une liste a un boitier par le meme chemin que
// l'editeur de la page du boitier, previent l'utilisateur sur son telephone (notification web), et montre
// ses ecrans : une page dans la navigation, un panneau sous un appareil, un panneau sur la page d'un
// boitier. Le portail dessine tout a partir de ce que le module DECLARE ou REND (champs de reglages du
// moteur, blocs d'affichage de ce fichier) : un plugin ne livre ni HTML ni CSS.
//
// Fichier SANS dependance a l'execution, comme family-contract.ts : un plugin du catalogue l'importe (livre a
// cote de son index.js). Les types sont importes en type seulement.
import type { Icon, LocalizedText, SettingField, SettingValue } from "@isno-open/plugin-host/contract";
import type { ControlKind, ControlValue, EventLevel, ListItem } from "./family-contract.js";

// ── Evenements du relais ──

/** Ce qui arrive a un boitier, tel que le portail le voit passer. */
export const BOX_EVENT = {
  /** le portail a relaye un ordre vers un appareil (ou le boitier entier) */
  command: "command",
  /** le boitier a publie un etat pour un appareil (en direct, pas un message retenu resservi) */
  state: "state",
  /** le boitier s'est annonce en ligne ou hors ligne */
  presence: "presence",
  /** le boitier a signale un evenement (fait `event` de sa famille : pile faible...) */
  event: "event",
} as const;
export type BoxEventKind = (typeof BOX_EVENT)[keyof typeof BOX_EVENT];

/** D'ou vient un ordre relaye par le portail. Le portail ne voit QUE ceux-la : un ordre donne par Home
 *  Assistant, une telecommande ou un programme du boitier ne passe pas par lui (il n'en voit que l'etat). */
export const COMMAND_ORIGIN = {
  /** un utilisateur dans le portail (carte d'un appareil) */
  portal: "portal",
  /** un assistant vocal (Google Home) */
  voice: "voice",
  /** un module (renvoi d'un ordre depuis une alerte, par exemple) */
  module: "module",
} as const;
export type CommandOrigin = (typeof COMMAND_ORIGIN)[keyof typeof COMMAND_ORIGIN];

type BoxEventBase = { at: number; account: string; family: string; box: string };
export type BoxEvent =
  | (BoxEventBase & { kind: typeof BOX_EVENT.command; device?: string; control: string; value: ControlValue | null; origin: CommandOrigin })
  | (BoxEventBase & { kind: typeof BOX_EVENT.state; device: string; control: string; value: ControlValue })
  | (BoxEventBase & { kind: typeof BOX_EVENT.presence; online: boolean })
  | (BoxEventBase & { kind: typeof BOX_EVENT.event; level: EventLevel; code: string; text: LocalizedText; device?: string });

// ── Les boitiers d'un compte, vus par un module (lecture seule) ──

/** Un controle d'un appareil : son identifiant, sa nature et son libelle (ceux que la famille declare). */
export type ModuleControl = { id: string; kind: ControlKind; label: LocalizedText };
/** Un appareil d'un boitier. `id` : son identifiant sur le boitier (celui des commandes et des listes) ;
 *  `identity` : son identite stable hors du boitier (elle survit a un renommage, c'est la cle des donnees
 *  qu'un module garde par appareil). `kind` null : type inconnu de la famille. */
export type ModuleDevice = { id: string; identity: string; name: string; kind: string | null; kindLabel: LocalizedText | null;
  controls: readonly ModuleControl[]; settings: Readonly<Record<string, SettingValue>>; values: Readonly<Record<string, ControlValue>> };
/** Une liste du boitier (boxLists) : ses elements tels qu'il les a publies, null tant qu'il ne l'a pas fait. */
export type ModuleList = { id: string; max: number; items: readonly ListItem[] | null };
export type ModuleBox = { id: string; name: string; family: string; online: boolean; devices: readonly ModuleDevice[]; lists: readonly ModuleList[] };

/** Issue d'un ordre envoye par un module. */
export const MODULE_COMMAND = { sent: "sent", notOwned: "notOwned", invalid: "invalid", relayDown: "relayDown" } as const;
export type ModuleCommandOutcome = (typeof MODULE_COMMAND)[keyof typeof MODULE_COMMAND];
export type ModuleCommandResult = { outcome: typeof MODULE_COMMAND.sent } | { outcome: typeof MODULE_COMMAND.invalid; error: string }
  | { outcome: typeof MODULE_COMMAND.notOwned | typeof MODULE_COMMAND.relayDown };
/** Une liste envoyee par un module a un boitier qui n'est pas a ce compte : rien n'est parti. Les autres issues
 *  sont celles de l'editeur de la page du boitier (LIST_SEND, record-list.ts). */
export const MODULE_LIST_NOT_OWNED = "notOwned";

// ── Donnees d'un module, par compte ──

/** Une cle : lettres, chiffres et . _ : - (un module y met ses identifiants de boitier et d'appareil). */
export const DATA_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** Taille maximale d'une valeur, une fois ecrite en JSON. */
export const DATA_VALUE_MAX = 64 * 1024;
/** Ce qu'un module garde, par compte. Rangees dans la base du portail, au nom du module (il ne lit que les
 *  siennes), et effacees avec le compte. Une valeur est un JSON (objet, liste, nombre, texte...). */
export type ModuleData = {
  get(account: string, key: string): Promise<unknown>;
  set(account: string, key: string, value: unknown): Promise<void>;
  remove(account: string, key: string): Promise<void>;
  /** cles du compte qui commencent par `prefix` */
  keys(account: string, prefix: string): Promise<string[]>;
  /** la valeur de `key` dans chaque compte qui en a une (un traitement de nuit, par exemple) */
  find(key: string): Promise<{ account: string; value: unknown }[]>;
};

// ── Notifications web ──

/** Sujet de notification, que l'utilisateur coche ou non sur chaque telephone (page Compte). `option` : la
 *  notification n'est envoyee, et le sujet montre, qu'aux comptes qui ont droit a cette option. */
export type NotificationTopicDecl = { id: string; label: LocalizedText; option?: string };
/** Une notification. `url` : la page ouverte quand on la touche (chemin du portail, commencant par /). */
export type ModuleNotification = { topic: string; title: string; body: string; url?: string };

// ── Ecrans : blocs d'affichage ──

/** Le vocabulaire des ecrans d'un module, fixe par le coeur. Un bloc absent s'ajoute ICI, pour tous. */
export const BLOCK = {
  /** paragraphe d'explication */
  note: "note",
  /** paires libelle, valeur */
  facts: "facts",
  /** une journee : bande de 0 h a 24 h (plage et reperes), puis une ligne par moment (heure, quoi, pourquoi) */
  day: "day",
  /** alertes en cours, chacune avec ses boutons (actions du module) */
  alerts: "alerts",
  /** historique en tableau, par jour */
  history: "history",
  /** filtres en puces : chacun est un lien qui pose `param` dans l'adresse de la page */
  filters: "filters",
  /** l'instant present en tuile : un pictogramme du ciel, une valeur en grand, quelques paires libelle, valeur */
  now: "now",
} as const;
export type BlockKind = (typeof BLOCK)[keyof typeof BLOCK];
/** Etat du ciel d'une tuile `now` : le portail en dessine le pictogramme. */
export const SKY = { clear: "clear", partly: "partly", cloudy: "cloudy" } as const;
export type Sky = (typeof SKY)[keyof typeof SKY];
/** Teinte d'un resultat d'historique : fait, rate, simple information. */
export const TONE = { ok: "ok", ko: "ko", neutral: "neutral" } as const;
export type Tone = (typeof TONE)[keyof typeof TONE];
/** Gravite d'une alerte. */
export const ALERT_LEVEL = { warn: "warn", danger: "danger" } as const;
export type AlertLevel = (typeof ALERT_LEVEL)[keyof typeof ALERT_LEVEL];

/** Minutes d'une journee : les reperes d'un bloc `day` sont dans [0, DAY_MINUTES]. */
export const DAY_MINUTES = 1440;

/** Les textes des blocs sont deja dans la langue de la page (le module la recoit dans son contexte). */
export type DayRow = { time: string | null; label: string; detail: string; idle?: boolean };
export type AlertItem = { level: AlertLevel; title: string; when: string; text: string; actions: readonly { id: string; label: string }[] };
export type HistoryRow = { time: string; cells: readonly string[]; result: { text: string; tone: Tone } };
export type Block =
  | { kind: typeof BLOCK.note; text: string }
  | { kind: typeof BLOCK.facts; rows: readonly { label: string; value: string }[] }
  | { kind: typeof BLOCK.day; title: string; tag?: string; band?: { from: number; to: number }; marks: readonly number[]; rows: readonly DayRow[]; note?: string }
  | { kind: typeof BLOCK.alerts; title: string; empty?: string; items: readonly AlertItem[] }
  | { kind: typeof BLOCK.history; title: string; columns: readonly string[]; groups: readonly { title: string; rows: readonly HistoryRow[] }[]; empty?: string; note?: string }
  | { kind: typeof BLOCK.filters; param: string; items: readonly { value: string; label: string }[]; current: string }
  | { kind: typeof BLOCK.now; title: string; sky: Sky; value: string; caption: string; rows: readonly { label: string; value: string }[] };

/** Ce qu'un module recoit a chaque appel d'un ecran : le compte connecte et la langue de la page. */
export type ModuleContext = { account: string; lang: keyof LocalizedText };
/** Reponse d'un module a une action ou a un enregistrement ; `message` s'affiche tel quel. */
export type ModuleResult = { ok: boolean; message?: string };

/** Une page du module, dans la navigation de tous les comptes qui y ont droit (`option`). `view` rend ses blocs ;
 *  `query` : les parametres de l'adresse (filtres). `act` : un bouton d'alerte touche (`action` = son id). */
export type ModulePageDecl = { id: string; label: LocalizedText; icon: Icon; lead?: LocalizedText; option?: string;
  /** Page propre a un boitier : elle quitte le menu du haut et devient un onglet de la page de chaque boitier ;
   *  `view` recoit alors l'identifiant du boitier dans `query[param]`. Absente : page du menu. */
  boxTab?: { param: string };
  view(ctx: ModuleContext & { query: Readonly<Record<string, string>> }): Promise<readonly Block[]>;
  act?(ctx: ModuleContext, action: string): Promise<ModuleResult> };

/** Un panneau sous un appareil (page du boitier, onglet Appareils) : ses reglages, que le portail dessine avec
 *  l'ecran de reglages partage, et ce qu'il montre dessous. `applies` : les appareils concernes. `badge` : un mot
 *  court sur la ligne de l'appareil (ex. « soleil »), ou null. Les valeurs recues par `save` sont deja
 *  verifiees contre `fields` (types, bornes, options). */
type PanelCtx<Extra> = ModuleContext & { box: ModuleBox } & Extra;
/** Page propre a un module, dans le menu du haut (/reglage/<id>) : les panneaux (de boitier et d'appareil) qui
 *  declarent le meme `id` quittent la page du boitier et s'y retrouvent, de tous les boitiers du compte. */
export type ModuleTab = { id: string; label: LocalizedText;
  /** L'icone de son entree dans le menu du haut (obligatoire : sans entree, ses panneaux seraient introuvables). */
  icon: Icon };
export type DevicePanelDecl = { id: string; label: LocalizedText; option?: string; fields: readonly SettingField[];
  /** Liste du boitier (identifiant de sa famille, ex. les programmes horaires) dans l'onglet de laquelle le panneau
   *  s'affiche, sous la liste et par appareil, au lieu du reglage de l'appareil. Absente : reglage de l'appareil. */
  list?: string;
  /** Onglet propre au module (prime sur `list`). */
  tab?: ModuleTab;
  applies(box: ModuleBox, device: ModuleDevice): boolean;
  load(ctx: PanelCtx<{ device: ModuleDevice }>): Promise<Record<string, SettingValue>>;
  save(ctx: PanelCtx<{ device: ModuleDevice }>, values: Readonly<Record<string, SettingValue>>): Promise<ModuleResult>;
  view?(ctx: PanelCtx<{ device: ModuleDevice }>): Promise<readonly Block[]>;
  badge?(ctx: PanelCtx<{ device: ModuleDevice }>): Promise<string | null> };
/** Un panneau sur la page d'un boitier (onglet Gerer). `geo` : deux champs texte du panneau qui recoivent la
 *  latitude et la longitude quand l'utilisateur demande « utiliser ma position actuelle » (le navigateur
 *  demande son accord ; rien n'est enregistre avant « Enregistrer »). */
export type BoxPanelDecl = { id: string; label: LocalizedText; hint?: LocalizedText; option?: string; fields: readonly SettingField[];
  /** Liste du boitier dans l'onglet de laquelle le panneau s'affiche, sous la liste, au lieu de l'onglet Gerer. */
  list?: string;
  /** Onglet propre au module (prime sur `list`). */
  tab?: ModuleTab;
  geo?: { lat: string; lon: string };
  applies(box: ModuleBox): boolean;
  load(ctx: PanelCtx<object>): Promise<Record<string, SettingValue>>;
  save(ctx: PanelCtx<object>, values: Readonly<Record<string, SettingValue>>): Promise<ModuleResult>;
  view?(ctx: PanelCtx<object>): Promise<readonly Block[]> };
