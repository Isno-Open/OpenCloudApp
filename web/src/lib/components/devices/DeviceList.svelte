<script lang="ts">
  // Les appareils d'un boitier, pour les REGLER : une ligne par appareil (icone du type, nom, type) et le
  // bouton qui deplie son edition sous la ligne. Meme forme que « Mes appareils » sur le boitier. Un
  // appareil dont aucun plugin ne declare le type n'a rien a regler : il n'est pas liste.
  import { t, type Lang } from '#lib/i18n.ts';
  import type { Appareil, DeviceModules } from '#lib/types.ts';
  import { isKnownAppareil } from '#lib/types.ts';
  import IconMark from '#lib/components/ui/IconMark.svelte';
  import DeviceEdit from './DeviceEdit.svelte';

  /** modules : les panneaux de modules par appareil (sous son edition) et leurs mots courts (sur sa ligne) */
  /** panelsOnly : seulement les appareils qui ont un panneau, et seulement leurs panneaux (onglet d'une liste) ;
   *  cards : une carte par appareil, deux par ligne, reglages ouverts (page d'un module) */
  interface Props { appareils: readonly Appareil[]; modules?: DeviceModules; panelsOnly?: boolean; cards?: boolean; lang: Lang; }
  const { appareils, modules = {}, panelsOnly = false, cards = false, lang }: Props = $props();
  const s = $derived(t(lang));
  // declaree AVANT `known` : le rendu serveur evalue `$derived` tout de suite
  /** Les panneaux d'un appareil : seulement une propriete PROPRE (un identifiant « constructor » n'herite de rien). */
  const of = (slug: string): DeviceModules[string] | undefined => (Object.hasOwn(modules, slug) ? modules[slug] : undefined);
  const known = $derived(appareils.filter(isKnownAppareil).filter((a) => !panelsOnly || (of(a.slug)?.panels.length ?? 0) > 0));
  let open = $state<string | null>(null);
</script>

<div class={['dev-list', { cards }]}>
  {#each known as a (a.id)}
    <div class="dev-block">
      <div class={['dev-row', { open: cards || open === a.id }]} data-row={a.slug}>
        <span class="dev-ico"><IconMark icon={a.kind.icon} label={a.kind.label[lang]} /></span>
        <div class="dev-text">
          <span class="dev-name"><b>{a.name}</b><span class="pill">{a.kind.label[lang]}</span>{#each of(a.slug)?.badges ?? [] as badge, i (i)}<span class="pill badge">{badge}</span>{/each}</span>
          {#if !a.online}<span class="dev-detail">{s.offline}</span>{/if}
        </div>
        {#if !cards}
          <button type="button" class={['btn', 'sm', { primary: open === a.id }]} aria-expanded={open === a.id} data-edit-toggle
            onclick={() => { open = open === a.id ? null : a.id; }}>{open === a.id ? s.editClose : s.editOpen}</button>
        {/if}
      </div>
      {#if cards || open === a.id}<DeviceEdit appareil={a} siblings={appareils} panels={of(a.slug)?.panels ?? []} {panelsOnly} {lang} />{/if}
    </div>
  {:else}
    <p class="note">{s.noDeviceToSet}</p>
  {/each}
</div>

<style>
  .dev-list { display: grid; gap: 9px; }
  .dev-row { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; padding: 11px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-2); }
  .dev-row.open { border-color: var(--accent-line); border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
  .dev-ico { font-size: 1.5rem; line-height: 1; display: inline-flex; color: var(--text-soft); }
  .dev-text { display: grid; gap: 2px; min-width: 0; }
  .dev-name { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .dev-detail { font-size: .8rem; color: var(--text-muted); }
  .badge { color: var(--warn); }
  /* cartes : deux par ligne, une seule sur un ecran etroit ; chaque carte a la hauteur de son contenu */
  .dev-list.cards { grid-template-columns: repeat(auto-fill, minmax(min(100%, 26rem), 1fr)); gap: 1rem; align-items: start; }
</style>
