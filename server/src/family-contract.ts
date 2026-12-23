// Contrat des plugins de FAMILLE de boitiers (docs/FAMILLES.md). Une famille = un firmware et tout ce
// qu'il publie (OpenProfalux, OpenXtraflame...) ; son plugin apprend au portail a lire ses boitiers, a
// les commander et a dessiner leurs cartes. Le portail ne connait aucune famille en dur.
//
// Fichier SANS dependance a l'execution : un plugin du catalogue l'importe (livre a cote de son
// index.js, comme plugin-contract.js). Les types du moteur ne sont importes qu'en type.
import type { Icon, LocalizedText, SettingField, SettingValue } from "@isno-open/plugin-host/contract";

/** Version du contrat que suit une famille. Le portail refuse une famille d'une autre version. */
export const FAMILY_CONTRACT = 1;

/** Le vocabulaire des cartes, fixe par le coeur : une famille decrit chaque type d'appareil comme une
 *  liste de controles pris ici. Un controle absent s'ajoute ICI, pour toutes les familles. */
export const CONTROL = {
  action: "action",       // bouton : Monter, Stop, Descendre ; Ouvrir, Fermer
  toggle: "toggle",       // marche/arret
  setpoint: "setpoint",   // consigne bornee (min, max, pas, unite)
  position: "position",   // FERMETURE de 0 a 100 % (0 = ouvert, 100 = ferme, comme l'interface des boitiers), reglable ou non
  reading: "reading",     // releve affiche (nombre ou texte), seuils d'alerte eventuels
} as const;
export type ControlKind = (typeof CONTROL)[keyof typeof CONTROL];

type ControlBase = { id: string; label: LocalizedText };
export type ControlDecl =
  // confirm : question posee avant d'envoyer (action qu'on ne defait pas, ex. supprimer)
  // secure : l'action DONNE ACCES aux lieux (ouvrir un portail, une porte). La famille le declare, le
  // portail ne le devine jamais : un pilotage exterieur (assistant vocal) exige alors un code.
  | (ControlBase & { kind: typeof CONTROL.action; icon?: Icon; confirm?: LocalizedText; secure?: true })
  | (ControlBase & { kind: typeof CONTROL.toggle })
  | (ControlBase & { kind: typeof CONTROL.setpoint; min: number; max: number; step: number; unit: string })
  | (ControlBase & { kind: typeof CONTROL.position; settable: boolean })
  | (ControlBase & { kind: typeof CONTROL.reading; unit?: string; alertBelow?: number; alertAbove?: number });

/** Reglage propre aux familles : choisir PLUSIEURS AUTRES appareils du meme boitier (membres d'une
 *  centrale, suiveurs d'une zone). `kinds` : les types qu'on peut choisir. Valeur = la liste de leurs
 *  identifiants (`device` des faits). Le portail le dessine en choix multiple, une case par appareil,
 *  et verifie a l'enregistrement que chacun existe sur ce boitier et a un type permis. */
export const DEVICE_SETTING = { devices: "devices" } as const;
export type DevicesField = { kind: typeof DEVICE_SETTING.devices; key: string; label: LocalizedText; hint?: LocalizedText; kinds: readonly string[] };
export type DeviceSettingField = SettingField | DevicesField;

/** Un type d'appareil d'une famille, sa carte, et ses REGLAGES : des champs du moteur de plugins
 *  (nombre, case, choix, texte) ou un choix d'appareils du boitier, que le portail dessine avec l'ecran
 *  de reglages partage et que la famille traduit pour le boitier (configure). Ex. les temps de course
 *  d'un volet, les membres d'une centrale. */
export type KindDecl = { id: string; label: LocalizedText; icon: Icon; controls: readonly ControlDecl[]; settings?: readonly DeviceSettingField[];
  /** Ou vivent ses cartes : sur l'accueil (par defaut), ou sur la page du boitier, dans un onglet nomme
   *  `group` (ex. les telecommandes connues d'un boitier, qu'on gere sans les piloter). */
  place?: KindPlace; group?: LocalizedText;
  /** Phrase d'explication en tete de l'onglet `group` (ce que sont ces appareils, ce que font leurs
   *  boutons) : un ecran de gestion doit se comprendre sans mode d'emploi. */
  hint?: LocalizedText };
export const KIND_PLACE = { home: "home", box: "box" } as const;
export type KindPlace = (typeof KIND_PLACE)[keyof typeof KIND_PLACE];
// natures permises : nombre, case, choix, texte (le coeur refuse le reste, device-families.ts)

/** EDITEUR DE LISTE d'elements, sur le boitier entier : une liste que le boitier garde et applique
 *  lui-meme (programmes horaires des volets, programmation d'un poele...). La famille en declare le
 *  SCHEMA (boxLists), le portail dessine l'editeur sans rien savoir du domaine : une ligne repliee par
 *  element, une ligne ouverte en edition, l'ajout, puis l'envoi de la liste ENTIERE au boitier
 *  (writeList). La liste affichee est celle que le boitier publie (fait `list`), jamais une copie gardee
 *  par le portail ; il peut la refuser (fait `listRefused`).
 *
 *  Les champs sont des types GENERIQUES, fixes par le coeur, comme les controles des cartes : */
export const LIST_FIELD = {
  number: "number",       // nombre borne (min, max, pas, unite)
  date: "date",           // date du calendrier, AAAA-MM-JJ
  time: "time",           // heure du jour, HH:MM (00:00 a 23:59)
  weekdays: "weekdays",   // jours de la semaine : masque de 7 bits, lundi = bit 0, dimanche = bit 6
  choice: "choice",       // choix dans une liste d'options (fixees par le schema, ou fournies par le boitier)
  toggle: "toggle",       // case a cocher (oui ou non)
  text: "text",           // texte libre, longueur bornee
} as const;
export type ListFieldKind = (typeof LIST_FIELD)[keyof typeof LIST_FIELD];
/** Raccourcis du champ « jours » (masques de LIST_FIELD.weekdays) : semaine, week-end, tous les jours. */
export const WEEKDAY_PRESET = { week: 0b0011111, weekend: 0b1100000, all: 0b1111111 } as const;
/** Nombre de jours d'un masque de jours. */
export const WEEKDAY_COUNT = 7;

/** Valeur d'un champ d'element : nombre (nombre, jours), booleen (case), texte (date, heure, choix, texte). */
export type ListValue = number | boolean | string;
/** Un element de la liste : une valeur par cle de champ VISIBLE (voir visibleWhen). */
export type ListItem = Readonly<Record<string, ListValue>>;
/** Option d'un choix ; `group` range les options sous un intertitre (ex. « Volets », « Centrales »). */
export type ListChoiceOption = { value: string; label: LocalizedText; group?: LocalizedText };
/** Visibilite conditionnelle : le champ n'existe dans un element que si le champ `field` (un choix ou une
 *  case declares AVANT lui) vaut l'une des valeurs `equals`. Masque, il n'a pas de valeur. */
export type ListVisibleWhen = { field: string; equals: readonly ListValue[] };
/** short : libelle court, dans le resume de la ligne repliee (ex. « heure variable » pour une case). */
type ListFieldBase = { key: string; label: LocalizedText; hint?: LocalizedText; short?: LocalizedText; visibleWhen?: ListVisibleWhen };
export type ListFieldDecl =
  | (ListFieldBase & { kind: typeof LIST_FIELD.number; min: number; max: number; step: number; unit?: string })
  | (ListFieldBase & { kind: typeof LIST_FIELD.date })
  | (ListFieldBase & { kind: typeof LIST_FIELD.time })
  | (ListFieldBase & { kind: typeof LIST_FIELD.weekdays })
  // options absentes : elles dependent du boitier (ses appareils, par exemple) et arrivent avec le fait `list`
  | (ListFieldBase & { kind: typeof LIST_FIELD.choice; options?: readonly ListChoiceOption[] })
  | (ListFieldBase & { kind: typeof LIST_FIELD.toggle })
  | (ListFieldBase & { kind: typeof LIST_FIELD.text; maxLength: number });

/** Une liste du boitier, telle que la famille la declare. Elle a son onglet sur la page du boitier.
 *  label : nom de l'onglet ; hint : phrase d'explication en tete ; addLabel : le bouton d'ajout
 *  (« Ajouter un programme ») ; max : nombre maximal d'elements ; fields : les champs d'un element, dans
 *  l'ordre d'affichage ; defaults : valeurs d'un nouvel element ; enabled : cle d'une case du schema,
 *  montree en interrupteur sur la ligne (element actif ou en pause). */
export type BoxListDecl = { id: string; label: LocalizedText; hint?: LocalizedText; addLabel: LocalizedText; max: number;
  fields: readonly ListFieldDecl[]; defaults?: ListItem; enabled?: string;
  /** Identifiant d'une fonction (`features` de la famille) que le boitier doit gerer pour tenir cette
   *  liste. Le boitier dit ne pas la gerer (fait `box`, features) : l'onglet reste, mais montre a la
   *  place de l'editeur la version du firmware qui l'apporte, et la liste ne s'envoie plus. */
  requires?: string };

/** FONCTION d'un firmware, apparue a une version donnee (ex. les programmes horaires). La famille la
 *  declare, et c'est ELLE qui dit, pour chaque boitier, s'il la gere (fait `box`, features) : elle seule
 *  connait le format de ses versions. `since` : la version qui l'apporte, montree telle quelle a
 *  l'utilisateur ; le coeur ne la compare a rien. */
export type FeatureDecl = { id: string; label: LocalizedText; since: string };

/** Ce que le coeur passe a read() : un message d'un boitier, sans `<racine>/<boitier>/`. */
export type FamilyMessage = { box: string; path: string; payload: string; retained: boolean };

/** Ce que read() rend : des FAITS, que le coeur verifie avant de les appliquer. */
export const FACT = { presence: "presence", device: "device", state: "state", box: "box", event: "event", gone: "gone", file: "file", list: "list", listRefused: "listRefused" } as const;
export type FactKind = (typeof FACT)[keyof typeof FACT];
export const EVENT_LEVEL = { info: "info", alert: "alert" } as const;
export type EventLevel = (typeof EVENT_LEVEL)[keyof typeof EVENT_LEVEL];

export type ControlValue = number | boolean | string;
export type Fact =
  // disabled : hors ligne PARCE QUE le boitier a coupe lui-meme sa liaison au portail (et l'a annonce
  // avant de partir) ; le portail dit « cloud desactive sur le boitier », pas une panne
  // forgotten : le boitier a ete OUBLIE sur lui-meme (certificat efface, il ne reviendra pas sous cette
  // identite) ; le portail le retire du compte au lieu de le garder grise
  | { fact: typeof FACT.presence; online: boolean; disabled?: boolean; forgotten?: boolean }
  // appareil vu : son type (un `kinds`), son nom, et les controles masques sur CET appareil (ex. la
  // position d'un volet qui ne la donne pas)
  // uid : identifiant STABLE de l'appareil, que le boitier garde quand il le RENOMME (son `device`, lui,
  // change alors). Le portail s'en sert pour reconnaitre l'appareil hors de lui (assistant vocal,
  // reglages gardes par appareil) : sans uid, `device` en tient lieu et un renommage fait un autre appareil.
  // Pour un appareil deja connu sans uid, annoncer SON `device` du moment : son identite ne change pas.
  | { fact: typeof FACT.device; device: string; kind: string; uid?: string; name?: string; hidden?: readonly string[];
      // valeurs actuelles de ses reglages (par cle de champ), telles que le boitier les publie
      settings?: Readonly<Record<string, SettingValue>>;
      // rang d'affichage parmi les appareils du boitier (1 = premier) : le portail classe les cartes ainsi ;
      // sans rang, a la suite, dans l'ordre des types de la famille (`kinds`), puis par nom
      rank?: number }
  | { fact: typeof FACT.state; device: string; control: string; value: ControlValue }
  // board : la carte pour laquelle le firmware a ete construit (ex. isno-super), DECLAREE par lui, donc
  // une information de support, pas une preuve d'origine (n'importe qui peut flasher n'importe quelle image)
  | { fact: typeof FACT.box; firmware?: string; latest?: string; board?: string; health?: BoxHealth; network?: BoxNetwork;
      // version installee encore en essai (pas validee) ; version precedente gardee par le boitier
      trial?: boolean; previous?: string;
      // installation du firmware en cours sur le boitier (lancee du portail, de HA ou du boitier) ;
      // inProgress faux : aucune, le portail revient a l'etat normal
      update?: UpdateProgress;
      // actions du boitier entier (boxControls) possibles maintenant, par identifiant ; un fait partiel
      // ne touche que celles qu'il nomme
      actions?: Readonly<Record<string, boolean>>;
      // fonctions declarees (features) que CE boitier gere, ou non, d'apres sa version ; comme `actions`,
      // un fait partiel ne touche que celles qu'il nomme. Tant qu'il n'a rien dit d'une fonction, le
      // portail fait comme avant (rien ne la bloque).
      features?: Readonly<Record<string, boolean>> }
  | { fact: typeof FACT.event; level: EventLevel; code: string; text: LocalizedText; device?: string }
  // appareil retire du boitier (supprime, ignore) : sa carte disparait
  | { fact: typeof FACT.gone; device: string }
  // reponse du boitier a une demande de fichier (boxFiles, requestFile) : remise a la requete qui
  // l'attend, JAMAIS gardee par le portail ; refusee si elle arrive en message retenu (elle resterait
  // sur le broker)
  | { fact: typeof FACT.file; file: string; content: string }
  // liste du boitier (un `boxLists`), telle qu'il la garde : `items` la liste ENTIERE (verifiee contre le
  // schema ; un element hors schema fait refuser tout le fait, la renvoyer amputee effacerait ce qu'on n'a
  // pas su lire). `options` : celles des choix sans options fixes, par cle de champ (ex. les appareils du
  // boitier) ; une cle absente garde ses options. Un fait peut ne porter que les options.
  | { fact: typeof FACT.list; list: string; items?: readonly ListItem[]; options?: Readonly<Record<string, readonly ListChoiceOption[]>> }
  // le boitier a REFUSE la derniere liste envoyee (writeList), et dit pourquoi ; rien n'a change chez lui.
  // Remis a l'envoi qui attend, jamais garde ; refuse s'il arrive en message retenu (il y resterait).
  | { fact: typeof FACT.listRefused; list: string; reason: LocalizedText };

/** Sante d'un boitier, en lecture : ce qu'il publie de lui-meme (battement, etat systeme). Chaque champ
 *  est facultatif ; un fait n'en porte que ceux qu'il connait, les autres gardent leur valeur. */
/** Plus haut avancement d'une installation : l'image est entierement ecrite. */
export const UPDATE_PERCENT_MAX = 100;
/** Installation du firmware sur le boitier : en cours ou non, et son avancement (0..UPDATE_PERCENT_MAX)
 *  quand le boitier le connait. */
export type UpdateProgress = { inProgress: boolean; percent?: number };
export type BoxHealth = { rssiDbm?: number; uptimeS?: number; freeHeap?: number; minFreeHeap?: number; lastReset?: LocalizedText };
/** Reseau d'un boitier, pour information seulement (on ne coupe pas a distance le lien qui le relie) :
 *  le Wi-Fi rejoint, son adresse, le broker local (sans identifiants). */
export type BoxNetwork = { ssid?: string; ip?: string; broker?: string };

/** Action sur le boitier ENTIER (installer une mise a jour, revenir a la version precedente...). Le
 *  portail la montre seulement quand le boitier la dit possible (fait boitier, actions), et demande
 *  confirmation quand `confirm` est donne. */
export type BoxControlDecl = { id: string; label: LocalizedText; confirm?: LocalizedText;
  /** l'action INSTALLE la derniere version du firmware : le portail la propose aussi la ou une fonction
   *  manque au boitier (une liste qui exige une version plus recente). Une seule par famille. */
  update?: true };

/** Fichier qu'un boitier peut rendre a la demande (ex. sa sauvegarde) : le portail le demande quand
 *  l'utilisateur clique, attend la reponse du boitier et la remet au navigateur, sans en garder de
 *  copie. `type` fixe l'extension et le type du fichier telecharge. */
export const BOX_FILE_TYPE = { json: "json" } as const;
export type BoxFileType = (typeof BOX_FILE_TYPE)[keyof typeof BOX_FILE_TYPE];
export type BoxFileDecl = { id: string; label: LocalizedText; type: BoxFileType };

/** Cible d'une commande : un appareil d'un boitier, ou le boitier entier (mise a jour du firmware). */
export type CommandTarget = { box: string; device?: string };
/** Ce que command() rend : le coeur le publie sous `<racine>/<boitier>/<path>`, apres verification. */
export type FamilyCommand = { path: string; payload: string; retain?: boolean };

/** Une famille, telle que son plugin la declare (api.registerDeviceFamily). */
export type FamilyDecl = {
  id: string;            // = le champ `firmware` des boitiers de la famille, declare a l'enrolement
  label: LocalizedText;
  icon: Icon;
  contract: typeof FAMILY_CONTRACT;
  topicRoot: string;     // racine de ses topics : abonnement `<racine>/+/#`, ACL `<racine>/%u/#`
  kinds: readonly KindDecl[];
  /** Appareils que porte UN boitier (types montres sur l'accueil, pas ceux de sa page), comme son firmware les
   *  borne. Au-dela, l'appareil annonce est refuse. Absent : la borne du coeur (BOX_DEVICES_CAP). */
  devicesMax?: number;
  boxControls?: readonly BoxControlDecl[];
  /** Fichiers que ses boitiers rendent a la demande ; requestFile() dit comment les demander. */
  boxFiles?: readonly BoxFileDecl[];
  /** Listes que ses boitiers gardent (programmes horaires...) ; writeList() dit comment les envoyer. */
  boxLists?: readonly BoxListDecl[];
  /** Fonctions de son firmware et la version qui les apporte ; une liste peut en exiger une (requires). */
  features?: readonly FeatureDecl[];
  read(msg: FamilyMessage): readonly Fact[];
  command(target: CommandTarget, control: string, value: ControlValue | null): FamilyCommand | null;
  /** Deplacer un appareil au rang donne (1 = premier) parmi ceux de son boitier, qui decale les autres.
   *  Present = les cartes du boitier se reorganisent en les glissant. */
  reorder?(target: Required<CommandTarget>, rank: number): FamilyCommand | null;
  /** Reglages d'un appareil (deja verifies contre les champs de son type) -> message au boitier. */
  configure?(target: Required<CommandTarget>, values: Readonly<Record<string, SettingValue>>): FamilyCommand | null;
  /** Liste ENTIERE d'un `boxLists`, modifiee par l'utilisateur et deja verifiee par le coeur contre son
   *  schema (types, bornes, nombre d'elements, options connues, champs masques absents) -> message au
   *  boitier, jamais retenu. Sa reponse revient par read() : fait `list` (enregistree) ou `listRefused`. */
  writeList?(target: { box: string }, list: string, items: readonly ListItem[]): FamilyCommand | null;
  /** Demande d'un fichier (un `boxFiles`) au boitier -> message ; sa reponse revient par read(), fait `file`. */
  requestFile?(target: { box: string }, file: string): FamilyCommand | null;
  /** Le boitier a ete retire de son compte sur le portail -> ordre de s'oublier (effacer son certificat,
   *  couper le cloud). RETENU : un boitier hors ligne au moment du retrait le recoit a sa reconnexion, et
   *  l'efface en l'executant. Absent = le boitier n'est pas prevenu (il reste connecte, sans compte). */
  unpair?(target: { box: string }): FamilyCommand | null;
  /** Nom donne au boitier sur le portail (a l'appairage, a chaque renommage) -> message, RETENU : le
   *  boitier l'affiche pour qu'on reconnaisse lequel c'est. Absent = le boitier ne connait que son id. */
  boxName?(target: { box: string }, name: string): FamilyCommand | null;
};
