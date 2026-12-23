<script lang="ts">
  // Avis « version non officielle » d'une carte : jusqu'a quand le cloud l'accepte, et quoi faire.
  import { t, type Lang } from '#lib/i18n.ts';
  import { dayLabel } from '#lib/time.ts';
  import type { OfficialNotice } from '@opencloudapp/core/official-versions.js';
  interface Props { notice: OfficialNotice; lang: Lang; }
  const { notice, lang }: Props = $props();
  const s = $derived(t(lang));
</script>

<div class="unofficial" role="note" data-unofficial>
  <b>{s.unofficialTitle}</b>
  <p>{s.unofficialText(notice.version, dayLabel(notice.from, lang))}</p>
  <p>{s.unofficialKeeps}</p>
  <p class="links">
    <a href={notice.installUrl} target="_blank" rel="noopener">{s.unofficialInstall}</a>
    <a href={notice.contributeUrl} target="_blank" rel="noopener">{s.unofficialContribute}</a>
  </p>
</div>

<style>
  .unofficial { margin: 0 0 1rem; padding: .7rem .8rem; border-radius: var(--radius-sm); font-size: .84rem; color: var(--text-soft);
    border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--border)); background: color-mix(in srgb, var(--warn) 8%, var(--bg-elev)); }
  .unofficial b { color: var(--warn); }
  .unofficial p { margin: .3rem 0 0; }
  .links { display: flex; flex-wrap: wrap; gap: .3rem 1rem; }
</style>
