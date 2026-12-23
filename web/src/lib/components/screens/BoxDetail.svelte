<script lang="ts">
  // Ecran d'un boitier : onglets Configuration (lecture seule), Appareils (les reglages de chacun), un
  // onglet par groupe d'appareils et par liste que declare sa famille (ex. Telecommandes, Horaires), et
  // Gerer (renommer, supprimer avec confirmation dans la page).
  import KeyValue from '#lib/components/ui/KeyValue.svelte';
  import Field from '#lib/components/ui/Field.svelte';
  import ErrorText from '#lib/components/ui/ErrorText.svelte';
  import SubTabs from '#lib/components/ui/SubTabs.svelte';
  import { t, ROUTES, type Lang } from '#lib/i18n.ts';
  import { postJson, ignoreBody, field } from '#lib/api.ts';
  import { BOX_NAME_ERROR } from '#lib/box-name.ts';
  import type { Appareil, Boitier } from '#lib/types.ts';
  import { isKnownAppareil } from '#lib/types.ts';
  import { KIND_PLACE } from '@opencloudapp/core/family-contract.js';
  import UnofficialNotice from '#lib/components/devices/UnofficialNotice.svelte';
  import DeviceCard from '#lib/components/devices/DeviceCard.svelte';
  import DeviceList from '#lib/components/devices/DeviceList.svelte';
  import BoxListEditor from '#lib/components/lists/BoxListEditor.svelte';
  import ModulePanel from '#lib/components/modules/ModulePanel.svelte';
  import { PANEL_SCOPE, type PanelData, type ModulePageData } from '#lib/module-view.ts';
  import ModuleBlocks from '#lib/components/modules/ModuleBlocks.svelte';
  import type { DeviceModules } from '#lib/types.ts';
  import { relativeTime } from '#lib/time.ts';
  import { invalidateAll } from '$app/navigation';
  import { liveRefresh } from '#lib/live-refresh.ts';

  /** modules : les panneaux de modules de chaque appareil (par identifiant sur le boitier) ; boxModules : ceux du
   *  boitier, dans l'onglet Gerer */
  interface Props { boitier: Boitier; appareils: readonly Appareil[]; modules: DeviceModules; boxModules: readonly PanelData[];
    /** pages de modules propres au boitier : un onglet chacune, avant Gerer */
    modulePages: readonly ModulePageData[]; lang: Lang; now: number; }
  const { boitier: b, appareils, modules, boxModules, modulePages, lang, now }: Props = $props();
  const s = $derived(t(lang));
  // action du boitier entier (mise a jour, retour a la version precedente) : confirmation dans la page
  // (pas de confirm() du navigateur), puis commande au relais, que la famille traduit
  let asking = $state<string | null>(null);
  let actionMsg = $state('');
  async function runAction(id: string): Promise<void> {
    asking = null;
    const r = await postJson('/api/cmd', { device_id: b.id, control: id }, s.actionError, ignoreBody);
    actionMsg = r.ok ? s.actionSent : s.actionError;
    if (r.ok) watchUntil = Date.now() + WATCH_MS;
  }

  // Le portail ne pousse pas l'etat des boitiers : la page le relit tant qu'une installation est en
  // cours, puis WATCH_MS encore apres l'avoir vue (le boitier annonce la fin AVANT de redemarrer : la
  // nouvelle version n'arrive qu'ensuite), et WATCH_MS apres une action lancee d'ici. Valable aussi pour
  // une installation lancee de HA ou du boitier. Elle s'arrete seule : une page laissee ouverte
  // n'interroge pas le serveur pour rien.
  const POLL_MS = 3000, WATCH_MS = 3 * 60 * 1000;
  let watchUntil = $state(0);   // pose par une action lancee d'ici
  let seenUntil = 0;            // prolonge a chaque installation vue (pas reactif : relu par le minuteur)
  const watching = (): boolean => {
    if (b.installing) seenUntil = Date.now() + WATCH_MS;
    return !!b.installing || Math.max(watchUntil, seenUntil) > Date.now();
  };
  // les cartes des appareils du boitier suivent leur position en direct, comme sur l'accueil
  $effect(() => liveRefresh());
  $effect(() => {
    void watchUntil;
    if (!watching()) return;
    const timer = setInterval(() => {
      if (!watching()) { clearInterval(timer); return; }
      void invalidateAll();
    }, POLL_MS);
    return () => clearInterval(timer);
  });

  // fichier du boitier (sa sauvegarde) : demande au boitier par le portail, qui le remet sans le garder ;
  // l'erreur s'affiche dans la page (le lien direct telechargerait le message d'erreur comme fichier)
  let fileBusy = $state<string | null>(null);
  let fileMsg = $state('');
  async function download(id: string): Promise<void> {
    fileBusy = id; fileMsg = s.fileWaiting;
    try {
      const r = await fetch(`/api/boitier/file?device_id=${encodeURIComponent(b.id)}&file=${encodeURIComponent(id)}`);
      if (!r.ok) {
        const body: unknown = await r.json().catch(() => null);
        const why = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : '';
        fileMsg = why ? `${s.fileError} (${why})` : s.fileError;
        return;
      }
      const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? `${id}.json`;
      const href = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = href; a.download = name; a.click();
      URL.revokeObjectURL(href);
      fileMsg = s.fileDone;
    } catch { fileMsg = s.fileError; }
    finally { fileBusy = null; }
  }

  const TAB = { cfg: 'cfg', devices: 'devices', manage: 'manage' } as const;
  // ancre de l'onglet d'une liste : prefixee par un signe qu'aucun identifiant de type ne porte, pour ne
  // jamais tomber sur un onglet fixe ni sur celui d'un groupe d'appareils
  const listTab = (id: string): string => `liste:${id}`;
  // ancre de l'onglet d'une page de module : meme principe, son propre signe
  const pageTab = (p: ModulePageData): string => `module:${p.plugin}:${p.id}`;
  // un panneau de module range sous une liste (declaree `list`) va dans son onglet, si le boitier la gere ; sinon,
  // a sa place ordinaire (reglage de l'appareil, onglet Gerer). null : place ordinaire.
  const usable = $derived(new Set((b.lists ?? []).filter((l) => !l.missing).map((l) => l.id)));
  // un panneau qui a sa page (`tab`) n'est pas sur la page du boitier : sa place est la page du menu du haut,
  // qui regroupe ses panneaux de tous les boitiers ; le signe `page:` ne correspond a aucun endroit d'ici
  // un panneau de la colonne d'informations (page Appareils) n'est pas sur la page du boitier
  const placeOf = (p: PanelData): string | null =>
    p.aside ? 'aside' : p.list !== null && usable.has(p.list) ? p.list : null;
  const boxPanelsIn = (list: string | null): PanelData[] => boxModules.filter((p) => placeOf(p) === list);
  const devicePanelsIn = (list: string | null): DeviceModules =>
    Object.fromEntries(Object.entries(modules).map(([slug, m]) => [slug, { panels: m.panels.filter((p) => placeOf(p) === list), badges: m.badges }]));
  let tab = $state<string>(TAB.cfg);
  // appareils que la famille range sur la page du boitier : un onglet par groupe (ex. Telecommandes),
  // dans l'ordre ou ils apparaissent
  const groups = $derived.by(() => {
    const out: { id: string; label: string; hint: string | null; items: Appareil[] }[] = [];
    for (const a of appareils) {
      if (a.kind?.place !== KIND_PLACE.box || !a.kind.group) continue;
      const label = a.kind.group[lang];
      let g = out.find((x) => x.label === label);
      // ancre de l'onglet : le type de sa premiere carte (lisible dans l'adresse, stable)
      if (!g) { g = { id: a.kind.id, label, hint: a.kind.hint ? a.kind.hint[lang] : null, items: [] }; out.push(g); }
      g.items.push(a);
    }
    return out;
  });
  // l'action qui installe la derniere version (declaree par la famille), quand elle est possible : la
  // page la propose aussi dans l'onglet d'une liste que le firmware du boitier ne gere pas encore
  const updateAction = $derived(b.actions?.find((a) => a.update === true) ?? null);
  const initialName = (): string => b.name;
  let name = $state(initialName());
  let confirming = $state(false);
  let error = $state<string | null>(null);

  async function rename(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    error = null;
    const r = await postJson('/api/boitier/rename', { device_id: b.id, name: n }, s.renameError, ignoreBody);
    if (r.ok) location.reload(); else error = field(r.body, 'error') === BOX_NAME_ERROR.taken ? s.nameTaken(n) : r.error;
  }
  async function remove(): Promise<void> {
    error = null;
    const r = await postJson('/api/boitier/delete', { device_id: b.id }, s.deleteError, ignoreBody);
    if (r.ok) location.href = ROUTES.appareils[lang]; else error = r.error;
  }
</script>

<SubTabs label={s.tabConfig} bind:current={tab} items={[{ id: TAB.cfg, label: s.tabConfig }, { id: TAB.devices, label: s.tabDevices }, ...groups.map((g) => ({ id: g.id, label: g.label })),
  ...(b.lists ?? []).map((l) => ({ id: listTab(l.id), label: l.label[lang] })), ...modulePages.map((p) => ({ id: pageTab(p), label: p.label })),
  { id: TAB.manage, label: s.tabManage }]} />

<!-- les pages de modules propres au boitier (ex. Suivi), dessinees par les blocs partages -->
{#each modulePages as p (pageTab(p))}
  <div class="subpanel" data-panel={pageTab(p)} hidden={tab !== pageTab(p)}>
    {#if p.lead}<p class="note group-hint">{p.lead}</p>{/if}
    <ModuleBlocks blocks={p.blocks} {lang} page={{ plugin: p.plugin, id: p.id }} />
  </div>
{/each}

<!-- les listes que le boitier garde (programmes horaires...), dessinees depuis le schema de sa famille -->
{#each b.lists ?? [] as l (l.id)}
  <div class="subpanel" data-panel={listTab(l.id)} hidden={tab !== listTab(l.id)}>
    {#if l.missing}
      <!-- le firmware du boitier ne gere pas cette liste : la version qui l'apporte, et de quoi l'installer -->
      <div class="panel" data-list-unsupported={l.id}>
        <h3>{s.featureMissingTitle}</h3>
        <p class="note">{s.featureMissing(l.missing.since, l.missing.firmware)}</p>
        {#if b.installing}
          <p class="note" role="status" data-installing>{s.installing(b.installing.percent)}</p>
        {:else if updateAction}
          <div class="panel-actions">{@render boxAction(updateAction)}</div>
          {#if actionMsg}<p class="note" role="status">{actionMsg}</p>{/if}
        {/if}
      </div>
    {:else}
      <BoxListEditor list={l} boxId={b.id} online={b.online} {lang} />
      <!-- les modules qui travaillent sur cette liste (ex. Soleil et meteo sur les horaires) : le boitier, puis chaque appareil -->
      {#each boxPanelsIn(l.id) as p (`${p.plugin}/${p.id}`)}
        <div class="panel box-module" data-list-module={p.id}><ModulePanel panel={p} scope={PANEL_SCOPE.box} boxId={b.id} {lang} /></div>
      {/each}
      {#if Object.values(devicePanelsIn(l.id)).some((m) => m.panels.length > 0)}
        <div class="list-devices" data-list-devices={l.id}><DeviceList {appareils} modules={devicePanelsIn(l.id)} panelsOnly {lang} /></div>
      {/if}
    {/if}
  </div>
{/each}

<!-- une action du boitier entier, avec sa confirmation dans la page : la meme partout ou elle apparait -->
{#snippet boxAction(act: NonNullable<Boitier['actions']>[number])}
  <div class="box-action" data-box-action={act.id}>
    {#if asking === act.id}
      {#if act.confirm}<p class="note">{act.confirm[lang]}</p>{/if}
      <button type="button" class="btn" data-confirm={act.id} onclick={() => runAction(act.id)}>{s.confirmAction}</button>
      <button type="button" class="btn ghost" onclick={() => { asking = null; }}>{s.cancel}</button>
    {:else}
      <button type="button" class="btn" data-ask={act.id} disabled={!b.online} onclick={() => { asking = act.confirm ? act.id : null; if (!act.confirm) runAction(act.id); }}>{act.label[lang]}</button>
    {/if}
  </div>
{/snippet}

{#each groups as g (g.id)}
  <div class="subpanel" data-panel={g.id} hidden={tab !== g.id}>
    {#if g.hint}<p class="note group-hint" data-group-hint={g.id}>{g.hint}</p>{/if}
    <div class="hw-grid">
      {#each g.items as a (a.id)}
        {#if isKnownAppareil(a)}<DeviceCard appareil={a} boitierName={b.name} {lang} grouped />{/if}
      {/each}
    </div>
  </div>
{/each}

<!-- les reglages de chaque appareil (le pilotage reste sur les cartes) -->
<div class="subpanel" data-panel={TAB.devices} hidden={tab !== TAB.devices}>
  <p class="note group-hint">{s.tabDevicesHint}</p>
  <DeviceList {appareils} modules={devicePanelsIn(null)} {lang} />
</div>

<div class="subpanel" data-panel={TAB.cfg} hidden={tab !== TAB.cfg}>
  {#if b.unofficial}<UnofficialNotice notice={b.unofficial} {lang} />{/if}
  <div class="cfg-grid">
    <div class="panel">
      <h3>{s.availability} <span class="ro">{s.readonly}</span></h3>
      <KeyValue label={s.state} value={s.presence(b.online, b.cloudDisabled)} />
      <KeyValue label={s.cloudMode} value={s.cloudModeValue(b.online, b.cloudDisabled)} />
      {#if !b.online && b.lastSeenAt !== null}<KeyValue label={s.lastSeenLabel} value={relativeTime(b.lastSeenAt, now, lang)} />{/if}
      {#if b.uptimeS != null}<KeyValue label={s.since} value={s.uptimeValue(b.uptimeS)} />{:else if b.uptime}<KeyValue label={s.since} value={b.uptime} />{/if}
      {#if b.lastReset}<KeyValue label={s.lastReset} value={b.lastReset[lang]} />{/if}
      {#if b.wifi?.rssiDbm != null}<KeyValue label={s.wifiSignal} value={`${b.wifi.rssiDbm} dBm`} mono />{/if}
      {#if b.wifi?.ssid}<KeyValue label={s.wifiNetwork} value={b.wifi.ssid} />{/if}
      {#if b.wifi?.ip}<KeyValue label={s.ipAddress} value={b.wifi.ip} mono />{/if}
      {#if b.broker}<KeyValue label={s.localBroker} value={b.broker} mono />{/if}
      {#if b.memory}<KeyValue label={s.memory} value={s.memoryValue(b.memory.free, b.memory.min)} />{/if}
      {#if b.radios}<KeyValue label={s.radios} value={b.radios} />{/if}
      {#if b.installing}
        <KeyValue label={s.firmware}><span role="status" data-installing>{s.installing(b.installing.percent)}</span></KeyValue>
      {:else}
        <KeyValue label={s.firmware}><span style={b.updateAvailable ? 'color:var(--warn)' : undefined}>{b.updateAvailable ? s.updateAvailable : s.upToDate}</span></KeyValue>
      {/if}
      {#if b.trial}<KeyValue label={s.state} value={s.onTrial} />{/if}
      {#if b.previous}<KeyValue label={s.previousVersion} value={b.previous} mono />{/if}
      <!-- pendant une installation, le boitier ne prend pas d'autre action : l'etat les remplace -->
      {#if b.actions?.length && !b.installing}<div class="panel-actions">
      {#each b.actions ?? [] as act (act.id)}{@render boxAction(act)}{/each}
      </div>{/if}
      {#if actionMsg}<p class="note" role="status">{actionMsg}</p>{/if}
    </div>
    {#if b.files?.length}
      <div class="panel" data-box-files>
        <h3>{s.boxFiles}</h3>
        <p class="note">{s.boxFilesNote}</p>
        <div class="panel-actions">
        {#each b.files as f (f.id)}
          <button type="button" class="btn" data-file={f.id} disabled={!b.online || fileBusy !== null} onclick={() => download(f.id)}>{f.label[lang]}</button>
        {/each}
        </div>
        {#if fileMsg}<p class="note" role="status" data-file-msg>{fileMsg}</p>{/if}
      </div>
    {/if}
  </div>
</div>

<div class="subpanel" data-panel={TAB.manage} hidden={tab !== TAB.manage}>
  {#each boxPanelsIn(null) as p (`${p.plugin}/${p.id}`)}
    <div class="panel box-module"><ModulePanel panel={p} scope={PANEL_SCOPE.box} boxId={b.id} {lang} /></div>
  {/each}
  <form class="panel" id="renameForm" data-boitier={b.id} style="margin-bottom:.8rem" onsubmit={rename}>
    <h3>{s.boxName}</h3>
    <Field label={s.boxNameHint} forId="bx-name"><input id="bx-name" name="name" type="text" required bind:value={name} /></Field>
    <button class="btn primary" type="submit">{s.rename}</button>
  </form>
  <div class="danger-zone">
    <h3>{s.deleteTitle}</h3>
    <p class="note">{s.deleteNote}</p>
    {#if !confirming}
      <button class="btn danger" type="button" id="delBtn" style="margin-top:.5rem" onclick={() => { confirming = true; }}>{s.deleteBtn}</button>
    {:else}
      <div id="delConfirm" style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
        <span class="note" style="margin:0">{s.confirmDelete(b.name)}</span>
        <button class="btn danger sm" type="button" id="delYes" onclick={remove}>{s.yesDelete}</button>
        <button class="btn ghost sm" type="button" id="delCancel" onclick={() => { confirming = false; }}>{s.cancel}</button>
      </div>
    {/if}
  </div>
  <ErrorText error={error} />
</div>

<style>
  .group-hint { margin: 0 0 .8rem; max-width: 65ch; }
  .box-module { margin-bottom: .8rem; }
  .box-module[data-list-module] { margin-top: .8rem; }
  .list-devices { margin-top: .8rem; }
  .box-module :global(.mod-panel) { border-top: 0; padding-top: 0; }
</style>
