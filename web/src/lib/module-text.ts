// Textes des ecrans de modules (pages, panneaux, page Compte, notifications), dans les deux langues. Les
// textes d'un module lui-meme viennent de lui ; ceux-ci sont le cadre, le meme pour tous les modules.
import { LANG, type Lang } from './i18n.ts';

type ModuleText = {
  included: string; notIncluded: string; saveError: string; actionError: string; actionDone: string;
  settings: string; showMore: string; showLess: string; geoUse: string; geoWaiting: string; geoRefused: string; geoUnavailable: string; geoFilled: string;
  modulesTitle: string; modulesEmpty: string; notIncludedShort: string;
  notifTitle: string; notifReceive: string; notifTest: string; notifTestSent: string; notifTestFailed: string; notifIos: string;
  notifUnsupported: string; notifUnavailable: string; notifBlocked: string; notifSaved: string; notifError: string;
  notifTestTitle: string; notifTestBody: string;
};

export const MODULE_TEXT = {
  [LANG.fr]: {
    included: 'inclus', notIncluded: "Ce module n'est pas inclus dans votre offre.", saveError: "L'enregistrement a échoué.",
    actionError: "L'action a échoué.", actionDone: 'Fait.',
    settings: 'Réglages', showMore: 'Afficher la suite', showLess: 'Replier', geoUse: 'Utiliser ma position actuelle', geoWaiting: 'Position demandée au navigateur…', geoRefused: 'Position refusée par le navigateur.',
    geoUnavailable: 'Ce navigateur ne donne pas de position.', geoFilled: 'Position remplie : enregistrez pour la garder.',
    modulesTitle: 'Modules', modulesEmpty: 'Aucun module sur ce portail.', notIncludedShort: 'non inclus',
    notifTitle: 'Notifications sur ce téléphone', notifReceive: 'Recevoir les alertes sur cet appareil',
    notifTest: "Envoyer une notification d'essai", notifTestSent: 'Notification envoyée.', notifTestFailed: "La notification n'est pas partie.",
    notifIos: "Sur iPhone : ajoutez d'abord le portail à l'écran d'accueil (iOS 16.4 ou plus).",
    notifUnsupported: 'Ce navigateur ne sait pas recevoir de notifications.',
    notifUnavailable: 'Les notifications ne sont pas disponibles sur ce portail.',
    notifBlocked: 'Les notifications sont bloquées pour ce site dans le navigateur : autorisez-les dans ses réglages.',
    notifSaved: 'Enregistré pour cet appareil.', notifError: "L'enregistrement des notifications a échoué.",
    notifTestTitle: 'Essai', notifTestBody: 'Les notifications du portail arrivent sur cet appareil.',
  },
  [LANG.en]: {
    included: 'included', notIncluded: 'This module is not included in your plan.', saveError: 'Saving failed.',
    actionError: 'The action failed.', actionDone: 'Done.',
    settings: 'Settings', showMore: 'Show more', showLess: 'Collapse', geoUse: 'Use my current location', geoWaiting: 'Asking the browser for the location…', geoRefused: 'The browser refused the location.',
    geoUnavailable: 'This browser gives no location.', geoFilled: 'Location filled in: save to keep it.',
    modulesTitle: 'Modules', modulesEmpty: 'No module on this portal.', notIncludedShort: 'not included',
    notifTitle: 'Notifications on this phone', notifReceive: 'Receive alerts on this device',
    notifTest: 'Send a test notification', notifTestSent: 'Notification sent.', notifTestFailed: 'The notification was not sent.',
    notifIos: 'On iPhone: first add the portal to the home screen (iOS 16.4 or later).',
    notifUnsupported: 'This browser cannot receive notifications.',
    notifUnavailable: 'Notifications are not available on this portal.',
    notifBlocked: 'Notifications are blocked for this site in the browser: allow them in its settings.',
    notifSaved: 'Saved for this device.', notifError: 'Saving the notifications failed.',
    notifTestTitle: 'Test', notifTestBody: 'Portal notifications reach this device.',
  },
} satisfies Record<Lang, ModuleText>;
