<script lang="ts">
  // Un panneau de module, sous un appareil ou sur la page d'un boitier : son titre (et « inclus » quand il
  // depend d'une option du compte), ses reglages dessines par l'ecran de reglages partage, et ses blocs a
  // cote. Le cadre est le meme pour tous les modules ; seul le contenu vient du module. Enregistrer passe par
  // le portail (droit, boitier du compte, valeurs verifiees), puis la page se relit (les blocs changent).
  import SettingsForm from '@isno-open/plugin-host/svelte/SettingsForm.svelte';
  import type { SettingValue } from '@opencloudapp/core/plugin-contract.js';
  import ModuleBlocks from './ModuleBlocks.svelte';
  import { postJson, field } from '#lib/api.ts';
  import { MODULE_TEXT } from '#lib/module-text.ts';
  import type { Lang } from '#lib/i18n.ts';
  import type { PanelData, PanelScope } from '#lib/module-view.ts';
  import { invalidateAll } from '$app/navigation';

  interface Props { panel: PanelData; scope: PanelScope; boxId: string; slug?: string; lang: Lang; }
  const { panel: p, scope, boxId, slug = '', lang }: Props = $props();
  const m = $derived(MODULE_TEXT[lang]);

  // valeurs du formulaire : celles du module, ou celles remplies par « ma position » (le formulaire est alors
  // redessine avec elles, rien n'est enregistre avant « Enregistrer »)
  const initial = (): Record<string, SettingValue> => ({ ...p.values });
  let values = $state<Record<string, SettingValue>>(initial());
  let formKey = $state(0);
  let message = $state('');

  async function save(v: Record<string, SettingValue>): Promise<boolean> {
    message = '';
    const r = await postJson('/api/module/panel', { scope, plugin: p.plugin, panel: p.id, device_id: boxId, slug, values: v, lang }, m.saveError, (b) => b);
    const said = field(r.ok ? r.data : r.body, 'message');
    if (typeof said === 'string' && said) message = said; else if (!r.ok) message = r.error;
    // enregistre : le formulaire reprend les valeurs que le module a gardees (il a pu les borner ou en changer)
    if (r.ok) { await invalidateAll(); values = { ...p.values }; formKey++; }
    return r.ok;
  }

  /** Decimales gardees d'une position : environ 10 m, bien assez pour le soleil. */
  const GEO_DECIMALS = 4;
  function locate(): void {
    const geo = p.geo;
    if (!geo) return;
    if (!('geolocation' in navigator)) { message = m.geoUnavailable; return; }
    message = m.geoWaiting;
    navigator.geolocation.getCurrentPosition((pos) => {
      values = { ...values, [geo.lat]: pos.coords.latitude.toFixed(GEO_DECIMALS), [geo.lon]: pos.coords.longitude.toFixed(GEO_DECIMALS) };
      formKey++;
      message = m.geoFilled;
    }, () => { message = m.geoRefused; });
  }
</script>

<section class="mod-panel" data-module-panel={`${p.plugin}/${p.id}`}>
  <div class="mod-head">
    <h4>{p.label}</h4>
    {#if p.withOption && p.included}<span class="pill inc">{m.included}</span>{/if}
  </div>
  {#if p.hint}<p class="note">{p.hint}</p>{/if}
  {#if !p.included}
    <p class="note">{m.notIncluded}</p>
  {:else}
    <div class="mod-grid">
      {#if p.fields.length}
        <div class="mod-form">
          {#key formKey}
            <SettingsForm fields={p.fields} {values} {lang} onSave={save} idPrefix={`mod-${p.plugin}-${p.id}-${boxId}-${slug}`} />
          {/key}
          {#if p.geo}<button type="button" class="btn sm" data-geo onclick={locate}>{m.geoUse}</button>{/if}
          {#if message}<p class="note" role="status">{message}</p>{/if}
        </div>
      {/if}
      {#if p.blocks.length}<ModuleBlocks blocks={p.blocks} {lang} />{/if}
    </div>
  {/if}
</section>

<style>
  .mod-panel { display: grid; gap: .8rem; padding-top: .9rem; border-top: 1px solid var(--border-soft); }
  .mod-head { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  .mod-head h4 { margin: 0; font-size: .95rem; font-weight: 650; }
  .inc { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }
  .mod-panel .note { margin: 0; }
  .mod-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); gap: 1rem; }
  .mod-form { display: grid; gap: .6rem; align-content: start; justify-items: start; }
  /* l'ecran de reglages partage, aux couleurs du portail (comme les reglages d'un appareil) */
  .mod-form { --oph-border: var(--border); --oph-input: var(--bg-elev); --oph-muted: var(--text-muted); --oph-danger: var(--danger); --oph-accent: var(--accent); }
</style>
