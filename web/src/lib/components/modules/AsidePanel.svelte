<script lang="ts">
  // Une carte de la colonne d'informations (page Appareils) : ce que le module montre d'abord, et ses reglages
  // derriere une roue, dans le panneau de module habituel. Le cadre est le meme pour tous les modules ; seul
  // le contenu vient du module.
  import ModuleBlocks from './ModuleBlocks.svelte';
  import ModulePanel from './ModulePanel.svelte';
  import GearIcon from '#lib/components/ui/GearIcon.svelte';
  import { MODULE_TEXT } from '#lib/module-text.ts';
  import type { Lang } from '#lib/i18n.ts';
  import { PANEL_SCOPE, type PanelData } from '#lib/module-view.ts';

  /** `place` : le nom du boitier, quand le compte en a plusieurs (sinon rien). */
  interface Props { panel: PanelData; boxId: string; place: string | null; lang: Lang; }
  const { panel: p, boxId, place, lang }: Props = $props();
  const m = $derived(MODULE_TEXT[lang]);
  let open = $state(false);
  // telephone : le premier bloc (l'essentiel) reste visible, la suite se deplie ; PC : tout est ouvert
  let more = $state(false);
  const first = $derived(p.blocks.slice(0, 1));
  const rest = $derived(p.blocks.slice(1));
</script>

<!-- meme en-tete qu'un boitier de la page (nom, precision, roue a droite, filet dessous) : un seul dessin de titre -->
<section class="appareil-group" data-aside={`${p.plugin}/${p.id}`}>
  <div class="grp-head">
    <span class="grp-name">{p.label}</span>
    {#if place}<span class="grp-sub">{place}</span>{/if}
    <span style="flex:1"></span>
    {#if p.fields.length}
      <button type="button" class={['gear', { on: open }]} aria-expanded={open} title={m.settings} aria-label={m.settings} onclick={() => { open = !open; }}><GearIcon /></button>
    {/if}
  </div>
  <div class="aside-body">
    {#if open}<ModulePanel panel={{ ...p, label: m.settings, blocks: [] }} scope={PANEL_SCOPE.box} {boxId} {lang} />{/if}
    {#if first.length}<ModuleBlocks blocks={first} {lang} />{/if}
    {#if rest.length}
      <div class={['aside-more', { shown: more }]}><ModuleBlocks blocks={rest} {lang} /></div>
      <button type="button" class="aside-toggle" aria-expanded={more} onclick={() => { more = !more; }}>
        {more ? m.showLess : m.showMore}
        <svg class={{ up: more }} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>
      </button>
    {/if}
  </div>
</section>

<style>
  .aside-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: .8rem; }
  .aside-toggle { display: none; align-items: center; justify-content: center; gap: .4rem; min-height: 40px; border: 1px solid var(--border); border-radius: var(--radius-btn); background: transparent; color: var(--text-muted); font: inherit; font-size: .85rem; cursor: pointer; }
  .aside-toggle svg { width: 1rem; height: 1rem; transition: transform .15s ease; }
  .aside-toggle svg.up { transform: rotate(180deg); }
  @media (prefers-reduced-motion: reduce) { .aside-toggle svg { transition: none; } }
  /* meme seuil que la mise en page de la page Appareils : en dessous, la colonne passe au-dessus de la liste */
  @media (max-width: 979px) {
    .aside-more:not(.shown) { display: none; }
    .aside-toggle { display: inline-flex; }
  }
  .gear.on { color: var(--accent); border-color: var(--accent-line); }
</style>
