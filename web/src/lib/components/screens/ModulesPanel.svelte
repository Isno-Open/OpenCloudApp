<script lang="ts">
  // Page Compte, « Modules » (lecture seule) : chaque option declaree par un module, et ce que le compte en a
  // aujourd'hui (« inclus » ou « non inclus »), selon son offre et la base de l'instance.
  import Panel from '#lib/components/ui/Panel.svelte';
  import { t, type Lang } from '#lib/i18n.ts';
  import { MODULE_TEXT } from '#lib/module-text.ts';
  import type { AccountModules } from '#lib/module-view.ts';
  interface Props { options: AccountModules['options']; lang: Lang; }
  const { options, lang }: Props = $props();
  const m = $derived(MODULE_TEXT[lang]);
  const s = $derived(t(lang));
</script>

<Panel title={m.modulesTitle} readonlyLabel={s.readonly} spaced>
  {#if options.length}
    <ul class="mods">
      {#each options as o (o.id)}
        <li data-option={o.id}>
          <b>{o.label}</b>
          <span class={['pill', 'st', { inc: o.included }]}>{o.included ? m.included : m.notIncludedShort}</span>
          {#if o.description}<span class="d">{o.description}</span>{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="note">{m.modulesEmpty}</p>
  {/if}
</Panel>

<style>
  .mods { display: grid; gap: .55rem; margin: .2rem 0 0; padding: 0; list-style: none; }
  .mods li { display: grid; grid-template-columns: 1fr auto; gap: .15rem .7rem; align-items: center; padding: .6rem .7rem; border: 1px solid var(--border-soft); border-radius: var(--radius-sm); background: var(--surface-2); }
  .mods b { font-size: .9rem; }
  .mods .d { grid-column: 1; font-size: .8rem; color: var(--text-muted); }
  .mods .st { grid-row: 1 / span 2; grid-column: 2; }
  .inc { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 40%, var(--border)); }
</style>
