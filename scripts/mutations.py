#!/usr/bin/env python3
"""Temoins de mutation du coeur : chaque controle doit etre APPELE. On retire un appel (ou on le contourne), les
essais du serveur doivent echouer, puis on remet le fichier tel quel. Un temoin qui ne fait rien echouer fait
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
    ("server/src/module-surfaces.ts", "fields, ...asOption(v.option, where), ...asList(v.list, where), ...asTab(v.tab, where),", "fields, ...asOption(v.option, where), ...asList(v.list, where),"),
    ("server/src/module-surfaces.ts", "...asTab(v.tab, where), ...(geo", "...(geo"),
    ("server/src/module-surfaces.ts", "!str(v.title, SURFACE_LIMIT.short) || !isSky(v.sky) ||", "!str(v.title, SURFACE_LIMIT.short) ||"),
    ("server/src/module-surfaces.ts", "  if (!isObj(v) || typeof v.id !== \"string\" || !NAME_RE.test(v.id) || !isText(v.label)) throw new Error(`${at} : onglet invalide`);",
     "  if (!isObj(v) || typeof v.id !== \"string\" || !isText(v.label)) throw new Error(`${at} : onglet invalide`);"),
    ("server/src/module-surfaces.ts", "  if (!icon) throw new Error(`${at} : icone d'onglet invalide`);", "  if (!icon) return { tab: { id: v.id, label: v.label, icon: { glyph: \"?\" } } };"),
]

def tests_pass() -> bool:
    return subprocess.run(["npm", "test"], cwd=SERVER, capture_output=True).returncode == 0

def compiles() -> bool:
    """Une mutation qui ne compile plus ne prouve rien (les essais tombent pour une autre raison)."""
    return subprocess.run(["npx", "tsc", "--noEmit", "-p", "tsconfig.test.json"], cwd=SERVER, capture_output=True).returncode == 0

if not tests_pass():
    print("les essais echouent sur le code d'origine"); sys.exit(1)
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
sys.exit(bad)
