<script lang="ts">
  // Page du menu d'un onglet de module (ex. Soleil et meteo) : ses panneaux pour tous les boitiers du compte.
  // On y regle des volets, peu importe le boitier qui les porte : le nom du boitier n'apparait que s'il y en a
  // plusieurs (le panneau du boitier, l'emplacement par exemple, vaut pour lui seul).
  import CloudLayout from '#lib/components/layout/CloudLayout.svelte';
  import ModulePanel from '#lib/components/modules/ModulePanel.svelte';
  import DeviceList from '#lib/components/devices/DeviceList.svelte';
  import { moduleTabHref, otherLang } from '#lib/i18n.ts';
  import { PANEL_SCOPE } from '#lib/module-view.ts';
  import type { ModuleTabData } from '#lib/screen-data.ts';
  const { data }: { data: ModuleTabData } = $props();
  const several = $derived(data.boxes.length > 1);
</script>

<CloudLayout title={data.label} lang={data.lang} altUrl={moduleTabHref(data.tab, otherLang(data.lang))} shell={data.shell}>
  <div class="page-head"><h1>{data.label}</h1></div>
  {#each data.boxes as x (x.boitier.id)}
    <section class="module-tab-box" data-boitier={x.boitier.id}>
      {#if several}<h2>{x.boitier.name}</h2>{/if}
      {#each x.boxModules as p (`${p.plugin}/${p.id}`)}
        <div class="panel box-module"><ModulePanel panel={p} scope={PANEL_SCOPE.box} boxId={x.boitier.id} lang={data.lang} /></div>
      {/each}
      <DeviceList appareils={x.appareils} modules={x.modules} panelsOnly cards lang={data.lang} />
    </section>
  {/each}
</CloudLayout>

<style>
  /* le cadre du boitier, puis la pile des volets : ecartes, jamais colles */
  .module-tab-box { display: grid; gap: 1rem; }
  .module-tab-box + .module-tab-box { margin-top: 2rem; }
  h2 { font-size: 1.05rem; margin: 0 0 .8rem; }
</style>
