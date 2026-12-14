<script lang="ts">
  // Carte d'un appareil d'un type connu, pour le PILOTER (ses reglages sont a part : DeviceEdit) : ses CONTROLES, tels que sa famille les declare dans le
  // vocabulaire fixe par le coeur (family-contract.ts). Le cadre est le meme pour tous (DeviceFrame) ;
  // seul le contenu, venu de la declaration, change. Le relais recoit la commande et la famille la
  // traduit pour le boitier.
  import { CONTROL, type ControlDecl, type ControlValue } from '@opencloudapp/core/family-contract.js';
  import { t, type Lang } from '#lib/i18n.ts';
  import { postJson, ignoreBody } from '#lib/api.ts';
  import type { KnownAppareil } from '#lib/types.ts';
  import type { Snippet } from 'svelte';
  import DeviceFrame from './DeviceFrame.svelte';
  import KeyValue from '#lib/components/ui/KeyValue.svelte';
  import IconMark from '#lib/components/ui/IconMark.svelte';

  /** `notes` : l'etat que les modules posent sur l'appareil (ex. « suit le soleil · ferme a 17:09 ») */
  interface Props { appareil: KnownAppareil; boitierName: string; lang: Lang; grouped?: boolean; grip?: Snippet; notes?: readonly string[]; }
  const { appareil: a, boitierName, lang, grouped = false, grip, notes = [] }: Props = $props();
  const s = $derived(t(lang));
  const SENDING_MS = 400;   // retour visuel du bouton presse

  const shown = $derived(a.kind.controls.filter((c) => !a.hidden.includes(c.id)));
  const actions = $derived(shown.filter((c) => c.kind === CONTROL.action));
  const position = $derived(shown.find((c) => c.kind === CONTROL.position));
  const others = $derived(shown.filter((c) => c.kind !== CONTROL.action && c.kind !== CONTROL.position));
  const num = (v: ControlValue | undefined): number | null => (typeof v === 'number' ? v : null);
  // la valeur de position est une FERMETURE (family-contract : 0 = ouvert, 100 = ferme) ; la barre la
  // montre telle quelle (pleine = fermee), le libelle parle en ouverture (posState)
  const closure = $derived(position ? num(a.values[position.id]) : null);
  const PERCENT_FULL = 100;
  const opening = $derived(closure === null ? null : PERCENT_FULL - closure);
  // sens de la derniere course vue : un volet qui monte se dit « ouvert a x % », qui descend « ferme a
  // x % » ; au repos, le libelle garde le sens de sa derniere course (au chargement : ferme a x %)
  let rising = $state(false);
  let lastClosure: number | null = null;   // pas reactif : seulement compare a la nouvelle valeur
  $effect(() => {
    const c = closure;
    if (c !== null && lastClosure !== null && c !== lastClosure) rising = c < lastClosure;
    lastClosure = c;
  });

  let sending = $state<string | null>(null);
  // action a confirmer (ex. supprimer) : la question s'affiche dans la carte, pas dans une boite du navigateur
  let asking = $state<string | null>(null);
  async function send(control: string, value: ControlValue | null = null): Promise<void> {
    sending = control;
    await postJson('/api/cmd', { device_id: a.boitierId, slug: a.slug, control, value }, s.netErr, ignoreBody);
    setTimeout(() => { sending = null; }, SENDING_MS);
  }
  const reading = (c: ControlDecl): string => {
    const v = a.values[c.id];
    if (v === undefined) return s.unknownValue;
    const unit = 'unit' in c && c.unit ? ` ${c.unit}` : '';
    return typeof v === 'boolean' ? (v ? s.on : s.off) : `${v}${unit}`;
  };
  const alerting = (c: ControlDecl): boolean => {
    const v = num(a.values[c.id]);
    return c.kind === CONTROL.reading && v !== null && ((c.alertBelow !== undefined && v < c.alertBelow) || (c.alertAbove !== undefined && v > c.alertAbove));
  };
</script>

<DeviceFrame {lang} name={a.name} boxId={a.boitierId} boxName={boitierName} online={a.online} {grouped} {grip}>
  {#snippet icon()}
    <IconMark icon={a.kind.icon} label={a.kind.label[lang]} />
  {/snippet}
  {#if actions.length}
    <div class="dpad" data-device={a.boitierId} data-slug={a.slug}>
      {#each actions as c (c.id)}
        <button type="button" class={{ sending: sending === c.id }} data-action={c.id} title={c.label[lang]} aria-label={c.label[lang]} disabled={!a.online}
          onclick={() => { if (c.kind === CONTROL.action && c.confirm) asking = c.id; else void send(c.id); }}>
          <!-- comme sur le boitier : le symbole, et le libelle dessous -->
          {#if c.kind === CONTROL.action && c.icon}<span class="sym"><IconMark icon={c.icon} label={c.label[lang]} /></span>{/if}<span class="lbl">{c.label[lang]}</span>
        </button>
      {/each}
    </div>
  {/if}
  {#each actions as c (c.id)}
    {#if asking === c.id && c.kind === CONTROL.action && c.confirm}
      <div class="ask" data-ask={c.id}>
        <p class="note">{c.confirm[lang]}</p>
        <button type="button" class="btn danger sm" data-confirm={c.id} onclick={() => { asking = null; void send(c.id); }}>{c.label[lang]}</button>
        <button type="button" class="btn ghost sm" onclick={() => { asking = null; }}>{s.cancel}</button>
      </div>
    {/if}
  {/each}
  {#if position}
    <!-- UNE barre, comme sur le boitier : elle montre la FERMETURE (pleine = ferme) et sa poignee ; si la
         position se regle, un curseur invisible la recouvre (clic, glisser, clavier), sans seconde barre. -->
    <div class="position">
      <div class={['gauge', { disabled: !a.online }]} style={`--p:${closure ?? 50}`} title={opening !== null ? s.posState(opening, rising) : undefined}>
        <span class="fill"></span><span class="handle"></span>
        {#if position.kind === CONTROL.position && position.settable}
          <input class="pos-range" type="range" min="0" max="100" step="1" value={closure ?? 50} aria-label={position.label[lang]} data-control={position.id}
            disabled={!a.online} onchange={(e) => send(position.id, Number(e.currentTarget.value))} />
        {/if}
      </div>
      <span class="pos-label">{opening === null ? s.posUnknown : s.posState(opening, rising)}</span>
    </div>
  {/if}
  {#each others as c (c.id)}
    {#if c.kind === CONTROL.toggle}
      <label class="ctl-toggle"><input type="checkbox" checked={a.values[c.id] === true} disabled={!a.online} data-control={c.id}
        onchange={(e) => send(c.id, e.currentTarget.checked)} /> {c.label[lang]}</label>
    {:else if c.kind === CONTROL.setpoint}
      <label class="ctl-setpoint">{c.label[lang]}
        <input type="number" min={c.min} max={c.max} step={c.step} value={num(a.values[c.id]) ?? ''} disabled={!a.online} data-control={c.id}
          onchange={(e) => send(c.id, Number(e.currentTarget.value))} /> {c.unit}</label>
    {:else}
      <div class={['ctl-reading', { alert: alerting(c) }]}><KeyValue label={c.label[lang]} value={reading(c)} /></div>
    {/if}
  {/each}
  {#each notes as n, i (i)}<p class="dev-note" data-note>{n}</p>{/each}
</DeviceFrame>

<style>
  .ask { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin-top: .6rem; }
  .ask .note { flex-basis: 100%; margin: 0; }
  .pos-range { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  .pos-range:disabled { cursor: not-allowed; }
  .gauge:has(.pos-range:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .ctl-toggle, .ctl-setpoint { display: flex; gap: 0.5rem; align-items: center; }
  .ctl-setpoint input { width: 5rem; }
  .ctl-reading.alert { color: var(--danger); }
  .dev-note { margin: 0; font-size: .78rem; color: var(--text-muted); }
</style>
