// i18n de l'app cloud, meme schema que le site isno.fr : FR par defaut a la racine, EN sous /en/ avec
// slugs traduits. STRINGS typees `satisfies Record<Lang, S>` => le compilateur exige les memes cles en
// FR et EN (comme LAYOUT_STRINGS du site). Les libelles de commande sont localises PAR TYPE cote app :
// l'appareil declare le type et l'action canonique (UP/STOP/DOWN), l'app ne traduit que l'etiquette.
// Vocabulaire : « appareil » = la carte OpenProfalux (ce qu'on ajoute, nomme, configure). Un appareil
// contient ses volets/portails.
import type { PluginCategory, Icon } from '@opencloudapp/core/plugin-contract.js';
import type { PluginGroup } from '#lib/plugins-view.ts';
import type { HardwareStatus } from '@opencloudapp/core/plugins/external-auth.js';

import { preferredLang } from '@opencloudapp/core/browser-lang.js';

export const LANG = { fr: 'fr', en: 'en' } as const;
export type Lang = (typeof LANG)[keyof typeof LANG];
export const otherLang = (l: Lang): Lang => (l === LANG.fr ? LANG.en : LANG.fr);
/** Langue d'une page d'apres son chemin : anglais sous /en, francais ailleurs. */
export const langOfPath = (path: string): Lang => (path === '/en' || path.startsWith('/en/') ? LANG.en : LANG.fr);
/** Langue d'un visiteur dont le navigateur ne demande aucune langue du portail (italien, allemand...). */
export const FOREIGN_LANG: Lang = LANG.en;

/**
 * Pages atteintes de l'exterieur sans langue dans leur chemin : elles parlent la langue du navigateur.
 * Le consentement Google Home est ouvert par l'app Google Home, qui ne dit pas quelle langue le
 * visiteur a choisie ici.
 */
export const BROWSER_LANG_PATHS: ReadonlySet<string> = new Set(['/google/authorize']);

/** La premiere langue du navigateur que le portail parle, par ordre de preference (`q`), sinon FOREIGN_LANG. */
export const langOfAcceptLanguage = (header: string | null): Lang => preferredLang(header, Object.values(LANG)) ?? FOREIGN_LANG;

/** Langue d'une requete : celle de son chemin, ou celle du navigateur pour les pages sans langue. */
export const langOfRequest = (path: string, acceptLanguage: string | null): Lang =>
  BROWSER_LANG_PATHS.has(path) ? langOfAcceptLanguage(acceptLanguage) : langOfPath(path);

/**
 * Parametres de la page de connexion. `back` : le chemin du portail ou revenir une fois connecte (la
 * liaison Google Home en cours). `any_lang` : le visiteur n'a choisi aucune langue ici, le site de
 * connexion prend celle de son navigateur (il en parle plus que le portail : de, it...).
 */
export const LOGIN_PARAM = { back: 'back', anyLang: 'any_lang' } as const;

/** Forme des textes : chaque cle existe dans les deux langues (verifie par `satisfies`). */
interface S {
  // chrome
  brandAria: string; themeToggle: string; menu: string; navMore: string; navMain: string; langSwitch: string; langName: string;
  nav: { appareils: string; ajouter: string; compte: string };
  footSponsor: string;
  // vue appareils (accueil)
  appareilsTitle: string; noCovers: string;
  leadAppareils: (n: number) => string;
  // carte volet/portail
  details: string; dragHandle: string; reorderError: string; rename: string; typeWord: string; positional: string; impulsional: string;
  unknownDevice: string; unknownDeclared: (type: string) => string; unknownNoType: string;
  lastSeen: (when: string) => string; lastSeenLabel: string;
  posWord: string; posState: (closure: number) => string; posUnknown: string; unknownValue: string; on: string; off: string; radioState: (dbm: number) => string; offline: string; offlineSuffix: string; nameLabel: string;
  // etat appareil
  online: string; offlineShort: string;
  /** etat d'une carte en un mot : en ligne, cloud coupe sur la carte, ou hors ligne (panne) */
  presence: (online: boolean, cloudDisabled: boolean) => string;
  // version non officielle (official-versions.ts)
  unofficialTitle: string; unofficialText: (version: string, day: string) => string; unofficialRefused: (version: string, day: string) => string; unofficialKeeps: string; suspendedTitle: string; suspendedText: (when: string) => string; suspendedTag: string; unofficialInstall: string; unofficialContribute: string;
  cloudMode: string; cloudModeValue: (online: boolean, cloudDisabled: boolean) => string; updAvail: string; configure: string; devicesWord: string;
  // page appareil (configuration)
  backBoxes: string; leadBoitier: (id: string, count: number, uptime?: string) => string;
  tabConfig: string; tabManage: string; tabDevices: string; tabDevicesHint: string; editOpen: string; editClose: string; noDeviceToSet: string;
  availability: string; readonly: string; editable: string; state: string; since: string;
  onTrial: string; previousVersion: string; confirmAction: string; actionError: string; actionSent: string;
  wifiSignal: string; wifiNetwork: string; ipAddress: string; localBroker: string; memory: string; memoryValue: (free: number, min: number) => string; lastReset: string; uptimeValue: (s: number) => string; radios: string; firmware: string; upToDate: string; updateAvailable: string; installing: (percent: number | null) => string;
  boxFiles: string; boxFilesNote: string; fileWaiting: string; fileDone: string; fileError: string;
  // listes du boitier (editeur generique, schema declare par sa famille)
  listSend: string; listRevert: string; listDirty: string; listClean: string; listSending: string; listSaved: string;
  listRefusedTitle: string; listRefusedNote: string; listNoAnswer: string; listSendError: string; listInvalid: (why: string) => string;
  featureMissingTitle: string; featureMissing: (since: string, firmware: string | null) => string;
  listOfflineTitle: string; listOfflineNote: string; listBusy: string; listNotLoaded: string; listEmpty: string; listPaused: string; listActive: string;
  listDuplicate: string; listRemove: string; listFull: (max: number) => string;
  weekdayShort: readonly string[]; weekdayLong: readonly string[]; weekdaysWeek: string; weekdaysWeekend: string; weekdaysAll: string;
  boxName: string; boxNameHint: string; deleteTitle: string; deleteNote: string; deleteBtn: string;
  confirmDelete: (name: string) => string; yesDelete: string; cancel: string; renameError: string; deleteError: string; nameTaken: (name: string) => string;
  // vue ajouter
  addTitle: string; addLead: string; getCodeTitle: string; getCodeNote: string; getCodeBtn: string;
  pairCode: (code: string) => string; errPrefix: (e: string) => string; netErr: string; howTitle: string; howText: string;
  // vue compte
  accountTitle: string; accountLead: string; identity: string;
  boxesWord: string;
  logoutTitle: string; logoutNote: string; logoutBtn: string;
  // connexion
  signInTitle: string; signInUser: string; signInPass: string; signInBtn: string; signInError: string;
  // nav admin (operateur)
  adminNav: { utilisateurs: string; plugins: string; parametres: string };
  // vue utilisateurs (admin)
  usersTitle: string; usersLead: string; userNewTitle: string; userLogin: string; userName: string; userPassword: string; userCap: string;
  userMakeAdmin: string; createUserBtn: string; usersListTitle: string; colLogin: string; colRole: string; colCap: string; colDevices: string;
  fleetAccounts: (n: number) => string; fleetBoxes: (n: number) => string; fleetOnline: string; fleetCloudOff: string; fleetUpdates: string; fleetTrial: string;
  createdOn: (d: string) => string; activeAgo: (r: string) => string; neverActive: string; boxesToggle: (n: number) => string;
  boxPaired: (d: string) => string; boxSeen: (r: string) => string; boxDevices: (n: number) => string; boxFamilyMissing: string;
  boxMinHeap: (ko: number) => string; boxReset: string; boxAlerts: string; boxesReadonly: string;
  backUsers: string; udAccount: string; udEmail: string; udSource: string; udRole: string; ud2fa: string; udLocked: string; udCreated: string; udActive: string;
  udUnknown: string; udYes: string; udNo: string; udBoxes: string; udNoBox: string; udLatest: string; udPaired: string; udLastSeen: string;
  udAppliances: string; udPosition: (p: number) => string; udEvents: string; udNoEvents: string; udPrivacy: string;
  udBoard: string; udBoardHint: string; udHardware: string; udNoHardware: string; udInvoice: (ref: string, date: string) => string;
  hardwareStatus: Record<HardwareStatus, string>;
  roleAdmin: string; roleUser: string; youTag: string; removeUser: string; confirmRemoveUser: (id: string) => string;
  createUserError: string; removeUserError: string; makeAdmin: string; unmakeAdmin: string; roleError: string;
  // liaison d'un appareil (device grant) + onboarding utilisateur
  linkTitle: string; linkLead: string; linkCodeLabel: string; linkCodePh: string; linkContinue: string;
  linkConfirmTitle: string; linkIdWord: string; linkNameLabel: string; linkNamePh: string; linkConfirmBtn: string;
  linkDoneTitle: string; linkDoneNote: string; linkLateNote: string; linkGoDevices: string; linkInvalid: string; linkCapError: (cap: number) => string;
  welcomeTitle: string; welcomeLead: string; welcomeStep1: string; welcomeStep2: string; welcomeStep3: string;
  legacyHint: string; legacyLink: string;
  // vue parametres (admin)
  settingsTitle: string; settingsLead: string; dbKindLabel: string; dbSqlite: string; dbMongoBundled: string; dbMongoExternal: string;
  publicUrlLabel: string; brokerUrlLabel: string;
  pluginsTitle: string; pluginBuiltin: string; pluginExternal: string; noLoginMethod: string;
  // connexion securisee (plugin Comptes locaux)
  loginCaptchaLabel: string;
  forgotLink: string; forgotTitle: string; forgotIntro: string; forgotBtn: string; forgotSent: string; backToLogin: string;
  setPasswordTitle: string; newPassword: string; confirmPassword: string; setPasswordBtn: string; passwordMismatch: string;
  linkExpired: string; askNewLink: string; passwordSetOk: string;
  userPassInviteHint: string; invitedTag: string; resendInviteBtn: string;
  pluginSettings: string; pluginSettingsLead: string; pluginsLead: string;
  pluginCatalog: string; pluginLocal: string; pluginInstall: string; pluginEnable: string; pluginDisable: string; pluginRemove: string;
  pluginsCatalogDown: string; pluginActiveTag: string; secretShow: string; secretHide: string; secretCopy: string; secretCopied: string; pluginCore: string; baseThemeTitle: string; baseThemeDescription: { fr: string; en: string }; pluginCategory: Record<PluginCategory, string>; pluginGroup: Record<PluginGroup, string>; pluginCategoryExclusive: string; pluginCategoryAppearance: string; themeInUse: (name: string) => string; themeUse: string; usersFromSource: string; missingTag: (source: string) => string; missingHint: string; pluginSourcesTab: string; pluginSourcesLead: string; pluginSourcesFaulty: string; imageChoose: string; imageReplace: string; imageRemove: string; imageNone: string; imageRefused: string; colorDefault: string; pluginUpdate: (from: string, to: string) => string;
  pluginSourcesTitle: string; pluginSourceIsno: string; pluginSourceRemove: string; pluginSourceAdd: string; pluginSourceAddBtn: string; pluginSourceWarn: string;
  setupUserAdmin: string; setupUserAdminHint: string; pluginRestarting: string; pluginInstalling: string;
  instanceTitle: string; portalHostLabel: string; portalHostHint: string; portalHostBtn: string; brokerRoReason: string; dbRoReason: string;
  smtpTitle: string; smtpOff: string; smtpIntro: string; smtpHost: string; smtpPort: string; smtpSecurity: string; smtpSecNone: string;
  smtpUser: string; smtpPass: string; smtpPassKept: string; smtpFrom: string; smtpFromName: string; smtpTest: string; smtpTestOk: string; loginCaptchaError: string; loginLocked: string; loginTotpPrompt: string; loginTotpError: string; loginExpired: string; totpCodeLabel: string;
  // double authentification (Compte)
  totpTitle: string; totpIntro: string; totpEnable: string; totpManual: string; totpConfirm: string; totpOnNote: string; totpDisable: string; totpRequiredNotice: string;
  googlePinTitle: string; googlePinIntro: string; googlePinOnNote: string; googlePinOffNote: string; googlePinSave: string; googlePinChange: string; googlePinRemove: string; googlePinInvalid: string;
  googlePinAccountLabel: string; googlePinGatesIntro: string; googlePinOwnNote: string; googlePinDefaultNote: string; googlePinOwnToggle: string; googlePinCodeLabel: string; googlePinCodeHint: string; googlePinKeepHint: string;
  // utilisateurs : etat de securite
  lockedTag: string; unlockBtn: string; totpResetBtn: string;
  // parametres
  generalTitle: string; appNameLabel: string; appNameHint: string; themeLabel: string; themeHint: string; saveBtn: string; savedMsg: string; saveError: string;
}


export const STRINGS = {
  [LANG.fr]: {
    brandAria: 'ISNO Cloud, accueil', themeToggle: 'Basculer le thème clair / sombre', menu: 'Menu', navMore: 'Plus', navMain: 'Navigation principale',
    langSwitch: 'View this page in English', langName: 'FR',
    nav: { appareils: 'appareils', ajouter: 'ajouter', compte: 'compte' },
    footSponsor: 'Sponsorisé par',
    appareilsTitle: 'Mes appareils', noCovers: 'Aucun volet pour cet appareil.',
    leadAppareils: (n) => `${n} appareil${n > 1 ? 's' : ''}`,
    details: 'Détails', dragHandle: 'Glisser pour déplacer', reorderError: 'Déplacement refusé.', rename: 'Renommer', typeWord: 'Type', positional: 'positionnel', impulsional: 'impulsionnel',
    lastSeen: (when: string) => `vu ${when}`, lastSeenLabel: 'Dernière activité',
    unknownDevice: 'Appareil inconnu', unknownDeclared: (type: string) => `Type « ${type} » non géré par ce portail.`, unknownNoType: 'La carte ne déclare aucun type pour cet appareil.',
    posWord: 'Position', posState: (c) => `${c} %`, posUnknown: 'Position inconnue', unknownValue: 'inconnu', on: 'marche', off: 'arrêt', radioState: (d) => `reçu ${d} dBm`, offline: 'hors ligne', offlineSuffix: ' · hors ligne', nameLabel: 'Nom',
    online: 'en ligne', offlineShort: 'hors ligne',
    presence: (on, dis) => (on ? 'en ligne' : dis ? 'cloud désactivé sur la carte' : 'hors ligne'),
    unofficialTitle: 'Version non officielle',
    unofficialText: (v, d) => `Cette carte utilise la version ${v}, qui ne fait pas partie des versions publiées. À partir du ${d}, ce cloud n'acceptera plus que les versions officielles. D'ici là, rien ne change : installez une version officielle, ou proposez vos modifications au projet.`,
    unofficialRefused: (v, d) => `Cette carte utilise la version ${v}, qui ne fait pas partie des versions publiées. Depuis le ${d}, ce cloud n'accepte plus que les versions officielles : ses appareils ne se pilotent plus d'ici. Installez une version officielle et la carte revient toute seule.`,
    suspendedTitle: 'Carte mise en pause', suspendedTag: 'en pause',
    suspendedText: (w) => `Cette carte a envoyé beaucoup trop de messages au cloud. Elle est en pause et sera admise de nouveau ${w}. Vérifiez sa version : une version officielle ne fait pas cela.`,
    unofficialKeeps: "Le pilotage sur place et par Home Assistant continuera de fonctionner, quelle que soit la version.",
    unofficialInstall: 'Installer une version officielle', unofficialContribute: 'Proposer mes modifications',
    cloudMode: 'Mode cloud', cloudModeValue: (on, dis) => (on ? 'activé' : dis ? 'désactivé sur la carte' : 'inconnu (carte injoignable)'), updAvail: 'maj dispo', configure: 'Configurer', devicesWord: 'volets',
    backBoxes: 'Mes appareils',
    leadBoitier: (id, c, up) => `${id} · ${c} volets${up ? ` · actif depuis ${up}` : ''}`,
    tabConfig: 'Configuration', tabManage: 'Gérer', tabDevices: 'Appareils', tabDevicesHint: "Les réglages de chaque appareil de ce boîtier. Le pilotage reste dans Mes appareils.", editOpen: 'Modifier', editClose: 'Fermer', noDeviceToSet: 'Aucun appareil à régler.',
    availability: 'Disponibilité', readonly: 'lecture seule', editable: 'modifiable', state: 'État', since: 'Depuis',
    onTrial: 'en essai (pas encore validée)', previousVersion: 'Version précédente', confirmAction: 'Confirmer', actionError: 'Action impossible.', actionSent: 'Demande envoyée à la carte.',
    wifiSignal: 'Signal Wi-Fi', wifiNetwork: 'Réseau Wi-Fi', ipAddress: 'Adresse IP', localBroker: 'Broker local', memory: 'Mémoire libre', memoryValue: (f, m) => `${Math.round(f / 1024)} Ko (au plus bas ${Math.round(m / 1024)} Ko)`, lastReset: 'Dernier redémarrage', uptimeValue: (x) => x >= 86400 ? `${Math.floor(x / 86400)} j ${Math.floor((x % 86400) / 3600)} h` : `${Math.floor(x / 3600)} h ${Math.floor((x % 3600) / 60)} min`, radios: 'Radios', firmware: 'Firmware', upToDate: 'à jour', updateAvailable: 'mise à jour dispo', installing: (p) => p === null ? 'Installation en cours' : `Installation en cours, ${p} %`,
    boxFiles: 'Sauvegarde',
    boxFilesNote: "La carte envoie le fichier au moment où vous le demandez ; le portail vous le transmet sans en garder de copie. La restauration se fait dans l'interface locale de la carte.",
    fileWaiting: 'Demande à la carte…', fileDone: 'Fichier téléchargé.', fileError: 'La carte n’a pas envoyé le fichier.',
    listSend: 'Envoyer au boîtier', listRevert: 'Annuler les changements', listDirty: 'Modifié, pas encore envoyé.', listClean: 'Telle que le boîtier l’a envoyée.',
    listSending: 'Envoyé, en attente de la réponse du boîtier…', listSaved: 'Enregistré par le boîtier.',
    listRefusedTitle: 'Refusé par le boîtier', listRefusedNote: 'Rien n’a changé sur le boîtier.',
    listNoAnswer: 'Le boîtier n’a pas répondu. La liste affichée reste celle qu’il a envoyée ; vos changements sont gardés ici.',
    listSendError: 'Envoi impossible.', listInvalid: (why) => `Liste refusée par le portail : ${why}.`,
    listBusy: 'Un autre envoi de cette liste attend encore la réponse du boîtier. Réessayez dans un instant.', listOfflineTitle: 'Boîtier hors ligne', listOfflineNote: 'La liste reste lisible telle qu’il l’a envoyée la dernière fois ; la modifier attend son retour.',
    featureMissingTitle: 'Firmware trop ancien',
    featureMissing: (since, fw) => fw === null ? `Cette fonction demande le firmware ${since} ou plus récent.` : `Cette fonction demande le firmware ${since} ou plus récent. Ce boîtier est en ${fw}.`,
    listNotLoaded: 'Le boîtier n’a pas encore envoyé cette liste.', listEmpty: 'La liste est vide.', listPaused: 'en pause', listActive: 'Actif',
    listDuplicate: 'Dupliquer', listRemove: 'Supprimer', listFull: (m) => `${m} au plus`,
    weekdayShort: ['L', 'M', 'M', 'J', 'V', 'S', 'D'], weekdayLong: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
    weekdaysWeek: 'semaine', weekdaysWeekend: 'week-end', weekdaysAll: 'tous les jours',
    boxName: "Nom de l'appareil", boxNameHint: 'Nom affiché (ex. Maison 1, Résidence…)',
    deleteTitle: "Supprimer l'appareil",
    deleteNote: "Retire l'appareil et ses volets de ce compte. Le matériel local et Home Assistant ne sont pas touchés. L'appairage cloud devra être refait.",
    deleteBtn: 'Supprimer de mon compte', confirmDelete: (n) => `Confirmer la suppression de « ${n} » ?`, yesDelete: 'Oui, supprimer', cancel: 'Annuler',
    renameError: 'Le renommage a échoué.', deleteError: 'La suppression a échoué.',
    nameTaken: (name: string) => `Vous avez déjà une carte nommée « ${name} ». Choisissez un autre nom pour les distinguer.`,
    addTitle: 'Ajouter un appareil', addLead: 'Associez un appareil OpenProfalux à votre compte.',
    getCodeTitle: 'Votre carte vous demande un code ?', getCodeNote: "Firmware antérieur : obtenez un code ici, puis saisissez-le dans l'onglet « Cloud » de l'interface de la carte.",
    getCodeBtn: 'Obtenir un code', pairCode: (c) => `Code d’appairage : ${c}`, errPrefix: (e) => `Erreur : ${e}`, netErr: 'Erreur réseau, réessayez.',
    howTitle: 'Comment ça marche',
    howText: "Sur la carte (interface locale, onglet Réseau, section Cloud), lancez l'appairage : elle affiche un QR code et un code court. Scannez le QR avec votre téléphone, ou saisissez le code ci-dessus, puis confirmez. La carte récupère son certificat toute seule et apparaît dans « Appareils ». Le code expire après dix minutes.",
    accountTitle: 'Compte', accountLead: 'Votre compte sur ce portail.', identity: 'Identité',
    boxesWord: 'Appareils',
    logoutTitle: 'Se déconnecter', logoutNote: 'Ferme la session sur cet appareil.', logoutBtn: 'Déconnexion',
    signInTitle: 'Connexion', signInUser: 'E-mail', signInPass: 'Mot de passe', signInBtn: 'Se connecter', signInError: 'Identifiants invalides.',
    adminNav: { utilisateurs: 'utilisateurs', plugins: 'plugins', parametres: 'paramètres' },
    usersTitle: 'Utilisateurs', usersLead: 'Créez et gérez les comptes qui pilotent des appareils sur ce portail.',
    userNewTitle: 'Nouvel utilisateur', userLogin: 'E-mail', userName: 'Nom', userPassword: 'Mot de passe', userCap: "Plafond d'appareils",
    userMakeAdmin: 'Admin (accès Paramètres, Utilisateurs et Plugins)', createUserBtn: 'Créer', usersListTitle: 'Comptes',
    colLogin: 'Compte', colRole: 'Rôle', colCap: 'Plafond', colDevices: 'Appareils',
    fleetAccounts: (n) => (n > 1 ? 'comptes' : 'compte'), fleetBoxes: (n) => (n > 1 ? 'cartes' : 'carte'), fleetOnline: 'en ligne', fleetCloudOff: 'cloud coupé', fleetUpdates: 'mise à jour dispo', fleetTrial: 'en essai',
    createdOn: (d) => `créé le ${d}`, activeAgo: (r) => `actif ${r}`, neverActive: 'jamais actif depuis le suivi', boxesToggle: (n) => (n > 1 ? `${n} cartes` : `${n} carte`),
    boxPaired: (d) => `appairé le ${d}`, boxSeen: (r) => `vu ${r}`, boxDevices: (n) => (n > 1 ? `${n} appareils` : `${n} appareil`), boxFamilyMissing: 'famille non installée',
    boxMinHeap: (ko) => `mémoire au plus bas ${ko} Ko`, boxReset: 'Dernier redémarrage', boxAlerts: 'Alertes récentes',
    boxesReadonly: 'Lecture seule : l’opérateur voit les cartes des comptes, il ne les commande pas.',
    backUsers: 'Utilisateurs', udAccount: 'Compte', udEmail: 'E-mail', udSource: 'Origine', udRole: 'Rôle', ud2fa: 'Double authentification', udLocked: 'Bloqué', udCreated: 'Créé le', udActive: 'Dernière activité',
    udUnknown: 'inconnu (avant le suivi)', udYes: 'oui', udNo: 'non', udBoxes: 'Cartes', udNoBox: 'Aucune carte appairée.', udLatest: 'Dernière version publiée', udPaired: 'Appairé le', udLastSeen: 'Dernière activité de la carte',
    udAppliances: 'Appareils de la carte', udPosition: (p) => `fermé à ${p} %`, udEvents: 'Événements récents', udNoEvents: 'Aucun événement depuis le dernier démarrage du portail.',
    udBoard: 'Carte', udBoardHint: 'déclarée par le firmware, non vérifiée', udHardware: 'Matériel acheté', udNoHardware: 'Aucun achat de carte connu de la boutique.',
    udInvoice: (r, d) => `facture ${r} du ${d}`,
    hardwareStatus: { preorder: 'précommande', processing: 'en préparation', shipped: 'expédiée', delivered: 'livrée' },
    udPrivacy: 'Fiche en lecture seule, pour le support. Volontairement absents : sauvegarde et trames des télécommandes, nom du réseau Wi-Fi, identifiants des télécommandes. Chaque consultation est inscrite au journal du portail.',
    roleAdmin: 'admin', roleUser: 'utilisateur', youTag: 'vous', removeUser: 'Supprimer',
    confirmRemoveUser: (id) => `Supprimer le compte « ${id} » et ses appareils ?`,
    createUserError: 'Création impossible (e-mail déjà utilisé ou champ invalide).', removeUserError: 'Suppression impossible.',
    makeAdmin: 'Rendre admin', unmakeAdmin: 'Retirer admin', roleError: 'Changement de rôle impossible.',
    linkTitle: 'Lier un appareil', linkLead: 'Saisissez le code affiché par votre carte, ou scannez son QR code.',
    linkCodeLabel: 'Code affiché par la carte', linkCodePh: 'XXXX-XXXX', linkContinue: 'Continuer',
    linkConfirmTitle: 'Ajouter cet appareil à votre compte ?', linkIdWord: 'Identifiant',
    linkNameLabel: 'Nom (facultatif)', linkNamePh: 'Maison, Résidence…', linkConfirmBtn: 'Confirmer',
    linkDoneTitle: 'Appareil lié', linkDoneNote: 'Votre carte se connecte… vous arrivez sur vos appareils dès qu\'elle est là.',
    linkLateNote: 'La carte n\'est pas encore connectée. Vérifiez qu\'elle est allumée et sur votre Wi-Fi : elle apparaîtra dans vos appareils dès qu\'elle se connecte.',
    linkGoDevices: 'Voir mes appareils',
    linkInvalid: "Code inconnu ou expiré. Relancez l'appairage sur la carte pour obtenir un nouveau code.",
    linkCapError: (cap) => `Plafond atteint (${cap} appareils). Supprimez un appareil pour en ajouter un autre.`,
    welcomeTitle: 'Bienvenue', welcomeLead: 'Ajoutez votre premier appareil en trois étapes.',
    welcomeStep1: 'Branchez votre carte OpenProfalux et connectez-la à votre Wi-Fi.',
    welcomeStep2: "Ouvrez son interface sur votre réseau, onglet Réseau, section Cloud, et lancez l'appairage : il affiche un QR code.",
    welcomeStep3: 'Scannez ce QR code avec votre téléphone, ou saisissez le code ci-dessous.',
    legacyHint: 'Votre carte vous demande un code ?', legacyLink: 'Obtenez-en un ici',
    settingsTitle: 'Paramètres', settingsLead: "Configuration de l'instance, définie à l'installation.",
    dbKindLabel: 'Base de données', dbSqlite: 'SQLite (embarqué)', dbMongoBundled: 'MongoDB (fourni)', dbMongoExternal: 'MongoDB (externe)',
    publicUrlLabel: 'URL publique du portail', brokerUrlLabel: 'URL publique du broker MQTT',
    pluginsTitle: 'Plugins', pluginBuiltin: 'intégré', pluginExternal: 'externe',
    noLoginMethod: "Aucun mode de connexion n'est installé sur ce portail (plugin manquant).",
    loginCaptchaLabel: 'Recopiez le code',
    forgotLink: 'Mot de passe oublié ?', forgotTitle: 'Mot de passe oublié', forgotIntro: 'Indiquez votre e-mail : si un compte y est rattaché, vous recevrez un lien pour choisir un nouveau mot de passe.',
    forgotBtn: 'Envoyer le lien', forgotSent: 'Si un compte existe pour cette adresse, un e-mail vient de partir. Pensez à regarder les indésirables.', backToLogin: 'Retour à la connexion',
    setPasswordTitle: 'Choisir un mot de passe', newPassword: 'Nouveau mot de passe', confirmPassword: 'Confirmez le mot de passe', setPasswordBtn: 'Enregistrer',
    passwordMismatch: 'Les deux mots de passe ne correspondent pas.', linkExpired: 'Ce lien a expiré ou a déjà servi.', askNewLink: 'Demander un nouveau lien',
    passwordSetOk: 'Mot de passe enregistré. Vous pouvez vous connecter.',
    userPassInviteHint: "Laissez vide pour envoyer une invitation par e-mail : l'utilisateur choisira son mot de passe.", invitedTag: 'invité', resendInviteBtn: "Renvoyer l'invitation",
    pluginSettings: 'Réglages', pluginSettingsLead: 'Réglages de ce plugin.',
    pluginsLead: 'Ce que le portail sait faire en plus de son cœur. Activer ou retirer un plugin redémarre le portail (quelques secondes).', pluginCatalog: 'catalogue ISNO', pluginLocal: 'cette instance', pluginInstall: 'Installer', pluginEnable: 'Activer',
    pluginDisable: 'Désactiver', pluginRemove: 'Désinstaller',
    pluginsCatalogDown: 'Catalogue indisponible', pluginActiveTag: 'actif', secretShow: 'Afficher', secretHide: 'Masquer', secretCopy: 'Copier', secretCopied: 'Copié', pluginCore: 'cœur', baseThemeTitle: 'Thème ISNO', baseThemeDescription: { fr: 'L\'identité ISNO, sombre par défaut, claire au choix. Thème de base du portail, intégré au cœur : il est toujours là.', en: 'The ISNO identity, dark by default, light on demand. The portal\'s base theme, part of the core: always there.' }, pluginCategory: { login: 'Connexion', appearance: 'Apparence', devices: 'Appareils', app: 'Application', other: 'Autres' }, pluginGroup: { active: 'En service', available: 'À ajouter' }, pluginCategoryExclusive: 'Un seul mode de connexion à la fois : en activer un désactive l\'autre. Les comptes existants restent. L\'admin garde toujours sa connexion de secours.', pluginCategoryAppearance: 'Un seul thème en cours pour tout le portail. Le pied « Sponsorisé par » ne change pas.', themeInUse: (name: string) => `thème en cours : ${name}`, themeUse: 'Utiliser', usersFromSource: 'Les comptes viennent du site de connexion : ils se créent là-bas, et apparaissent ici tout seuls. Ici, vous réglez leur rôle et leur nombre d\'appareils.', missingTag: (source: string) => `absent de ${source}`, missingHint: 'Ce site ne liste plus ce compte. Il est gardé (il peut avoir des cartes) : à vous de le supprimer.', pluginSourcesTab: 'Sources', pluginSourcesLead: 'D\'où viennent les plugins proposés : le catalogue ISNO, et les catalogues que vous ajoutez.', pluginSourcesFaulty: 'Une source ne se lit pas', imageChoose: 'Choisir une image', imageReplace: 'Remplacer', imageRemove: 'Retirer', imageNone: 'Aucune : celle du thème ISNO', imageRefused: 'Image refusée : PNG, WebP ou SVG, 100 Ko au plus.', colorDefault: 'Couleur ISNO', pluginUpdate: (from: string, to: string) => `Mettre à jour (${from} → ${to})`,
    pluginSourcesTitle: 'Sources du catalogue', pluginSourceIsno: 'Livré avec cette version du portail, toujours présent.',
    pluginSourceRemove: 'Retirer', pluginSourceAdd: 'Ajouter une source (adresse https d\'un catalogue)', pluginSourceAddBtn: 'Ajouter',
    pluginSourceWarn: "Un plugin s'exécute dans le portail : n'ajoutez que des sources dont vous connaissez l'auteur. Une source ne peut pas remplacer un plugin ISNO.",
    setupUserAdmin: 'Gestion des comptes utilisateurs',
    setupUserAdminHint: "Plusieurs comptes, écran Utilisateurs, invitations et règles de sécurité. Décochée : un compte unique, le vôtre. Elle s'ajoute ou se retire ensuite dans Plugins.",
    pluginRestarting: 'Redémarrage du portail…', pluginInstalling: 'Installation…',
    instanceTitle: 'Instance', portalHostLabel: 'Adresse du portail',
    portalHostHint: "Sert au QR d'enrôlement et aux liens des e-mails. Vérifiée avant d'être enregistrée : elle doit mener à ce portail.",
    portalHostBtn: 'Vérifier et enregistrer',
    brokerRoReason: "Inscrite dans chaque appareil lié : la changer couperait les appareils déjà enrôlés.",
    dbRoReason: 'La changer suppose de migrer les comptes et les appareils vers une autre base.',
    smtpTitle: 'Messagerie (SMTP)', smtpOff: 'non configurée', smtpIntro: 'Sert aux invitations et au mot de passe oublié. Serveur vide : pas de messagerie, et ces fonctions restent masquées.',
    smtpHost: 'Serveur', smtpPort: 'Port', smtpSecurity: 'Sécurité', smtpSecNone: 'Aucune', smtpUser: 'Identifiant', smtpPass: 'Mot de passe', smtpPassKept: 'inchangé',
    smtpFrom: 'Adresse d’expédition', smtpFromName: 'Nom d’expéditeur', smtpTest: "Envoyer un test", smtpTestOk: 'E-mail de test envoyé à', loginCaptchaError: 'Code de vérification incorrect.',
    loginLocked: 'Compte temporairement bloqué après trop de tentatives. Réessayez plus tard, ou demandez à un admin de le débloquer.',
    loginTotpPrompt: "Saisissez le code à 6 chiffres de votre appli d'authentification.", loginTotpError: 'Code incorrect.',
    loginExpired: 'Délai dépassé : reconnectez-vous.', totpCodeLabel: 'Code',
    totpTitle: 'Double authentification', totpIntro: "Protégez votre compte avec un code à 6 chiffres d'une appli d'authentification (Aegis, Google Authenticator, 2FAS…).",
    totpEnable: 'Activer', totpManual: 'Scannez le QR code avec votre appli, ou saisissez cette clé :', totpConfirm: 'Confirmer',
    totpOnNote: 'Double authentification activée.', totpDisable: 'Désactiver (code requis)',
    totpRequiredNotice: 'Ce portail exige la double authentification pour votre compte : activez-la pour continuer.',
    googlePinTitle: 'Code Google Home', googlePinIntro: "Google exige un code pour commander un portail depuis Google Home ou l'Assistant. Choisissez le vôtre (4 à 8 chiffres) : il vous sera demandé à chaque commande du portail. Les volets n'en demandent pas.",
    googlePinOnNote: 'Code choisi.', googlePinOffNote: "Aucun code de compte : Google ne peut commander que les portails qui ont leur propre code.",
    googlePinSave: 'Enregistrer', googlePinChange: 'Changer le code', googlePinRemove: 'Retirer', googlePinInvalid: 'Le code doit compter de 4 à 8 chiffres.',
    googlePinAccountLabel: 'Code du compte', googlePinGatesIntro: "Un portail peut avoir son propre code, qui remplace alors le code du compte pour lui seul : il se règle sur la page du boîtier, onglet Appareils (bouton Modifier du portail). Sans code propre, le portail s'ouvre avec le code du compte.",
    googlePinOwnNote: 'code propre à ce portail', googlePinDefaultNote: 'pas de code propre : code du compte',
    googlePinOwnToggle: 'Code Google Home propre à cet appareil', googlePinCodeLabel: 'Code', googlePinCodeHint: '4 à 8 chiffres. Sans code propre, Google demande le code du compte.', googlePinKeepHint: '4 à 8 chiffres. Laissez vide pour garder le code actuel.',
    lockedTag: 'bloqué', unlockBtn: 'Débloquer', totpResetBtn: 'Réinitialiser la 2FA',
    generalTitle: 'Général', themeLabel: 'Thème', themeHint: 'Couleurs, polices et logo du portail, apportés par les plugins de thème. Le pied de page reste celui d’origine.', appNameLabel: 'Nom du portail', appNameHint: 'Affiché dans la barre et le titre des onglets. Vide : la marque par défaut.',
    saveBtn: 'Enregistrer', savedMsg: 'Enregistré.', saveError: 'Enregistrement impossible.',
  },
  [LANG.en]: {
    brandAria: 'ISNO Cloud, home', themeToggle: 'Toggle light / dark theme', menu: 'Menu', navMore: 'More', navMain: 'Main navigation',
    langSwitch: 'Voir cette page en français', langName: 'EN',
    nav: { appareils: 'devices', ajouter: 'add', compte: 'account' },
    footSponsor: 'Sponsored by',
    appareilsTitle: 'My devices', noCovers: 'No shutter on this device.',
    leadAppareils: (n) => `${n} device${n === 1 ? '' : 's'}`,
    details: 'Details', dragHandle: 'Drag to move', reorderError: 'Move refused.', rename: 'Rename', typeWord: 'Type', positional: 'positional', impulsional: 'pulsed',
    lastSeen: (when: string) => `seen ${when}`, lastSeenLabel: 'Last activity',
    unknownDevice: 'Unknown device', unknownDeclared: (type: string) => `Type "${type}" is not supported by this portal.`, unknownNoType: 'The box declares no type for this device.',
    posWord: 'Position', posState: (c) => `${c} %`, posUnknown: 'Unknown position', unknownValue: 'unknown', on: 'on', off: 'off', radioState: (d) => `received ${d} dBm`, offline: 'offline', offlineSuffix: ' · offline', nameLabel: 'Name',
    online: 'online', offlineShort: 'offline',
    presence: (on, dis) => (on ? 'online' : dis ? 'cloud turned off on the box' : 'offline'),
    unofficialTitle: 'Unofficial version',
    unofficialText: (v, d) => `This box runs version ${v}, which is not one of the published versions. From ${d}, this cloud will only accept official versions. Until then nothing changes: install an official version, or propose your changes to the project.`,
    unofficialRefused: (v, d) => `This box runs version ${v}, which is not one of the published versions. Since ${d}, this cloud only accepts official versions: its devices can no longer be controlled from here. Install an official version and the box comes back on its own.`,
    suspendedTitle: 'Box paused', suspendedTag: 'paused',
    suspendedText: (w) => `This box sent far too many messages to the cloud. It is paused and will be accepted again ${w}. Check its version: an official one does not do this.`,
    unofficialKeeps: 'Local control and Home Assistant will keep working, whatever the version.',
    unofficialInstall: 'Install an official version', unofficialContribute: 'Propose my changes',
    cloudMode: 'Cloud mode', cloudModeValue: (on, dis) => (on ? 'on' : dis ? 'turned off on the box' : 'unknown (box unreachable)'), updAvail: 'update', configure: 'Configure', devicesWord: 'shutters',
    backBoxes: 'My devices',
    leadBoitier: (id, c, up) => `${id} · ${c} shutters${up ? ` · up for ${up}` : ''}`,
    tabConfig: 'Configuration', tabManage: 'Manage', tabDevices: 'Devices', tabDevicesHint: 'The settings of each device of this box. Controls stay in My devices.', editOpen: 'Edit', editClose: 'Close', noDeviceToSet: 'No device to set up.',
    availability: 'Availability', readonly: 'read only', editable: 'editable', state: 'State', since: 'Up for',
    onTrial: 'on trial (not yet validated)', previousVersion: 'Previous version', confirmAction: 'Confirm', actionError: 'Action failed.', actionSent: 'Request sent to the box.',
    wifiSignal: 'Wi-Fi signal', wifiNetwork: 'Wi-Fi network', ipAddress: 'IP address', localBroker: 'Local broker', memory: 'Free memory', memoryValue: (f, m) => `${Math.round(f / 1024)} KB (lowest ${Math.round(m / 1024)} KB)`, lastReset: 'Last restart', uptimeValue: (x) => x >= 86400 ? `${Math.floor(x / 86400)} d ${Math.floor((x % 86400) / 3600)} h` : `${Math.floor(x / 3600)} h ${Math.floor((x % 3600) / 60)} min`, radios: 'Radios', firmware: 'Firmware', upToDate: 'up to date', updateAvailable: 'update available', installing: (p) => p === null ? 'Installing' : `Installing, ${p}%`,
    boxFiles: 'Backup',
    boxFilesNote: 'The box sends the file when you ask for it; the portal passes it on without keeping a copy. Restoring is done in the box’s local interface.',
    fileWaiting: 'Asking the box…', fileDone: 'File downloaded.', fileError: 'The box did not send the file.',
    listSend: 'Send to the box', listRevert: 'Discard changes', listDirty: 'Changed, not sent yet.', listClean: 'As the box sent it.',
    listSending: 'Sent, waiting for the box to answer…', listSaved: 'Saved by the box.',
    listRefusedTitle: 'Refused by the box', listRefusedNote: 'Nothing changed on the box.',
    listNoAnswer: 'The box did not answer. The list shown is still the one it sent; your changes are kept here.',
    listSendError: 'Could not send.', listInvalid: (why) => `List refused by the portal: ${why}.`,
    listBusy: 'Another send of this list is still waiting for the box to answer. Try again in a moment.', listOfflineTitle: 'Box offline', listOfflineNote: 'The list stays readable as the box last sent it; editing waits for it to come back.',
    featureMissingTitle: 'Firmware too old',
    featureMissing: (since, fw) => fw === null ? `This feature needs firmware ${since} or later.` : `This feature needs firmware ${since} or later. This box runs ${fw}.`,
    listNotLoaded: 'The box has not sent this list yet.', listEmpty: 'The list is empty.', listPaused: 'paused', listActive: 'Active',
    listDuplicate: 'Duplicate', listRemove: 'Remove', listFull: (m) => `${m} at most`,
    weekdayShort: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], weekdayLong: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    weekdaysWeek: 'weekdays', weekdaysWeekend: 'weekend', weekdaysAll: 'every day',
    boxName: 'Device name', boxNameHint: 'Display name (e.g. Home 1, Seaside…)',
    deleteTitle: 'Delete the device',
    deleteNote: 'Removes the device and its shutters from this account. Local hardware and Home Assistant are untouched. Cloud pairing will need to be redone.',
    deleteBtn: 'Remove from my account', confirmDelete: (n) => `Confirm deletion of “${n}”?`, yesDelete: 'Yes, delete', cancel: 'Cancel',
    renameError: 'Rename failed.', deleteError: 'Delete failed.',
    nameTaken: (name: string) => `You already have a box named “${name}”. Pick another name to tell them apart.`,
    addTitle: 'Add a device', addLead: 'Link an OpenProfalux device to your account.',
    getCodeTitle: 'Your device asks you for a code?', getCodeNote: 'Older firmware: get a code here, then enter it in the “Cloud” tab of the device interface.',
    getCodeBtn: 'Get a code', pairCode: (c) => `Pairing code: ${c}`, errPrefix: (e) => `Error: ${e}`, netErr: 'Network error, try again.',
    howTitle: 'How it works',
    howText: 'On the device (local interface, Network tab, Cloud section), start pairing: it shows a QR code and a short code. Scan the QR with your phone, or enter the code above, then confirm. The device fetches its certificate on its own and appears under “Devices”. The code expires after ten minutes.',
    accountTitle: 'Account', accountLead: 'Your account on this portal.', identity: 'Identity',
    boxesWord: 'Devices',
    logoutTitle: 'Sign out', logoutNote: 'Closes the session on this device.', logoutBtn: 'Sign out',
    signInTitle: 'Sign in', signInUser: 'Email', signInPass: 'Password', signInBtn: 'Sign in', signInError: 'Invalid credentials.',
    adminNav: { utilisateurs: 'users', plugins: 'plugins', parametres: 'settings' },
    usersTitle: 'Users', usersLead: 'Create and manage the accounts that control devices on this portal.',
    userNewTitle: 'New user', userLogin: 'Email', userName: 'Name', userPassword: 'Password', userCap: 'Device limit',
    userMakeAdmin: 'Admin (access to Settings, Users and Plugins)', createUserBtn: 'Create', usersListTitle: 'Accounts',
    fleetAccounts: (n) => (n === 1 ? 'account' : 'accounts'), fleetBoxes: (n) => (n === 1 ? 'box' : 'boxes'), fleetOnline: 'online', fleetCloudOff: 'cloud off', fleetUpdates: 'update available', fleetTrial: 'on trial',
    createdOn: (d) => `created ${d}`, activeAgo: (r) => `active ${r}`, neverActive: 'not active since tracking began', boxesToggle: (n) => (n > 1 ? `${n} boxes` : `${n} box`),
    boxPaired: (d) => `paired ${d}`, boxSeen: (r) => `seen ${r}`, boxDevices: (n) => (n > 1 ? `${n} devices` : `${n} device`), boxFamilyMissing: 'family not installed',
    boxMinHeap: (ko) => `lowest memory ${ko} KB`, boxReset: 'Last restart', boxAlerts: 'Recent alerts',
    boxesReadonly: 'Read only: the operator sees the accounts’ boxes, but does not control them.',
    backUsers: 'Users', udAccount: 'Account', udEmail: 'E-mail', udSource: 'Origin', udRole: 'Role', ud2fa: 'Two-factor authentication', udLocked: 'Locked', udCreated: 'Created', udActive: 'Last activity',
    udUnknown: 'unknown (before tracking)', udYes: 'yes', udNo: 'no', udBoxes: 'Boxes', udNoBox: 'No box paired.', udLatest: 'Latest published version', udPaired: 'Paired', udLastSeen: 'Box last activity',
    udAppliances: 'Box devices', udPosition: (p) => `${p} % closed`, udEvents: 'Recent events', udNoEvents: 'No event since the portal last started.',
    udBoard: 'Board', udBoardHint: 'declared by the firmware, not verified', udHardware: 'Hardware purchased', udNoHardware: 'No board purchase known to the shop.',
    udInvoice: (r, d) => `invoice ${r} of ${d}`,
    hardwareStatus: { preorder: 'pre-order', processing: 'being prepared', shipped: 'shipped', delivered: 'delivered' },
    udPrivacy: 'Read-only record, for support. Deliberately left out: backup and remote frames, Wi-Fi network name, remote identifiers. Each view is written to the portal log.',
    colLogin: 'Account', colRole: 'Role', colCap: 'Limit', colDevices: 'Devices',
    roleAdmin: 'admin', roleUser: 'user', youTag: 'you', removeUser: 'Remove',
    confirmRemoveUser: (id) => `Delete account “${id}” and its devices?`,
    createUserError: 'Could not create (email already used or invalid field).', removeUserError: 'Could not remove.',
    makeAdmin: 'Make admin', unmakeAdmin: 'Remove admin', roleError: 'Could not change role.',
    linkTitle: 'Link a device', linkLead: 'Enter the code shown by your device, or scan its QR code.',
    linkCodeLabel: 'Code shown by the device', linkCodePh: 'XXXX-XXXX', linkContinue: 'Continue',
    linkConfirmTitle: 'Add this device to your account?', linkIdWord: 'ID',
    linkNameLabel: 'Name (optional)', linkNamePh: 'Home, Seaside…', linkConfirmBtn: 'Confirm',
    linkDoneTitle: 'Device linked', linkDoneNote: 'Your device is connecting… you will land on your devices as soon as it is there.',
    linkLateNote: 'The device is not connected yet. Check that it is powered and on your Wi-Fi: it will show up in your devices as soon as it connects.',
    linkGoDevices: 'See my devices',
    linkInvalid: 'Unknown or expired code. Restart pairing on the device to get a new code.',
    linkCapError: (cap) => `Limit reached (${cap} devices). Remove a device to add another one.`,
    welcomeTitle: 'Welcome', welcomeLead: 'Add your first device in three steps.',
    welcomeStep1: 'Plug in your OpenProfalux device and connect it to your Wi-Fi.',
    welcomeStep2: 'Open its interface on your network, Network tab, Cloud section, and start pairing: it shows a QR code.',
    welcomeStep3: 'Scan that QR code with your phone, or enter the code below.',
    legacyHint: 'Your device asks you for a code?', legacyLink: 'Get one here',
    settingsTitle: 'Settings', settingsLead: 'Instance configuration, set at install time.',
    dbKindLabel: 'Database', dbSqlite: 'SQLite (embedded)', dbMongoBundled: 'MongoDB (bundled)', dbMongoExternal: 'MongoDB (external)',
    publicUrlLabel: 'Public portal URL', brokerUrlLabel: 'Public MQTT broker URL',
    pluginsTitle: 'Plugins', pluginBuiltin: 'built-in', pluginExternal: 'external',
    noLoginMethod: 'No sign-in method is installed on this portal (missing plugin).',
    loginCaptchaLabel: 'Type the code',
    forgotLink: 'Forgot password?', forgotTitle: 'Forgot password', forgotIntro: "Enter your email: if an account uses it, you'll receive a link to choose a new password.",
    forgotBtn: 'Send the link', forgotSent: 'If an account exists for this address, an email is on its way. Check your spam folder.', backToLogin: 'Back to sign in',
    setPasswordTitle: 'Choose a password', newPassword: 'New password', confirmPassword: 'Confirm password', setPasswordBtn: 'Save',
    passwordMismatch: "The two passwords don't match.", linkExpired: 'This link has expired or was already used.', askNewLink: 'Request a new link',
    passwordSetOk: 'Password saved. You can sign in.',
    userPassInviteHint: 'Leave empty to send an email invitation: the user will choose their password.', invitedTag: 'invited', resendInviteBtn: 'Resend invitation',
    pluginSettings: 'Settings', pluginSettingsLead: 'Settings of this plugin.',
    pluginsLead: 'What the portal can do beyond its core. Enabling or removing a plugin restarts the portal (a few seconds).', pluginCatalog: 'ISNO catalog', pluginLocal: 'this instance', pluginInstall: 'Install', pluginEnable: 'Enable',
    pluginDisable: 'Disable', pluginRemove: 'Uninstall',
    pluginsCatalogDown: 'Catalog unavailable', pluginActiveTag: 'active', secretShow: 'Show', secretHide: 'Hide', secretCopy: 'Copy', secretCopied: 'Copied', pluginCore: 'core', baseThemeTitle: 'ISNO theme', baseThemeDescription: { fr: 'L\'identité ISNO, sombre par défaut, claire au choix. Thème de base du portail, intégré au cœur : il est toujours là.', en: 'The ISNO identity, dark by default, light on demand. The portal\'s base theme, part of the core: always there.' }, pluginCategory: { login: 'Sign-in', appearance: 'Appearance', devices: 'Devices', app: 'Application', other: 'Other' }, pluginGroup: { active: 'In use', available: 'To add' }, pluginCategoryExclusive: 'One sign-in method at a time: enabling one disables the other. Existing accounts stay. The admin always keeps a fallback sign-in.', pluginCategoryAppearance: 'One theme in use for the whole portal. The “Sponsored by” footer does not change.', themeInUse: (name: string) => `theme in use: ${name}`, themeUse: 'Use', usersFromSource: 'Accounts come from the sign-in site: they are created there and show up here on their own. Here you set their role and number of devices.', missingTag: (source: string) => `gone from ${source}`, missingHint: 'That site no longer lists this account. It is kept (it may have boxes): deleting it is your call.', pluginSourcesTab: 'Sources', pluginSourcesLead: 'Where the offered plugins come from: the ISNO catalog, and the catalogs you add.', pluginSourcesFaulty: 'A source cannot be read', imageChoose: 'Choose an image', imageReplace: 'Replace', imageRemove: 'Remove', imageNone: 'None: the ISNO theme one', imageRefused: 'Image refused: PNG, WebP or SVG, 100 KB at most.', colorDefault: 'ISNO color', pluginUpdate: (from: string, to: string) => `Update (${from} → ${to})`,
    pluginSourcesTitle: 'Catalog sources', pluginSourceIsno: 'Shipped with this portal version, always present.',
    pluginSourceRemove: 'Remove', pluginSourceAdd: 'Add a source (https address of a catalog)', pluginSourceAddBtn: 'Add',
    pluginSourceWarn: 'A plugin runs inside the portal: only add sources whose author you know. A source cannot replace an ISNO plugin.',
    setupUserAdmin: 'User account management',
    setupUserAdminHint: 'Several accounts, Users screen, invitations and security rules. Unchecked: a single account, yours. It can be added or removed later in Plugins.',
    pluginRestarting: 'Restarting the portal…', pluginInstalling: 'Installing…',
    instanceTitle: 'Instance', portalHostLabel: 'Portal address',
    portalHostHint: 'Used for the enrollment QR code and email links. Checked before saving: it must lead to this portal.',
    portalHostBtn: 'Check and save',
    brokerRoReason: 'Written into every linked device: changing it would cut off devices already enrolled.',
    dbRoReason: 'Changing it means migrating accounts and devices to another database.',
    smtpTitle: 'Mail (SMTP)', smtpOff: 'not configured', smtpIntro: 'Used for invitations and password resets. Empty server: no mail, and these features stay hidden.',
    smtpHost: 'Server', smtpPort: 'Port', smtpSecurity: 'Security', smtpSecNone: 'None', smtpUser: 'Username', smtpPass: 'Password', smtpPassKept: 'unchanged',
    smtpFrom: 'Sender address', smtpFromName: 'Sender name', smtpTest: 'Send a test', smtpTestOk: 'Test email sent to', loginCaptchaError: 'Wrong verification code.',
    loginLocked: 'Account temporarily locked after too many attempts. Try again later, or ask an admin to unlock it.',
    loginTotpPrompt: 'Enter the 6-digit code from your authenticator app.', loginTotpError: 'Wrong code.',
    loginExpired: 'Timed out: please sign in again.', totpCodeLabel: 'Code',
    totpTitle: 'Two-factor authentication', totpIntro: 'Protect your account with a 6-digit code from an authenticator app (Aegis, Google Authenticator, 2FAS…).',
    totpEnable: 'Enable', totpManual: 'Scan the QR code with your app, or enter this key:', totpConfirm: 'Confirm',
    totpOnNote: 'Two-factor authentication is on.', totpDisable: 'Disable (code required)',
    totpRequiredNotice: 'This portal requires two-factor authentication for your account: enable it to continue.',
    googlePinTitle: 'Google Home code', googlePinIntro: 'Google requires a code to operate a gate from Google Home or the Assistant. Choose yours (4 to 8 digits): you will be asked for it each time the gate is operated. Shutters need no code.',
    googlePinOnNote: 'Code set.', googlePinOffNote: 'No account code: Google can only operate gates that have their own code.',
    googlePinSave: 'Save', googlePinChange: 'Change code', googlePinRemove: 'Remove', googlePinInvalid: 'The code must be 4 to 8 digits.',
    googlePinAccountLabel: 'Account code', googlePinGatesIntro: 'A gate can have its own code, which then replaces the account code for that gate only: set it on the box page, Devices tab (Edit button of the gate). Without its own code, the gate opens with the account code.',
    googlePinOwnNote: 'own code for this gate', googlePinDefaultNote: 'no own code: account code',
    googlePinOwnToggle: 'Own Google Home code for this device', googlePinCodeLabel: 'Code', googlePinCodeHint: '4 to 8 digits. Without its own code, Google asks for the account code.', googlePinKeepHint: '4 to 8 digits. Leave empty to keep the current code.',
    lockedTag: 'locked', unlockBtn: 'Unlock', totpResetBtn: 'Reset 2FA',
    generalTitle: 'General', themeLabel: 'Theme', themeHint: 'Portal colors, fonts and logo, brought by theme plugins. The page footer stays the original one.', appNameLabel: 'Portal name', appNameHint: 'Shown in the top bar and tab titles. Empty: default branding.',
    saveBtn: 'Save', savedMsg: 'Saved.', saveError: 'Could not save.',
  },
} satisfies Record<Lang, S>;

export const t = (lang: Lang): S => STRINGS[lang];

/** Table des routes par langue (FR racine, EN sous /en/ avec slugs traduits). */
export const ROUTES = {
  appareils: { [LANG.fr]: '/', [LANG.en]: '/en' },
  ajouter: { [LANG.fr]: '/ajouter', [LANG.en]: '/en/add' },
  compte: { [LANG.fr]: '/compte', [LANG.en]: '/en/account' },
  connexion: { [LANG.fr]: '/connexion', [LANG.en]: '/en/sign-in' },
  utilisateurs: { [LANG.fr]: '/utilisateurs', [LANG.en]: '/en/users' },
  parametres: { [LANG.fr]: '/parametres', [LANG.en]: '/en/settings' },
  plugins: { [LANG.fr]: '/plugins', [LANG.en]: '/en/plugins' },
  lier: { [LANG.fr]: '/lier', [LANG.en]: '/en/link' },
  motDePasse: { [LANG.fr]: '/mot-de-passe', [LANG.en]: '/en/password' },
  oubli: { [LANG.fr]: '/mot-de-passe-oublie', [LANG.en]: '/en/forgot-password' },
} satisfies Record<string, Record<Lang, string>>;
/** Ecran de reglages d'un plugin. */
export const pluginHref = (id: string, lang: Lang): string => `${ROUTES.plugins[lang]}/${encodeURIComponent(id)}`;
/** URL de configuration d'un appareil (le chemin reste /boitier pour l'historique des liens). */
export const appareilHref = (id: string, lang: Lang): string => (lang === LANG.en ? `/en/box/${id}` : `/boitier/${id}`);
/** Page d'un module (plugin) : /module/<plugin>/<page>, /en/module/... */
export const moduleHref = (plugin: string, page: string, lang: Lang): string =>
  `${lang === LANG.en ? '/en' : ''}/module/${encodeURIComponent(plugin)}/${encodeURIComponent(page)}`;
/** Page du menu d'un onglet de module (`tab` avec icone) : /reglage/<onglet>, /en/setting/<onglet>. */
/** Fiche d'un compte pour l'operateur (l'identifiant est un e-mail : encode). */
export const userHref = (id: string, lang: Lang): string => `${ROUTES.utilisateurs[lang]}/${encodeURIComponent(id)}`;

/** Item de navigation : des donnees simples (elles vont au navigateur). Actif sur son adresse exacte,
 *  ou sous `prefix` quand il couvre des sous-pages. */
/** Pictogramme d'une entree de navigation (dessine par NavIcon.svelte). */
/** module : la page d'un module, dessinee avec l'icone que le module declare (pluginIcon). */
export const NAV_ICON = { devices: 'devices', add: 'add', account: 'account', users: 'users', plugins: 'plugins', settings: 'settings', more: 'more', module: 'module' } as const;
export type NavIcon = (typeof NAV_ICON)[keyof typeof NAV_ICON];
export type NavItem = { href: string; label: string; prefix: string | null; icon: NavIcon; pluginIcon?: Icon };
export const navActive = (n: NavItem, path: string): boolean => path === n.href || (n.prefix !== null && path.startsWith(n.prefix));

/** Items de nav pour une langue. */
export function navItems(lang: Lang): NavItem[] {
  const s = t(lang);
  return [
    { href: ROUTES.appareils[lang], label: s.nav.appareils, prefix: appareilHref('', lang), icon: NAV_ICON.devices },
    { href: ROUTES.ajouter[lang], label: s.nav.ajouter, prefix: null, icon: NAV_ICON.add },
    { href: ROUTES.compte[lang], label: s.nav.compte, prefix: null, icon: NAV_ICON.account },
  ];
}

/** Items de nav reserves a l'admin. Utilisateurs est au coeur : toujours la. */
export function adminNavItems(lang: Lang): NavItem[] {
  const s = t(lang);
  return [
    { href: ROUTES.utilisateurs[lang], label: s.adminNav.utilisateurs, prefix: null, icon: NAV_ICON.users },
    { href: ROUTES.plugins[lang], label: s.adminNav.plugins, prefix: `${ROUTES.plugins[lang]}/`, icon: NAV_ICON.plugins },
    { href: ROUTES.parametres[lang], label: s.adminNav.parametres, prefix: null, icon: NAV_ICON.settings },
  ];
}
