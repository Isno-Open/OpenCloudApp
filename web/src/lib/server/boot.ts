// Demarrage idempotent du coeur isno-cloud dans le process de l'app.
// - Toujours (meme avant l'installation) : CA et certificat du relais crees s'ils manquent.
// - Une fois l'instance configuree : store choisi initialise, admin seme, puis RECONCILIATION du broker
//   (certificat au nom de la config, broker installe et demarre par le superviseur) et relais branche sur
//   l'adresse interne du broker. Rien de tout cela ne doit casser le rendu des pages : on journalise.
import { init, getAccount, createAccount } from '@opencloudapp/core/store.js';
import { DEFAULT_CAP } from '@opencloudapp/core/entitlement.js';
import { startRelay, eraseRetained, kickBox } from '@opencloudapp/core/mqtt.js';
import { loadConfig, applyStoreEnv } from '@opencloudapp/core/config.js';
import { ensureCA, ensureRelayCert } from '@opencloudapp/core/pki.js';
import { prepareBroker, brokerInternal, applyBlockedBoxes } from '#lib/server/broker.ts';
import { loadBlocks, startBoxGuard } from '@opencloudapp/core/box-guard.js';
import { startOfficialVersions } from '@opencloudapp/core/official-versions.js';
import { loadPlugins, enabledPlugins } from '@opencloudapp/core/plugins.js';
import { startGoogleReporting, startGoogleUnlinking } from '#lib/server/google-report.ts';

const log = (what: string, e: unknown) => console.error(`[boot] ${what} :`, e instanceof Error ? e.message : e);

let started: Promise<void> | null = null;
export function boot(): Promise<void> {
  if (!started) started = (async () => {
    try { ensureCA(); ensureRelayCert(); } catch (e) { log('PKI', e); }
    const cfg = loadConfig();
    if (!cfg) return;                     // mode setup : pas de base tant que l'onboarding n'est pas fait
    applyStoreEnv(cfg);                   // pose MONGO_URL / DB_PATH avant l'import dynamique du store
    await init();
    // Premier operateur (installation ou semis) : cree s'il n'existe pas encore, jamais ecrase ensuite.
    if (cfg.operator && !(await getAccount(cfg.operator.email)))
      await createAccount(cfg.operator.email, cfg.operator.name, cfg.operator.passHash, DEFAULT_CAP, true);
    // les familles de boitiers viennent des plugins : chargees AVANT le relais, qui s'abonne a leurs racines
    startGoogleUnlinking();   // avant les plugins : un compte ferme pendant l'arret est retire des leur chargement
    try { await loadPlugins(enabledPlugins()); } catch (e) { log('plugins', e); }
    try { await loadBlocks(); } catch (e) { log('garde', e); }   // avant l'ACL du broker, qui les ecarte
    startBoxGuard({ apply: applyBlockedBoxes, erase: eraseRetained, kick: kickBox });
    try {
      const r = await prepareBroker(new URL(cfg.brokerPublicUrl).hostname);
      if (!r.ok) log('broker', r.error);
    } catch (e) { log('broker', e); }   // le relais se branche quand meme : le broker tourne peut-etre deja
    try {
      const internal = await brokerInternal();
      if ('error' in internal) log('relais', internal.error); else startRelay(internal.url);
    } catch (e) { log('relais', e); }
    startOfficialVersions();   // versions publiees des familles (inactif sans regle dans la configuration)
    startGoogleReporting();   // Report State vers Google sur mise a jour d'un boitier (inactif sans cle HomeGraph)
  })();
  return started;
}
