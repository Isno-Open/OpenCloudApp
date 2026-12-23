#!/usr/bin/env python3
"""Temoins de mutation du coeur : chaque controle doit etre APPELE. On retire un appel (ou on le contourne), les
essais du serveur doivent echouer, puis on remet le fichier tel quel. Meme chose pour le controle de la charte du
portail (scripts/check-charte.mjs), dont l'appel par le build du web est lui aussi eprouve. Un temoin qui ne fait rien echouer fait
echouer ce script. Lance en CI (.github/workflows/ci.yml), depuis la racine du depot."""
import pathlib, subprocess, sys

SERVER = pathlib.Path("server")
# (fichier, texte d'origine, texte mute) : le texte d'origine doit apparaitre UNE fois. Un fichier peut porter
# plusieurs remplacements, separes par SEP (une mutation qui a besoin d'un import en plus, par exemple).
SEP = "\x00"
MUTATIONS = [
    # evenements du relais : un etat en direct est signale aux modules, un retenu ne l'est pas
    ("server/src/device-families.ts", "        if (!retained) emitRelayEvent({ kind: BOX_EVENT.state, at: now, family: f.id, box, device: String(x.device), control: c.id, value: x.value });\n", ""),
    ("server/src/device-families.ts", "        if (!retained) emitRelayEvent({ kind: BOX_EVENT.presence,", "        emitRelayEvent({ kind: BOX_EVENT.presence,"),
    # ordre et liste d'un compte : la propriete est verifiee, l'ordre signale
    ("server/src/account-actions.ts", "import { findDevice } from \"./store.js\";" + SEP + "  const dev = await findDevice(target.box, account);",
     "import { findDevice, deviceAccount } from \"./store.js\";" + SEP + "  const dev = await findDevice(target.box, (await deviceAccount(target.box)) ?? account);"),
    ("server/src/account-actions.ts", "import { findDevice } from \"./store.js\";" + SEP + "  const dev = await findDevice(box, account);",
     "import { findDevice, deviceAccount } from \"./store.js\";" + SEP + "  const dev = await findDevice(box, (await deviceAccount(box)) ?? account);"),
    ("server/src/account-actions.ts", "  dispatchBoxEvent({ kind: BOX_EVENT.command,", "  void ({ kind: BOX_EVENT.command,"),
    # donnees d'un module : cle verifiee, taille bornee, effacees avec le compte
    ("server/src/plugin-data.ts", "checkKey(key), encodeValue(value)),", "key, JSON.stringify(value) ?? \"null\"),"),
    ("server/src/store-sqlite.ts", "    db.prepare(\"DELETE FROM plugin_data WHERE account_id = ?\").run(a);\n", ""),
    # notifications : sujet du module, droit a l'option, abonnement perime retire
    ("server/src/push.ts", "if (!o || !keys || !isEndpoint(o.endpoint) ||", "if (!o || !keys || typeof o.endpoint !== \"string\" ||"),
    ("server/src/push.ts", "  const n = asNotification(plugin, raw);", "  const n = raw as ModuleNotification;"),
    ("server/src/push.ts", "  if (!t || !(await allowed(t, account, grant))) return 0;", "  if (!t) return 0;"),
    ("server/src/push.ts", "      if (GONE_STATUS.includes(status)) await io.removePushSubscription(s.endpoint);", "      if (GONE_STATUS.includes(status)) void 0;"),
    # ecrans : blocs d'une page verifies, valeurs verifiees avant le module, champs verifies
    ("server/src/module-surfaces.ts", "then((b) => asBlocks(b, `${plugin}/${id}`))", "then((b) => b as Block[])"),
    ("server/src/module-surfaces.ts", "  const checked = checkPanelValues(panel.fields, raw);\n  if (\"error\" in checked) return { ok: false, error: checked.error };\n  return panel.save(ctx, checked.values);",
     "  return panel.save(ctx, raw as Record<string, SettingValue>);"),
    ("server/src/module-surfaces.ts", "  const fields = asFields(v.fields, where);\n  const { applies, load, save, view, badge } = v;", "  const fields = v.fields as SettingField[];\n  const { applies, load, save, view, badge } = v;"),
    # api des plugins : chaque point d'accroche branche, au nom du plugin
    ("server/src/plugins.ts", "    onBoxEvent,\n", "    onBoxEvent: () => {},\n"),
    ("server/src/plugins.ts", "    data: pluginData(id),", "    data: pluginData(\"autre\"),"),
    ("server/src/plugins.ts", "    registerPage: (decl) => registerPage(id, decl),", "    registerPage: () => {},"),
    ("server/src/plugins.ts", "    notify: (acc, n) => notifyAccount(id, acc, n),", "    notify: async () => 0,"),
    # garde des boitiers : quota compte au passage, noms, ACL, commandes, mise a l'ecart gardee puis levee
    ("server/src/mqtt.ts", "if (gate !== GATE.open && !(evenRefused && (gate === GATE.unofficial || retain))) throw", "if (gate !== GATE.open && !evenRefused) throw"),
    ("server/src/mqtt.ts", "deviceOnline(family, box) && gateOf(family, box) === GATE.open;", "deviceOnline(family, box);"),
    ("server/src/mqtt.ts", "  if (!isBoxName(at.box)) return false;\n", ""),
    ("server/src/mqtt.ts", "  markOffline(at.family, at.box);\n", "  void markOffline;\n"),
    ("server/src/box-guard.ts", "m.topics.size + m.cleared.size > QUOTA.topics", "m.topics.size > QUOTA.topics"),
    ("server/src/box-guard.ts", " || m.bytes > QUOTA.bytesPerMinute", ""),
    ("server/src/box-guard.ts", "  store.saveBoxBlock(b).catch(", "  Promise.resolve().catch("),
    ("server/src/box-guard.ts", "  if (released || pending) await applySoon(); else afterApply();", "  if (released) await applySoon(); else afterApply();"),
    ("server/src/box-guard.ts", "let pending = true;", "let pending = false as boolean;"),
    ("server/src/box-guard.ts", "if (!ok) toKick.add(box);", "void ok;"),
    ("server/src/mqtt.ts", "  if (bytes > 0) leftover(at.box, topic);", "  void 0;"),
    ("server/src/box-guard.ts", "  if (pending || settling || !hooks) return;", "  if (!hooks) return;"),
    ("server/src/box-guard.ts", "  if (path.length > TOPIC_MAX) return BLOCK_REASON.topics;\n", ""),
    ("server/src/box-guard.ts", "m.bytes += path.length + bytes;", "m.bytes += bytes;"),
    ("server/src/mqtt.ts", "bytes > 0 && !isUnpairOrder(at.family, at.box, topic)", "bytes > 0 && isUnpairOrder !== null"),
    ("server/src/box-guard.ts", "if (isBoxName(b.deviceId)) blocks.set", "blocks.set"),
    ("server/src/broker-config.ts", "[...new Set(blocked)].filter(isBoxName).sort()", "[...new Set(blocked)].sort()" ),
    ("server/src/account-actions.ts", "r.retain, update); }", "r.retain); }"),
    ("server/src/official-versions.ts", "return (readAt.get(family) ?? 0) >= seen;", "return seen > 0;"),
    # certificat d'un boitier : jamais au nom du relais ni d'un nom qui change le sujet
    ("server/src/ca.ts", "  if (!DEVICE_CN_RE.test(deviceId) || deviceId.toLowerCase() === RELAY_CN) throw new Error(\"identifiant de boîtier refusé\");\n", "  void DEVICE_CN_RE; void RELAY_CN;\n"),
    # fonctions du firmware : une liste qui en exige une n'est pas envoyee a un boitier qui ne la gere pas
    ("server/src/device-families.ts", "  const missing = missingFeature(f, box, decl);", "  const missing = null as FeatureDecl | null;"),
    ("server/src/device-families.ts", "  for (const l of boxLists) if (l.requires", "  for (const l of boxLists.slice(0, 0)) if (l.requires"),
    ("server/src/device-families.ts", "s.features.set(id, on);", "void on;"),
    ("server/src/device-families.ts", "if (typeof v.since !== \"string\" || !VERSION_RE.test(v.since))", "if (typeof v.since !== \"string\")"),
    ("server/src/device-families.ts", "if (boxControls.filter((c) => c.update).length > 1)", "if (boxControls.filter((c) => c.update).length > 9)"),
    # le compte des evenements : le magasin se branche a son demarrage ; le registre ne l'importe pas
    ("server/src/store.ts", "  setBoxOwnerResolver(deviceAccount);\n", ""),
    ("server/src/box-events.ts", "import type { BoxEvent } from \"./module-contract.js\";", "import type { BoxEvent } from \"./module-contract.js\";\nimport type { Device } from \"./store.js\";\nexport type { Device };"),
    # onglet de boitier d'une page de module (2026-12-08 : le Suivi quitte le menu du haut)
    ("server/src/module-surfaces.ts", "...asOption(v.option, `${at}/${id}`), ...asBoxTab(v.boxTab, `${at}/${id}`),", "...asOption(v.option, `${at}/${id}`),"),
    ("server/src/module-surfaces.ts", "  if (!isObj(v) || typeof v.param !== \"string\" || !NAME_RE.test(v.param)) throw new Error(`${at} : onglet de boitier invalide`);",
     "  if (!isObj(v) || typeof v.param !== \"string\") throw new Error(`${at} : onglet de boitier invalide`);"),
    # page d'un panneau de module (2026-12-08 : Soleil et meteo au menu du haut, tous boitiers ensemble)
    ("server/src/module-surfaces.ts", "const isSky = (v: unknown): v is Sky => SKIES.includes(v);", "const isSky = (v: unknown): v is Sky => v !== undefined;"),
    ("server/src/module-surfaces.ts", "...(v.aside === true ? { aside: true } : {}), ", ""),
    # statistiques Matomo (2026-12-15) : rien sans plugin actif, referent du portail retire, filtre des pages et
    # des motifs de route, jeton a part, empreinte du jour ; et les APPELS du portail (page vue apres resolve,
    # motif de route et non chemin, navigation cote client, chaque decision de liaison Google)
    ("server/src/plugins/matomo.ts", "  if (!enabled) return null;\n", ""),
    ("server/src/plugins/matomo.ts", "if (ref && !samePortal(ref, t.origin, hit.origin)) b.set", "if (ref) b.set"),
    ("server/src/plugins/matomo.ts", "if (!isTrackedPage(path, res) || ", "if ("),
    ("server/src/plugins/matomo.ts", "  if (!isTrackedRoute(hit.route)) return Promise.resolve(false);\n", ""),
    ("server/src/plugins/matomo.ts", "route !== null && ROUTE_RE.test(route) && outsideUntracked(route)", "route !== null && outsideUntracked(route)"),
    ("web/src/lib/server/audience.ts", "route: string | null = event.route.id)", "route: string | null = event.url.pathname)"),
    ("web/src/routes/+layout.svelte", "    navigator.sendBeacon(AUDIENCE_PATH,", "    void (AUDIENCE_PATH,"),
    ("web/src/routes/api/audience/+server.ts", "  if (route !== null) trackClientNavigation(event, route);\n", ""),
    ("server/src/plugins/matomo.ts", "    if (t) { setPluginSecret(MATOMO_ID, t); token = t; }", "    if (t) { token = t; }"),
    ("server/src/plugins/matomo.ts", ".update(`${ip}|${ua}|${day}`)", ".update(`${ip}|${ua}`)"),
    ("web/src/hooks.server.ts", "  trackPage(event, response);", "  void response;"),
    ("web/src/routes/google/authorize/decide/+server.ts", "return trackedDecision(event, LINK_DECISION.deny, toGoogle(redirectUri, { error: 'access_denied', state }));",
     "return toGoogle(redirectUri, { error: 'access_denied', state });"),
    ("web/src/routes/google/authorize/decide/+server.ts", "return trackedDecision(event, LINK_DECISION.allow, toGoogle(redirectUri, { code, state }));", "return toGoogle(redirectUri, { code, state });"),
    ("web/src/lib/server/audience.ts", "  void trackPageView(hitOf(event),", "  void (hitOf(event),"),
]

def tests_pass() -> bool:
    return subprocess.run(["npm", "test"], cwd=SERVER, capture_output=True).returncode == 0

def compiles() -> bool:
    """Une mutation qui ne compile plus ne prouve rien (les essais tombent pour une autre raison)."""
    return subprocess.run(["npx", "tsc", "--noEmit", "-p", "tsconfig.test.json"], cwd=SERVER, capture_output=True).returncode == 0

# La charte du portail (web/src/lib/styles/charte.css), copie de celle d'isno-ui : chaque temoin est une liste de
# (fichier, texte d'origine, texte mute), appliques ensemble. Le controle doit refuser chacun.
CHARTE = "web/src/lib/styles/charte.css"
CHECK = "scripts/check-charte.mjs"
CHARTE_MUTATIONS = [
    # l'ancien proprietaire (OpenProfalux ui/src/styles/tokens.css, deplace dans isno-ui le 2026-12-14) : absent, refuse
    ("ancien chemin du proprietaire", [(CHECK, 'const OWNER_PATH = "src/styles/tokens.css";', 'const OWNER_PATH = "ui/src/styles/tokens.css";')]),
    # une copie retouchee a la main
    ("copie retouchee", [(CHARTE, "--radius:18px;", "--radius:19px;")]),
    # une copie reduite a son en-tete face a un proprietaire vide : egales, le refus du vide doit les arreter
    ("copie et proprietaire vides", [(CHARTE, "", None), (CHECK, "const owner = await res.text();", 'const owner = ""; await res.text();')]),
]

def charte_fails(build: bool) -> bool:
    """Le controle refuse-t-il ? Par le build du web (l'appel lui-meme est alors verifie) ou par le script seul."""
    cmd, cwd = (["npm", "run", "build"], "web") if build else (["node", CHECK], ".")
    return subprocess.run(cmd, cwd=cwd, capture_output=True).returncode != 0

def charte_witness(name: str, edits: list, build: bool) -> bool:
    """Applique les remplacements, lance le controle, remet les fichiers. Vrai si la mutation survit.
    Un texte mute None garde l'en-tete du fichier (ses 4 premieres lignes) et retire le reste."""
    saved = {f: pathlib.Path(f).read_text() for f, _, _ in edits}
    try:
        for f, o, n in edits:
            p = pathlib.Path(f); src = p.read_text()
            if n is None:
                p.write_text("\n".join(src.split("\n")[:4]) + "\n"); continue
            if src.count(o) != 1:
                print(f"{f} : motif introuvable ou multiple : {o[:70]!r}"); return True
            p.write_text(src.replace(o, n))
        survived = not charte_fails(build)
    finally:
        for f, src in saved.items(): pathlib.Path(f).write_text(src)
    print(f"{'SURVIT' if survived else 'attrape'} : charte{' (par le build du web)' if build else ''} : {name}")
    return survived

if not tests_pass():
    print("les essais echouent sur le code d'origine"); sys.exit(1)
if charte_fails(build=False):
    print("le controle de la charte echoue sur la copie d'origine"); sys.exit(1)
bad = 0
for path, old, new in MUTATIONS:
    p = pathlib.Path(path); src = p.read_text()
    olds, news = old.split(SEP), new.split(SEP)
    if any(src.count(o) != 1 for o in olds):
        print(f"{path} : motif introuvable ou multiple : {old.strip()[:70]!r}"); bad = 1; continue
    mutated = src
    for o, n in zip(olds, news): mutated = mutated.replace(o, n)
    p.write_text(mutated)
    try:
        if not compiles():
            print(f"NE COMPILE PAS : {path} : {olds[-1].strip()[:80]}"); bad = 1; continue
        survived = tests_pass()
    finally:
        p.write_text(src)
    print(f"{'SURVIT' if survived else 'attrape'} : {path} : {olds[-1].strip()[:80]}")
    bad |= survived
for name, edits in CHARTE_MUTATIONS:
    bad |= charte_witness(name, edits, build=False)
# l'APPEL : une copie retouchee doit faire echouer « npm run build » du web. Si package.json n'appelle plus le
# controle, vite construit sans broncher et ce temoin survit.
bad |= charte_witness("copie retouchee", CHARTE_MUTATIONS[1][1], build=True)
sys.exit(bad)
