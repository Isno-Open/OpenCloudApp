<script lang="ts">
  // Page d'un module (plugin) : son titre, « inclus » quand elle depend d'une option du compte, sa phrase
  // d'introduction, puis ses blocs. Le cadre est celui de toutes les pages ; le contenu vient du module.
  import CloudLayout from '#lib/components/layout/CloudLayout.svelte';
  import ModuleBlocks from '#lib/components/modules/ModuleBlocks.svelte';
  import { moduleHref, otherLang } from '#lib/i18n.ts';
  import { MODULE_TEXT } from '#lib/module-text.ts';
  import type { ModuleData } from '#lib/screen-data.ts';
  const { data }: { data: ModuleData } = $props();
  const m = $derived(MODULE_TEXT[data.lang]);
  const p = $derived(data.page);
</script>

<CloudLayout title={p.label} lang={data.lang} altUrl={moduleHref(p.plugin, p.id, otherLang(data.lang))} shell={data.shell}>
  <div class="page-head">
    <h1>{p.label}</h1>
    {#if p.withOption && p.included}<span class="pill inc">{m.included}</span>{/if}
  </div>
  {#if p.lead}<p class="lead">{p.lead}</p>{/if}
  {#if p.included}
    <ModuleBlocks blocks={p.blocks} lang={data.lang} page={{ plugin: p.plugin, id: p.id }} />
  {:else}
    <p class="note">{m.notIncluded}</p>
  {/if}
</CloudLayout>

<style>
  .inc { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }
</style>
