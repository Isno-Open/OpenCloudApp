<script lang="ts">
  // Ce que le titulaire d'une carte doit savoir de son acces au cloud : carte en pause (quota depasse), version
  // non officielle (bientot refusee, ou refusee). Rien a dire : rien d'affiche. Seul le contenu change d'un avis a l'autre.
  import { t, type Lang } from '#lib/i18n.ts';
  import { dayLabel, relativeTime } from '#lib/time.ts';
  import type { Boitier } from '#lib/types.ts';
  interface Props { boitier: Boitier; lang: Lang; now: number; }
  const { boitier: b, lang, now }: Props = $props();
  const s = $derived(t(lang));
  type Notice = { id: string; title: string; lines: string[]; links: { href: string; label: string }[] };
  const notices = $derived.by((): Notice[] => {
    const out: Notice[] = [];
    if (b.suspendedUntil !== null) out.push({ id: 'suspended', title: s.suspendedTitle, lines: [s.suspendedText(relativeTime(b.suspendedUntil, now, lang)), s.unofficialKeeps], links: [] });
    const u = b.unofficial;
    if (u) out.push({ id: 'unofficial', title: s.unofficialTitle,
      lines: [(u.refused ? s.unofficialRefused : s.unofficialText)(u.version, dayLabel(u.from, lang)), s.unofficialKeeps],
      links: [{ href: u.installUrl, label: s.unofficialInstall }, { href: u.contributeUrl, label: s.unofficialContribute }] });
    return out;
  });
</script>

{#each notices as n (n.id)}
  <div class="box-notice" role="note" data-notice={n.id}>
    <b>{n.title}</b>
    {#each n.lines as line (line)}<p>{line}</p>{/each}
    {#if n.links.length}
      <p class="links">{#each n.links as l (l.href)}<a href={l.href} target="_blank" rel="noopener">{l.label}</a>{/each}</p>
    {/if}
  </div>
{/each}

<style>
  .box-notice { margin: 0 0 1rem; padding: .7rem .8rem; border-radius: var(--radius-sm); font-size: .84rem; color: var(--text-soft);
    border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--border)); background: color-mix(in srgb, var(--warn) 8%, var(--bg-elev)); }
  .box-notice b { color: var(--warn); }
  .box-notice p { margin: .3rem 0 0; }
  .links { display: flex; flex-wrap: wrap; gap: .3rem 1rem; }
</style>
