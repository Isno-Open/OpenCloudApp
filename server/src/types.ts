// Modèle de données, partagé par les implémentations de store (SQLite, Mongo).
// Un compte = un e-mail (identifiant de connexion, en minuscules), un nom, un mot de passe. Valable pour
// tous, operateur ou non. admin = operateur du portail (voit Parametres + Utilisateurs) ; il reste un
// compte comme les autres et pilote aussi ses propres appareils.
export type Account = {
  id: string; name: string | null; deviceCap: number; passHash: string | null; admin: boolean;
  // securite (greffon Comptes locaux) : echecs de connexion, blocage, double authentification
  failedCount: number; lockedUntil: number | null;
  totpSecret: string | null; totpEnabled: boolean; totpLastStep: number | null;
  // code PIN que Google Home exige pour ouvrir un portail (greffon Google Home), garde hache ; null = aucun
  googlePinHash: string | null;
  // origine : plugin qui a cree le compte (un site externe, par son annuaire ou a la premiere visite),
  // null pour un compte cree dans le portail (installation, connexion par mot de passe). missingSince :
  // date ou la source ne l'a plus liste (le compte est MARQUE, jamais supprime : il peut avoir des
  // boitiers), null s'il y figure.
  source: string | null; missingSince: number | null;
  // suivi pour l'operateur (ms) : creation du compte, derniere activite (au plus une ecriture par minute) ;
  // null pour les comptes crees avant que le portail les note
  createdAt: number | null; lastActiveAt: number | null;
};
/** lastSeenAt : derniere activite du boitier vue par le relais (ms), null si jamais vu. pairedAt : date
 *  d'appairage au compte (ms), null pour un boitier appaire avant que le portail la note. */
export type Device = { deviceId: string; accountId: string; name: string; firmware: string; lastSeenAt?: number | null; pairedAt?: number | null };
/** Code PIN Google Home PROPRE a un appareil (identifiant `boitier:appareil`), garde hache. Il remplace
 *  pour cet appareil le code du compte (Account.googlePinHash), qui reste le defaut des autres. */
export type GoogleDevicePin = { accountId: string; applianceId: string; pinHash: string };
/** Donnee gardee par un module (plugin) pour un compte : `value` est le JSON de la valeur. */
export type PluginDatum = { plugin: string; account: string; key: string; value: string };
/** Abonnement d'un navigateur aux notifications web d'un compte (Push API) : son adresse d'envoi, ses cles, et
 *  les sujets que l'utilisateur a coches sur CET appareil. */
export type PushSubscriptionRow = { endpoint: string; account: string; p256dh: string; auth: string; topics: readonly string[]; createdAt: number };
/** Boitier ecarte du broker pour avoir depasse son quota (box-guard.ts), jusqu'a `until` (ms). */
export type BoxBlock = { deviceId: string; reason: string; until: number };
export type Pairing = { code: string; accountId: string; deviceId: string; name: string };

// État d'une demande d'autorisation d'appareil (RFC 8628). Énuméré : le code s'y réfère par son nom,
// jamais par une chaîne écrite à la main (une faute de frappe serait silencieuse).
export const DEVICE_AUTH_STATE = { pending: "pending", approved: "approved", consumed: "consumed" } as const;
export type DeviceAuthState = (typeof DEVICE_AUTH_STATE)[keyof typeof DEVICE_AUTH_STATE];

// Demande d'autorisation « façon Netflix » (device authorization grant) : la box affiche un code,
// l'utilisateur l'approuve depuis son compte, puis la box récupère son certificat en interrogeant.
// deviceCode = secret détenu par la box (sert au polling) ; userCode = code court montré/scanné.
export type DeviceAuth = {
  deviceCode: string; userCode: string; deviceId: string; firmware: string;
  state: DeviceAuthState; accountId: string | null; name: string | null; expiresAt: number;
};
