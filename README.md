# OpenCloudApp

Stack cloud **auto-hébergeable** pour le pilotage à distance des firmwares ISNO (OpenProfalux,
OpenXtraflame…). Open-core : hébergez le vôtre, ou utilisez l'instance ISNO.

Les noms techniques (conteneurs `isno-cloud-*`, volumes `isno-*`, images) gardent leur ancien
préfixe : les renommer casserait les installations existantes et leurs données.

## Contenu
- **broker** (module) : Mosquitto en **mTLS**, isolation **par appareil** (ACL `openprofalux/{device_id}/#`).
- **server** : le cœur en TypeScript (`server/`, paquet `@opencloudapp/core`) et l'app web en
  **SvelteKit** rendue par le serveur (`web/`), dans un seul process : installation, comptes,
  enrôlement des appareils, **relais** authentifié (le navigateur ne parle jamais au broker), app de
  pilotage, **plugins**. Les écrans sont faits de composants communs (`web/src/lib/components/ui`) :
  seul leur contenu varie d'un écran à l'autre.
- **supervisor** : installe les modules **à la demande**, façon Supervisor de Home Assistant : le
  **broker** (obligatoire, installé pendant `/setup`) et **MongoDB** (si choisi). Catalogue déclaré dans
  `supervisor/modules.json`. Il installe aussi les **plugins** du catalogue (voir plus bas).
- **socket-proxy** : seul composant qui voit le socket Docker, filtré (pas d'`exec`, de `build`, de
  `system`…), et joignable par le seul superviseur.

## Démarrer
    cp .env.example .env                     # puis remplir les secrets
    docker compose up -d --build

Puis ouvrir `https://<votre-domaine>/setup` **dans les 5 minutes** qui suivent le démarrage
(`PORTAL_SETUP_WINDOW_S`). Passé ce délai, l'installation se verrouille : `docker compose restart server`
la rouvre. Une fois l'instance configurée, `/setup` est fermé définitivement.

Aucun certificat à préparer avant : la **CA est créée au premier démarrage**. Dans `/setup`, on choisit
le **nom du broker** (public, ou de réseau local) ; la pile émet son certificat avec ce nom, écrit sa
configuration, et le superviseur l'installe. On vérifie ensuite que chaque nom mène bien à **cette**
instance (portail : identifiant de l'instance ; broker : certificat présenté). Au démarrage, le
certificat du broker est réémis si le nom de la config ou la CA a changé.

## Base de données
Choisie à l'installation, dans `/setup` :
- **SQLite** (défaut) : un fichier sur le volume, rien à administrer ;
- **MongoDB fourni** : téléchargé et démarré par le superviseur au moment où on le choisit ;
- **MongoDB externe** : votre propre serveur, URL saisie et testée.

Le serveur ne connaît qu'une interface de store (`server/src/store.ts`). La configuration de l'instance
vit dans **un seul fichier**, `/data/portal.config.json`. Déploiement automatisé sans écran :
`PORTAL_SEED=1` et les variables décrites dans `.env.example`.

## Modules et sécurité du superviseur
Le superviseur n'installe que les identifiants de son catalogue, avec des **volumes nommés** seulement
(jamais un dossier de l'hôte), **jamais en mode privilégié**, sur le réseau de la pile. Il étiquette ce
qu'il crée et refuse de toucher un conteneur sans son étiquette. L'app l'appelle avec un secret partagé,
généré au premier démarrage dans un volume qu'elle monte en lecture seule.

## Tester la pile complète
    scripts/e2e-stack.sh            # MongoDB fourni
    scripts/e2e-stack.sh sqlite     # SQLite

Monte la vraie pile sur la machine (ports 18080 / 18883), rejoue l'installation, simule un boîtier
(appairage, mTLS, commande reçue, isolation, types d'appareils), teste la réconciliation, les comptes
et leur sécurité, la messagerie, les plugins (catalogues, installation, mise à jour, réglages,
connexion externe), puis démonte tout. `E2E_KEEP=1` laisse la pile en place pour l'explorer (supprimer
ensuite le `.env` de test qu'il a créé).

    scripts/e2e-ui.sh               # parcours au navigateur (Playwright)

Le premier vérifie l'API et le HTML sans cliquer. Le second, sur une pile neuve, fait l'installation
par l'écran `/setup` puis clique dans Paramètres, Utilisateurs, les réglages d'un plugin, Ajouter et
Compte, et échoue à la moindre erreur JavaScript.

## Plugins
Ce que le portail sait faire en plus de son cœur vient de **plugins**, page **Plugins** de
l'admin. **Écrire le sien : [docs/PLUGINS.md](docs/PLUGINS.md)**, avec le plugin d'exemple
`plugins/example`. Un plugin a un seul contrat, `register(api)` (`server/src/plugin-types.ts`), et peut :
- apporter un mode de **connexion** (`registerAuthProvider`) ;
- apporter un **type d'appareil** (`registerDeviceType`) : identifiant tel que le boîtier le publie,
  nom, icône (un caractère ou un tracé SVG), libellés FR/EN des trois commandes. Le cœur dessine la
  carte ; rien de ce qu'un plugin déclare n'est du HTML ;
- apporter un **thème** (`registerTheme`) : couleurs (sombre et clair) parmi les jetons de
  `plugin-contract.ts` (`THEME_TOKENS`), polices (familles Google Fonts), logo et icône de
  l'application (image PNG, WebP ou SVG en data: URL, 100 Ko au plus ; l'icône est carrée, un PNG de
  512 px conseillé). Tout est vérifié : jamais de CSS ni de balisage libres. Le thème se choisit dans
  Paramètres ; un plugin qui déclare `appliesTheme` le rend actif dès son activation. Un thème peut
  être une **fonction** : il se relit alors à chaque page, et un réglage enregistré s'applique sans
  redémarrer. **Le pied de page « powered by » n'est pas thématisable** ;
- **déclarer ses réglages** (`settings`) : interrupteur, nombre, choix, texte ou adresse, secret,
  couleur, image téléversée. Le cœur dessine l'écran (l'écrou du plugin), le plugin valide les valeurs.

Plugins **intégrés** (livrés avec le portail) :

| Plugin | Catégorie | Rôle | Par défaut |
|---|---|---|---|
| `local-accounts` | Connexion | **Connexion par mot de passe** : les comptes se créent dans le portail (création, invitation, mot de passe oublié) ; sécurité (captcha, blocage, double authentification, longueur du mot de passe) | actif |
| `external-auth` | Connexion | **Connexion par un site externe** : les comptes viennent du site (connexion unique et annuaire, voir plus bas) | inactif |
| `device-volet`, `device-portail` | Appareils | Types d'appareils volet et portail | actifs d'office, même sur une instance déjà configurée |
| `theme-custom` | Apparence | Thème personnalisé, réglé depuis l'écrou avec un **aperçu en direct** : nom, mode par défaut (sombre, clair, selon le système), fond (bleu nuit, graphite, noir, chaud), couleurs d'accent des modes sombre et clair (les nuances en sont tirées), police, coins, logos des modes sombre et clair, icône | inactif ; activé, il devient le thème du portail |
| `installable-app` | Application | Application installable (PWA) : manifeste, service worker ; son icône est celle du thème | inactif |
| `matomo` | Autre | **Statistiques Matomo** : pages vues et parcours de liaison Google envoyés à un Matomo depuis le serveur, sans script ni cookie (voir plus bas) | inactif |

La page Plugins range les plugins **par catégorie**. **Connexion est à choix unique** : activer un
mode de connexion désactive l'autre ; les comptes existants restent, et l'admin garde toujours sa
connexion de secours (`/connexion?local=1`). Dans **Apparence**, un seul thème est en cours ; il se
choisit depuis sa carte. Le **thème ISNO** n'est pas un plugin : c'est le thème de base, au cœur, sur
lequel le portail retombe si le thème choisi disparaît. Un plugin intégré se règle (écrou) avant même
d'être activé.

Un type publié par un boîtier qu'aucun plugin ne déclare s'affiche comme **appareil inconnu**, sans
commandes.

Plugins **ajoutés** : une image (version exacte) qui contient son code dans `/plugin`. Le superviseur
copie ce dossier dans le volume `isno-plugins`, que le portail lit en lecture seule, puis le portail
redémarre et le charge. Les catalogues, par ordre de priorité (un identifiant déjà pris n'est jamais
remplacé) :
1. le catalogue ISNO, livré avec le superviseur (`supervisor/plugins.json`) ;
2. le catalogue **local** de l'instance (`PLUGIN_LOCAL_CATALOG_PATH`), relu à chaque demande. Monter
   son **dossier** dans le superviseur, pas le fichier seul : un éditeur qui remplace le fichier
   laisserait le conteneur sur l'ancienne version ;
3. les sources https ajoutées par l'admin (onglet Sources de la page Plugins).

**Mises à jour** : l'installation laisse dans le dossier du plugin l'image copiée (`.image`). Le
superviseur la compare au catalogue ; une version différente affiche « Mettre à jour (a → b) ».
Exemple de plugin à copier : `plugins/example`.

## Application installable
Plugin `installable-app` (inactif par défaut). Actif, le portail s'installe comme une application :
manifeste (`/manifest.webmanifest` : nom du portail, nom court réglable, plein écran), icônes, et
service worker minimal qui affiche une page « portail injoignable » hors connexion **sans garder la
moindre donnée en cache**. L'icône est celle du thème s'il en déclare une (elle sert aussi d'icône
d'onglet, plugin actif ou non, à une adresse qui change avec l'image), sinon l'icône ISNO, dessinée une
fois dans `web/static/pwa/icon.svg` (PNG produits par `scripts/make-pwa-icons.py`). Un service worker
ne s'enregistre que sur une origine sûre (https, ou `localhost`).

## Statistiques Matomo
Plugin `matomo` (inactif par défaut, `server/src/plugins/matomo.ts`). Actif et réglé, le portail
prévient lui-même un serveur Matomo de ses pages vues, **depuis le serveur** : un POST vers
`<adresse>matomo.php` (API de suivi), après la réponse et sans la retarder (délai borné, une panne
journalisée une fois). **Aucun script ni cookie dans le navigateur.**

Réglages de l'écrou (clés rangées dans `pluginSettings.matomo` de la configuration) :

| Clé | Réglage | Règle |
|---|---|---|
| `url` | adresse du serveur Matomo | https seulement, ex. `https://matomo.exemple.fr/` |
| `siteId` | identifiant du site dans Matomo | entier strictement positif |
| `token` | jeton d'envoi | **secret** : rangé dans `plugin-secrets.json` (droits 600), jamais dans la configuration ni réaffiché ; laisser le champ vide garde le jeton enregistré |

Le jeton est celui d'un utilisateur Matomo qui a le droit d'écriture sur le site : il permet de
transmettre l'adresse IP du visiteur (`cip`). Il part dans le **corps** du POST (`token_auth`), jamais
dans l'adresse : un jeton réservé aux requêtes sécurisées est refusé en query string. Il manque un
réglage, ou le plugin est inactif : rien ne part.

Ce qui est suivi :
- les **pages HTML vues** (GET, statut sous 400), hors ressources (`/_app`, fichiers, reconnus à leur
  motif de route et non à un point dans l'adresse, qu'un e-mail porte aussi), `/api/`,
  `/setup` et routes appelées par les serveurs de Google (`/google/token`, `/google/fulfillment`). La
  page de liaison `/google/authorize` est suivie ;
- les **navigations côté client** : le routeur de SvelteKit change de page sans redemander de HTML.
  Plugin actif, le gabarit signale chaque navigation (pas le chargement, déjà compté, ni un survol) à
  `/api/audience` par `navigator.sendBeacon`, avec le seul motif de la route ; le serveur le vérifie et
  le fait suivre. Plugin inactif, rien n'est signalé ;
- les **décisions de la liaison Google**, en événements de catégorie « Liaison Google » : décision
  acceptée, refusée, changement de compte.

Ce qui part, et rien d'autre : l'adresse de la page réduite à l'origine publique (`publicAppUrl`) et au
**motif de sa route** (`/boitier/[id]`, jamais l'identifiant du boîtier ou l'e-mail d'un compte, ni la
query string, qui peut porter un code OAuth ou un `state`), le référent s'il vient d'un autre site
(réduit à origine et chemin ; celui du portail lui-même ne part pas), la langue, le navigateur, l'adresse IP (première de `X-Forwarded-For`) et une empreinte du
visiteur (`_id`) : sha256 de l'adresse, du navigateur et du jour UTC, tronquée à 16 caractères. Elle
est stable dans la journée : un identifiant tiré au hasard à chaque requête fait remplacer par Matomo
celui de la visite à chaque page. **Ni compte, ni e-mail, ni boîtier, ni commande d'appareil** : c'est
une règle du plugin, écrite en tête de son fichier.

## Comptes
**L'écran Utilisateurs est au cœur** : la liste des comptes, le rôle (admin ou utilisateur), le nombre
d'appareils permis et la suppression, quel que soit le mode de connexion. Le plugin de connexion actif
alimente la liste :
- connexion par mot de passe : les comptes se créent dans le portail (onglet « Nouvel utilisateur ») ;
- connexion par un site externe : les comptes viennent du site, par son annuaire et à la première
  visite. Chacun porte son origine (ex. « www.isno.fr »). Un compte que le site ne liste plus est
  **marqué**, jamais supprimé (il peut avoir des boîtiers) : l'admin décide.

La connexion par e-mail et mot de passe de l'admin est **native** : le compte créé à l'installation
peut toujours entrer (`/connexion?local=1` quand une connexion externe est active), quels que soient
les plugins.

**Connexion par un site externe** (plugin `external-auth`) : un site externe (une boutique, par
exemple) pose sur un domaine commun un cookie de session **signé** ; le portail le vérifie et ouvre la
session, en créant le compte à la première visite. Format du cookie (`server/src/signed-cookie.ts`) :

    base64url(e-mail) "." échéance en ms "." base64url(HMAC-SHA256(secret, "<b64>.<échéance>"))

Dans l'écrou du plugin : adresse de connexion, adresse de déconnexion (facultative), nom et domaine du
cookie. Le **secret partagé** est créé par le plugin à sa première activation (fichier
`plugin-secrets.json` à côté de la configuration, droits 600), gardé même si le plugin est désactivé,
et montré masqué dans l'écrou pour le donner au site externe. `SSO_SECRET` dans l'environnement, s'il
est posé, a priorité.

## Enrôler un appareil
Aujourd'hui (firmware OpenProfalux 0.2.15) : l'utilisateur obtient un **code** dans « Ajouter », puis le
saisit dans la section Cloud de l'onglet Réseau du boîtier ; le boîtier l'échange contre son certificat (`/api/enroll`).

Le portail sait aussi le parcours inverse, prévu pour les prochains firmwares : le boîtier affiche un
**code et un QR code**, l'utilisateur le scanne ou le saisit sur `/lier`, confirme, et le boîtier
récupère son certificat tout seul (*device authorization grant*, RFC 8628 : `/api/device/start`,
`/api/device/poll`).

## Ce qu'un boîtier publie
Pour que ses appareils s'affichent, un boîtier publie, sur sa connexion cloud et en messages **retenus**,
pour chaque appareil `<slug>` :

| Topic | Contenu |
|---|---|
| `openprofalux/<device_id>/cover/<slug>/attrs` | JSON : `type` (identifiant déclaré par un plugin, ex. `volet`, `portail`), `positional` (booléen) |
| `openprofalux/<device_id>/cover/<slug>/state` | état : `open`, `closed`, `opening`, `closing`, `stopped` |
| `openprofalux/<device_id>/cover/<slug>/position` | position en % d'ouverture (100 = ouvert), si l'appareil est positionnel |

Il annonce sa **présence** sur `openprofalux/<device_id>/status` : `online` (retenu) à sa connexion, et
`offline` en testament (LWT), que le broker publie s'il disparaît. Le portail s'y fie, et date la
dernière activité réelle d'un boîtier (gardée dans la base) pour afficher « vu il y a … » quand il
est hors ligne.

Il reçoit les commandes sur `openprofalux/<device_id>/cover/<slug>/set` (`OPEN`, `STOP`, `CLOSE`). Un
appareil sans `attrs`, ou d'un type qu'aucun plugin ne déclare, s'affiche comme **appareil inconnu**.
Le broker n'autorise un boîtier que sous son propre `openprofalux/<device_id>/`.

## Développer
Node 26 (comme l'image). Le cœur se compile avant l'app, qui en dépend (`file:../server`) :

    cd server && npm install && npm run build && npm test
    cd ../web && npm install
    npm run check       # svelte-check, échoue au moindre avertissement
    npm run types       # TypeScript 7 sur les modules .ts
    npm run dev         # serveur de développement (port 4321)

L'app suit les conventions de SvelteKit 3 : configuration dans `vite.config.ts`, imports `#lib/…`
(sous-chemins du `package.json`), modules serveur sous `src/lib/server` (jamais envoyés au navigateur).
Chaque écran a sa fonction de chargement dans `src/lib/server/screens.ts`, partagée par son adresse
française et son adresse anglaise.

Le parcours au navigateur (`scripts/e2e-ui.sh`) demande `python3` et Playwright avec Chromium
(`pip install playwright && playwright install chromium`).

> Les clés privées, `.env` et les fichiers de base ne sont **jamais** commités (`.gitignore`).

## Licence

MIT, voir [LICENSE](LICENSE). Les greffons sont des modules à part, chacun sous sa propre licence.
