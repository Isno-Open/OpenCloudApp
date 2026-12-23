# Plugins de famille de boîtiers : proposition de contrat

**Statut : en place** (décision du 2026-11-13 : une famille de boîtiers = un plugin, qui vit dans le
dépôt de son firmware ; contrat écrit le 2026-11-14 : `server/src/family-contract.ts`, registre et
vérifications : `server/src/device-families.ts`, famille de test : `plugins/famille-test`).

Une **famille** est un firmware et tout ce qu'il publie : OpenProfalux aujourd'hui, OpenXtraflame
demain. Son plugin apprend au portail à lire ses boîtiers, à les commander et à dessiner leurs cartes.
Le portail ne connaît plus aucune famille en dur.

## Ce que le cœur garde

- Le broker, les certificats, l'enrôlement, les comptes et l'appartenance des boîtiers.
- **L'isolation.** Un boîtier ne parle que sous `<racine>/<son id>/#`. Le cœur écrit une ligne d'ACL
  par racine de famille installée (`pattern readwrite <racine>/%u/#`), s'abonne à `<racine>/+/#` et
  n'envoie une commande **que** sous `<racine>/<boîtier>/`, quoi que rende le plugin.
- **La famille d'un boîtier** : celle qu'il déclare à l'enrôlement (champ `firmware`, déjà enregistré
  pour chaque boîtier). Un boîtier d'avant, sans indication, est `openprofalux`.
- Le dessin des cartes, à partir d'un vocabulaire de contrôles qu'il fixe (plus bas). Jamais de HTML
  venu d'un plugin.
- Ce qui vaut pour toutes les familles : présence et « vu il y a », notifications, journal, horaires
  et scènes, partage, et demain Google Home (feuille de route).

## Ce que le plugin déclare

```ts
api.registerDeviceFamily({
  id: "openprofalux",                     // = le champ firmware des boîtiers de la famille
  label: { fr: "OpenProfalux", en: "OpenProfalux" },
  icon: { path: "…" },                    // logo, vérifié comme les autres icônes
  contract: 1,                            // version du contrat suivie ; le portail refuse une autre
  topicRoot: "openprofalux",              // racine des topics (ACL et abonnement)
  kinds: [ /* types d'appareils et leurs cartes, plus bas */ ],
  devicesMax: 24,                         // appareils par boîtier, comme son firmware (64 au plus, et par défaut)
  read(msg) { /* ce que publie un boîtier -> des faits, plus bas */ },
  command(target, control, value) { /* une commande -> un message, plus bas */ },
});
```

Ses **réglages** passent par le mécanisme existant (écrou) : types proposés, libellés, etc.

### Lire : `read(msg)` rend des faits

Le cœur reçoit `{ box, path, payload, retained }` (`path` : le topic sans `<racine>/<boîtier>/`) et
le plugin rend une liste de faits, que le cœur vérifie avant de les appliquer :

| Fait | Contenu | Sert à |
|---|---|---|
| `presence` | en ligne ou non ; `disabled` : hors ligne parce que le boîtier a coupé lui-même le cloud (et l'a annoncé) ; `forgotten` : le boîtier a été oublié sur lui-même (certificat effacé) | pastille, commandes actives ou grisées, « vu il y a », « cloud désactivé sur le boîtier » ; un boîtier oublié est retiré de son compte |
| `device` | appareil vu : identifiant, type (`kinds`), nom, contrôles masqués ou renommés | la carte de l'appareil |
| `state` | valeurs de l'appareil, par contrôle | l'état sur la carte |
| `box` | version du firmware, dernière version disponible ; `update` : installation en cours (`inProgress`) et son avancement (`percent`, de 0 à 100, facultatif) ; `features` : les fonctions déclarées que ce boîtier gère ou non | page boîtier, bouton de mise à jour, « Installation en cours, N % » à sa place ; onglet d'une liste que le firmware ne gère pas |
| `event` | niveau (info ou alerte), code, texte FR et EN, appareil éventuel | notifications, journal |
| `gone` | appareil retiré du boîtier | sa carte disparaît |
| `file` | fichier demandé au boîtier (`boxFiles`) et son contenu | téléchargement, jamais gardé |
| `list` | une liste du boîtier (`boxLists`) : ses éléments, et les options de ses choix qui dépendent de lui | l'éditeur de la liste, sur la page du boîtier |
| `listRefused` | le boîtier refuse la dernière liste envoyée, et dit pourquoi | le refus, affiché sous l'éditeur |

**Installation en cours.** Une famille dont le firmware publie l'avancement d'une mise à jour le rend
dans `update` : `{ inProgress: true, percent: 35 }` pendant l'installation, `{ inProgress: false }`
quand elle se termine (le boîtier le dit avant de redémarrer) ou échoue. Le portail montre alors
l'état à la place des actions du boîtier, et relit la page toutes les 3 s tant qu'elle dure. Un
boîtier qui devient injoignable n'a plus d'installation suivie. Le champ est facultatif : un greffon
qui ne le connaît pas reste accepté, et le portail n'affiche rien de plus.

### Commander : `command(target, control, value)`

Le cœur appelle le plugin avec l'appareil, le contrôle actionné et sa valeur. Le plugin rend
`{ path, payload, retain? }`, et le cœur le publie sous `<racine>/<boîtier>/<path>` après
vérification : pas de joker `+` ou `#`, pas de `..`, charge bornée. La **mise à jour du firmware** est
une commande du boîtier entier (`target` sans appareil), par exemple `ota/pull` et l'adresse de
l'image.

### Fichiers du boîtier : `boxFiles` et `requestFile(target, file)`

Une famille peut déclarer des fichiers que ses boîtiers rendent à la demande, par exemple leur
sauvegarde : `boxFiles: [{ id, label, type }]` (`type` dans `BOX_FILE_TYPE`, aujourd'hui `json`). Quand
l'utilisateur clique, le portail publie la demande que `requestFile` traduit (jamais retenue, elle se
rejouerait à chaque connexion), attend au plus 20 s la réponse du boîtier, que `read` rend en fait
`file`, et la remet au navigateur. **Le portail n'en garde aucune copie** : le contenu est remis aux
requêtes qui l'attendent, puis oublié ; une réponse arrivée en message retenu est refusée, parce
qu'elle resterait stockée sur le broker. Une sauvegarde porte de quoi commander les appareils (les
trames de référence des télécommandes, pour OpenProfalux) : elle ne doit vivre que chez son
propriétaire.

### Listes du boîtier : `boxLists` et `writeList(target, list, items)`

Certaines données vivent dans le boîtier sous forme de **liste d'éléments** qu'il applique lui-même,
sans Internet : les programmes horaires des volets, demain la programmation d'un poêle. La famille en
déclare le **schéma**, et le portail dessine l'éditeur sans rien savoir du domaine : une ligne repliée
par élément, une ligne ouverte en édition, l'ajout, le compteur `n / max`, puis une barre « Envoyer au
boîtier » / « Annuler les changements ». Chaque liste a son onglet sur la page du boîtier.

```ts
boxLists: [{
  id: "horaires",                                   // identifiant (l'onglet est `#liste:horaires`)
  label: { fr: "Horaires", en: "Schedules" },       // nom de l'onglet
  hint: { fr: "Le boîtier ouvre et ferme…", en: "…" },   // phrase en tête de l'onglet (facultative)
  addLabel: { fr: "Ajouter un programme", en: "Add a schedule" },
  max: 16,                                          // nombre maximal d'éléments (1 à 64)
  enabled: "enabled",                               // case montrée en interrupteur sur la ligne (facultatif)
  fields: [
    { kind: "toggle", key: "enabled", label: { fr: "Actif", en: "Active" } },
    { kind: "choice", key: "device", label: { fr: "Appareil", en: "Device" } },     // options : du boîtier
    { kind: "choice", key: "order", label: { fr: "Ordre", en: "Command" },
      options: [{ value: "open", label: { fr: "Ouvrir", en: "Open" } }, { value: "position", label: { fr: "Position", en: "Position" } }] },
    { kind: "number", key: "position", label: { fr: "Fermeture", en: "Closing" }, min: 0, max: 100, step: 1, unit: "%",
      visibleWhen: { field: "order", equals: ["position"] } },
    { kind: "time", key: "time", label: { fr: "Heure", en: "Time" } },
    { kind: "weekdays", key: "days", label: { fr: "Jours", en: "Days" } },
    { kind: "toggle", key: "vary", label: { fr: "Heure variable", en: "Random offset" }, short: { fr: "heure variable", en: "random" } },
  ],
  defaults: { enabled: true, order: "open", time: "07:00", days: 0b0011111 },
}],
writeList(target, list, items) { return { path: "schedule/set", payload: JSON.stringify(items) }; },
```

**Les champs sont des types génériques**, fixés par le cœur (`LIST_FIELD`), comme les contrôles des
cartes :

| Champ | Paramètres | Valeur |
|---|---|---|
| `number` | `min`, `max`, `step`, `unit` facultative | nombre dans ses bornes, sur un pas |
| `date` | | `AAAA-MM-JJ`, une date qui existe |
| `time` | | `HH:MM`, de `00:00` à `23:59` |
| `weekdays` | | masque de 7 bits, lundi = bit 0, dimanche = bit 6 ; l'éditeur offre les raccourcis semaine, week-end, tous les jours (`WEEKDAY_PRESET`) |
| `choice` | `options` facultatives : `{ value, label, group? }` | une des valeurs des options |
| `toggle` | | `true` ou `false` |
| `text` | `maxLength` (1 à 200) | texte borné |

Chaque champ peut porter une aide (`hint`) et un libellé court pour la ligne repliée (`short`).

- **Options d'un choix.** Fixes (dans le schéma) : l'éditeur les dessine en boutons segmentés ; un
  vocabulaire court s'y prête (ouvrir, fermer, position). Absentes : elles dépendent du boîtier (ses
  appareils) et arrivent avec le fait `list`, en `options` par clé de champ ; l'éditeur les dessine en
  liste déroulante, rangées sous leurs intertitres `group` (« Volets », « Centrales »).
- **Visibilité conditionnelle.** `visibleWhen: { field, equals }` : le champ n'existe dans un élément
  que si `field`, un choix ou une case déclarés **avant** lui, vaut l'une des valeurs `equals`. Masqué,
  il n'a pas de valeur : un boîtier qui en publie une la voit écartée, un envoi qui en porte une est
  refusé.
- **Ligne repliée.** L'interrupteur (`enabled`), la première heure (ou date) alignée à droite, les
  puces du premier champ de jours, puis un résumé : les autres champs visibles dans l'ordre déclaré,
  le premier en gras, et le libellé court des cases cochées.

**La liste affichée est toujours celle du boîtier.** Il la publie (fait `list`, retenu, avec `items`
la liste **entière**, et éventuellement `options`) ; le portail la vérifie contre le schéma et la garde
en mémoire, rien de plus. Un élément hors schéma fait refuser **tout** le fait, et la liste d'avant
reste : renvoyée amputée, la liste effacerait sur le boîtier ce que le portail n'a pas su lire. Un fait
peut ne porter que les options.

**Envoyer.** « Envoyer au boîtier » part avec la liste entière. Le serveur vérifie la propriété du
boîtier comme pour toute commande, puis **vérifie la liste contre le schéma** (nombre d'éléments, champs
connus, champs visibles présents et dans leurs bornes, options connues, champs masqués absents) ; une
liste refusée n'atteint jamais le plugin. `writeList` la traduit en un message, jamais retenu (rejoué
à chaque connexion, il écraserait ce qui a changé depuis sur le boîtier), d'au plus 8 Ko. Le portail
attend ensuite au plus 20 s la réponse du boîtier : sa liste republiée (fait `list`), et l'éditeur dit
« Enregistré par le boîtier », ou un refus (fait `listRefused`, non retenu, avec sa raison en français
et en anglais), affiché tel quel. Tant que le boîtier n'a pas publié la liste, l'envoi est refusé.
Une liste retenue que le broker rejoue pendant l'attente (le relais s'est reconnecté) met l'état à jour
mais ne vaut pas réponse : seule une publication du moment confirme l'envoi. Un seul envoi d'une même liste attend à la fois : la réponse du boîtier ne dit pas à quel envoi elle
répond, un second envoi est donc refusé tant que le premier attend. Hors ligne, la liste reste
lisible, sans se modifier.

`writeList` n'apparaît pas dans la famille que le registre rend : le portail ne l'appelle que par sa
vérification (`device-families.ts`, `buildListWrite`).

### Fonctions d'un firmware : `features` et `requires`

Une liste arrive souvent avec une version du firmware (les programmes horaires d'OpenProfalux, en
0.2.21). Un boîtier plus ancien ne la gère pas : sans rien de plus, il aurait un onglet vide, non
modifiable, sans explication. La famille déclare donc les **fonctions** de son firmware et la version
qui les apporte, et une liste peut en exiger une :

```ts
features: [{ id: "schedules", label: { fr: "Programmes horaires", en: "Schedules" }, since: "0.2.21" }],
boxLists: [{ id: "horaires", requires: "schedules", /* … */ }],
```

**C'est la famille qui juge, boîtier par boîtier.** Elle seule connaît le format de ses versions
(suffixes de build, numérotation) : elle lit la version publiée par le boîtier et rend, dans le fait
`box`, `features: { schedules: false }`. Comme `actions`, un fait partiel ne touche que les fonctions
qu'il nomme, et une fonction non déclarée est écartée (journal). **Le cœur ne compare aucune version** :
`since` est montrée telle quelle.

- `requires` doit nommer une fonction déclarée dans `features` : sinon la famille est refusée à
  l'enregistrement.
- Le boîtier a dit ne pas gérer la fonction : l'onglet de la liste **reste**, mais affiche à la place de
  l'éditeur « Cette fonction demande le firmware 0.2.21 ou plus récent. Ce boîtier est en 0.2.20. », et
  le bouton de mise à jour du boîtier quand il est possible. L'envoi de la liste est refusé par le
  serveur, avec la même raison (`missingFeature`, seul juge, pour l'affichage comme pour l'envoi).
- Tant que le boîtier n'a rien dit de la fonction, rien ne change : l'éditeur s'affiche comme avant.

**Le bouton de mise à jour.** Le cœur ne sait pas lequel des `boxControls` installe une nouvelle
version : la famille le marque `update: true` (une seule action par famille). C'est la même action, avec
la même confirmation, que dans l'onglet Configuration.

### Les cartes : un vocabulaire fixé par le cœur

Chaque type d'appareil (`kinds`) décrit sa carte comme une liste de contrôles :

| Contrôle | Paramètres | Exemple |
|---|---|---|
| `action` | libellé, icône | Monter, Stop, Descendre ; Ouvrir, Fermer |
| `toggle` | libellé | marche/arrêt d'un poêle |
| `setpoint` | min, max, pas, unité | consigne de 15 à 25 °C par pas de 0,5 |
| `position` | réglable ou non | fermeture d'un volet, de 0 % (ouvert) à 100 % (fermé), comme l'interface du boîtier |
| `reading` | unité, seuils d'alerte | température des fumées ; pile d'une télécommande |

Un type peut aussi déclarer des **réglages** d'appareil : nombre, case, choix, texte (champs du moteur
de plugins), et un réglage propre aux familles, `devices`, qui choisit plusieurs **autres appareils du
même boîtier** parmi des types permis (`kinds`) : les membres d'une centrale, les suiveurs d'une zone.
Le portail le dessine en cases à cocher, une par appareil, et vérifie à l'enregistrement que chacun
existe sur ce boîtier, a un type permis et n'est pas l'appareil lui-même.

**Où vivent les cartes.** Par défaut sur l'accueil. Un type déclaré `place: "box"` avec un `group`
(ex. « Télécommandes ») a ses cartes sur la page du boîtier, dans un onglet de ce nom : ce qu'on gère
sans le piloter. Un bouton `action` peut porter `confirm` (question posée dans la carte avant
l'envoi, pour ce qu'on ne défait pas), et `secure: true` s'il **donne accès aux lieux** (ouvrir un
portail, une porte) : un pilotage extérieur, comme Google Home, exige alors un code avant de
l'envoyer. C'est la famille qui le déclare ; le portail ne le déduit jamais du type ni des contrôles,
et sans déclaration aucun code n'est demandé. Un appareil retiré du boîtier se signale par le fait `gone` :
sa carte disparaît.

**Identité d'un appareil.** Le fait `device` peut porter `uid`, un identifiant **stable** que le
boîtier garde quand il renomme l'appareil (son `device`, lui, change alors). Le portail s'en sert
pour reconnaître l'appareil hors de lui : chez Google Home (pièce, routines) et pour ce qu'il garde
par appareil (code propre d'un portail). Quand un fait `device` annonce un `uid` déjà porté par un
autre identifiant du même boîtier, c'est le même appareil renommé : l'ancien s'en va. Sans `uid`,
`device` en tient lieu, et un renommage fait un autre appareil.

Une famille qui se met à annoncer `uid` pour des appareils déjà connus doit leur donner **leur
`device` du moment** pour `uid` : l'identité ne change alors pas, et ce qui y est attaché (pièce chez
Google, code propre) reste en place. Un `uid` différent du `device` d'un appareil déjà connu en fait,
pour l'extérieur, un nouvel appareil : le portail ne devine pas la correspondance.

Deux appareils d'un boîtier ne portent jamais la même identité, et une identité attribuée ne change
plus. Si l'`uid` d'un nouvel appareil est déjà l'identité d'un autre, il prend son `device` ; si
celui-ci l'est aussi, le fait est refusé. Cela n'arrive que le temps d'une mise à jour, quand des
descriptions d'avant sont encore retenues. Dans ce cas seulement, l'identité de repli vit en
mémoire : après un redémarrage du portail elle est recalculée depuis les descriptions retenues.

**Ordre des cartes.** Le portail classe les appareils d'un boîtier par rang (`rank` du fait
appareil) ; ceux sans rang suivent, dans l'ordre où la famille déclare ses types (`kinds`), puis par
nom. Une famille qui fournit `reorder(cible, rang)` rend ses cartes déplaçables : on les glisse par
leur poignée, et le portail envoie le nouveau rang, que le boîtier applique en décalant les autres.

Le jour où un boîtier a besoin d'un contrôle absent, on l'ajoute au vocabulaire, dans le cœur, pour
toutes les familles. C'est aussi ce vocabulaire que l'intégration Google Home traduira en « traits »
Google, sans rien de Google dans les plugins.

## Le plugin OpenProfalux : inventaire du firmware (branche feat/cloud, 8b0c8f1, relevé le 2026-11-13)

**Ce qui part vers le cloud.** Le firmware relaie au cloud TOUT ce qu'il publie sous `openprofalux/`,
préfixé par l'identifiant du boîtier (`cloud_topic.c`). Il en reçoit `cover/+/set`,
`cover/+/set_position`, `listen/#`, `ota/pull` et `update/install`.

**Les types d'appareils sont déjà déclarés par le firmware**, dans `firmware/main/web/profiles.json` :
`volet` (Montée, Stop, Descente ; positionnel) et `portail` (Ouvrir, Stop, Fermer), avec icône et
profils de marques (Profalux, Eveno, NeoSol, Somfy RTS, CAME). Le plugin les **lit dans ce fichier** à
sa construction : une seule déclaration, celle du firmware.

| Ce que publie le boîtier (sous `openprofalux/<boîtier>/`) | Dans le plugin |
|---|---|
| `status` : `online`, testament `offline` (retenu) | présence |
| `cover/<slug>/attrs` : `{type, positional, up, stop, down}` (retenu) | appareil et sa carte |
| `cover/<slug>/state`, `cover/<slug>/position` (retenus) | état, position |
| `remote/<télécommande>/battery` : `ON` si pile faible (retenu) | relevé « pile faible », événement |
| `system/status` : `{fw, target, free_heap}` (retenu) | version du boîtier |
| `update/state` : `{installed_version, latest_version}` (retenu) | mise à jour disponible |
| `<boîtier>/state` : `{last_cmd, rssi, free_heap}` (battement, ~60 s) | signal Wi-Fi du boîtier |
| `listen/state` : écoute radio permanente | interrupteur du boîtier (à décider) |

| Commande (sous `openprofalux/<boîtier>/`) | Dans le plugin |
|---|---|
| `cover/<slug>/set` : `OPEN`, `STOP`, `CLOSE` | contrôles `action` |
| `cover/<slug>/set_position` : 0 à 100, % d'ouverture (Home Assistant) ; le plugin traduit depuis la fermeture | `position` réglable |
| `update/install`, ou `ota/pull` avec l'adresse de l'image | mise à jour du firmware |
| `listen/set` | interrupteur d'écoute (à décider) |

**Ce qui reste dans l'interface locale du boîtier**, faute de sens à distance : apprentissage et
clonage de télécommandes (il faut être à côté, la télécommande en main), étalonnage des temps de
course, paramètres radio, captures et rejeux, sauvegarde et restauration, diagnostics.

**Défauts relevés, à corriger dans le firmware avant le plugin :**
1. **Des trames radio partent vers le cloud.** `frames/last` et `frames/log/<n>` (numéro de série,
   code tournant, RSSI de TOUTE télécommande entendue, voisins compris) sont relayées au broker ISNO,
   et retenues. Elles doivent rester locales. De même `counter/` et `busy/` (synchronisation entre
   cartes, sans objet dans le cloud).
2. **Pile et mise à jour muettes sans broker local.** `remote/<id>/battery` et `update/state` ne
   partent que si le MQTT local est connecté (`if (!s_mqtt_ready) return;`) : un boîtier relié au seul
   cloud ne les publie jamais. Même défaut que celui déjà corrigé pour `attrs`.
3. Ceux de la carte firmware : 0.2.16-cloudattrs non validée au démarrage, interrupteur cloud qui
   coupe sans corps et fige le serveur web, version gravée seulement au configure.

## Où il vit, comment il arrive

- Dans le dépôt du firmware : `OpenProfalux/cloud-plugin/`. Le format et son lecteur changent dans
  le même commit ; les tests du plugin rejouent de vrais messages du boîtier.
- La CI du firmware publie l'image du plugin, à version exacte ; le catalogue ISNO la référence.
- Le contrat (types et vocabulaire) appartient à OpenCloudApp, que le plugin consomme comme paquet
  versionné, jamais en copie.
- Les tests d'OpenCloudApp passent sur une petite famille de test, livrée avec eux.

## Choisi à l'installation

Décidé le 2026-11-13 : **les plugins se choisissent à l'installation**. L'assistant (`/setup`) gagne une
étape « Plugins » : familles de boîtiers (OpenProfalux, OpenXtraflame…), mode de connexion (mot de
passe ou site externe), thème, application installable. Une instance neuve n'a donc aucune famille
d'office ; tout reste modifiable ensuite depuis la page Plugins.

## Décidé

1. La position réglable (`set_position`) apparaît sur la carte dès maintenant, quand le volet se
   déclare positionnel (Olivier, 2026-11-14).
2. Un type d'appareil que la famille ne connaît pas (firmware plus récent que son plugin), ou aucun
   type déclaré, est montré « appareil inconnu », sans commandes.
3. L'ACL du broker se déduit des familles installées (`broker-config.ts`) : le relais a accès à chaque
   racine, chaque boîtier à `<racine>/<son nom>/#` seulement.
