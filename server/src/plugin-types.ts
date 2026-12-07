// Contrat des greffons (voir plugins.ts). Fichier a part : le registre et les greffons integres en
// dependent tous deux, sans dependre l'un de l'autre.
import type { AuthProvider } from "./auth-provider.js";
import type { Plugin as HostPlugin, PluginInfo as HostPluginInfo } from "@isno-open/plugin-host";

/** Ce qu'un greffon peut apporter a l'app. Enumere : l'app s'y refere par son nom. */
export const CAPABILITY = {
  localLogin: "localLogin",   // formulaire de connexion e-mail + mot de passe (fourni par le COEUR)
  // creer des comptes DANS le portail (onglet « Nouvel utilisateur », invitations) ; l'ecran Utilisateurs
  // lui-meme (liste, role, plafond, suppression) est au coeur, toujours la
  accountCreation: "accountCreation",
  installableApp: "installableApp",   // portail installable comme une application (manifeste, service worker)
  googleHome: "googleHome",   // integration Google Home (cloud-to-cloud) : OAuth + fulfillment, routes au coeur
} as const;
export type Capability = (typeof CAPABILITY)[keyof typeof CAPABILITY];

/** Ce que le coeur met a disposition d'un greffon (un greffon n'importe pas le coeur). */
export type PluginApi = {
  registerAuthProvider: (p: AuthProvider) => void;
  provideCapability: (c: Capability) => void;
  ensureAccount: (id: string, cap: number, name?: string) => Promise<void>;   // provisionne un compte (1re visite, annuaire) ; le plugin en devient la source
  accountExists: (id: string) => Promise<boolean>;                            // ce compte existe-t-il deja dans le portail ?
  reconcileAccounts: (present: readonly string[]) => Promise<number>;         // ses comptes absents de cette liste sont marques (jamais supprimes)
  closeAccounts: (closed: readonly string[]) => Promise<number>;              // ses comptes FERMES par leur titulaire : retires avec leurs boitiers ; rend le nombre retire
  registerDeviceFamily: (decl: FamilyDecl) => void;            // apporte une famille de boitiers (docs/FAMILLES.md)
  registerTheme: (decl: ThemeDecl | (() => ThemeDecl)) => void;   // apporte un theme ; une fonction : relu a chaque page
  defaultCap: number;
  settings: () => unknown;   // ses reglages tels que ranges (a relire par sa fonction de lecture), relus a chaque appel
  declareOption: (decl: OptionDecl) => void;                              // declare une option activable a part (options.ts)
  optionGranted: (accountId: string, optionId: string) => Promise<boolean>;   // option gratuite, ou dans l'offre du compte
  // ── modules (module-contract.ts, docs/PLUGINS.md « Modules ») ──
  onBoxEvent: (listener: (e: BoxEvent) => unknown) => void;               // ce qui arrive aux boitiers des comptes (relais)
  accountBoxes: (accountId: string) => Promise<readonly ModuleBox[]>;      // les boitiers d'un compte, en lecture seule
  // un ordre a un appareil d'un boitier du compte, par le chemin des cartes (proprietaire verifie, famille, bornes)
  sendCommand: (accountId: string, target: CommandTarget, control: string, value: ControlValue | null) => Promise<ModuleCommandResult>;
  // une liste ENTIERE a un boitier du compte, par le chemin de l'editeur de la page du boitier (sendBoxList)
  writeBoxList: (accountId: string, box: string, list: string, items: readonly ListItem[]) => Promise<ListSendResult | { outcome: typeof MODULE_LIST_NOT_OWNED }>;
  data: ModuleData;                                                       // ses donnees par compte, dans la base du portail
  declareNotificationTopic: (decl: NotificationTopicDecl) => void;        // un sujet de notification web
  notify: (accountId: string, n: ModuleNotification) => Promise<number>;  // previent les telephones du compte ; rend combien
  registerPage: (decl: ModulePageDecl) => void;                           // une page dans la navigation
  registerDevicePanel: (decl: DevicePanelDecl) => void;                   // un panneau sous un appareil
  registerBoxPanel: (decl: BoxPanelDecl) => void;                         // un panneau sur la page d'un boitier
};
import type { PluginSettings, ThemeDecl, PluginCategory } from "./plugin-contract.js";
import type { FamilyDecl } from "./family-contract.js";
import type { OptionDecl } from "./options.js";
import type { CommandTarget, ControlValue, ListItem } from "./family-contract.js";
import type { ListSendResult } from "./record-list.js";
import type { BoxEvent, ModuleBox, ModuleCommandResult, MODULE_LIST_NOT_OWNED, ModuleData, NotificationTopicDecl, ModuleNotification, ModulePageDecl, DevicePanelDecl, BoxPanelDecl } from "./module-contract.js";
export { THEME_MODE, THEME_SHAPE, type ThemeMode, type ThemeShape, PLUGIN_CATEGORY, EXCLUSIVE_CATEGORIES, isPluginCategory, type PluginCategory, SETTING_KIND, TEXT_FORMAT, IMAGE_MAX_CHARS, IMAGE_TYPES, ICON_MIN_PX, type SettingKind, type TextFormat, type SettingField, type SettingValue, type LocalizedText, type PluginSettings, type Icon, type ThemeDecl, type ThemeToken, type ThemePalette, THEME_TOKENS } from "./plugin-contract.js";

/** Champs propres au portail, que le moteur ne connait pas (voir PLUGIN_EXTRA dans plugins.ts, qui les
 *  verifie pour un plugin du catalogue) :
 *  - appliesTheme : theme que le plugin apporte et qui devient celui du portail quand on l'active (un
 *    plugin de theme qui ne changerait rien a son activation laisserait croire qu'il ne marche pas) ;
 *  - accountSource : nom court de l'origine des comptes qu'il cree (ex. « www.isno.fr »), montre dans
 *    Utilisateurs. */
export type PluginExtra = { appliesTheme?: string; accountSource?: () => string };
/** Un plugin du portail : le contrat du moteur, avec l'api du portail, ses categories et ses champs. */
export type Plugin = Omit<HostPlugin<PluginApi, PluginCategory, PluginExtra>, "settings"> & { settings?: PluginSettings };
/** category : sa place sur l'ecran Plugins (voir PLUGIN_CATEGORY). */
export type PluginInfo = HostPluginInfo<PluginCategory> & { appliesTheme?: string };
