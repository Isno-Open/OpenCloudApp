<script lang="ts">
  // Les blocs d'affichage d'un module (module-contract.ts, BLOCK), deja verifies par le coeur. Un dessin par
  // nature de bloc, le meme pour tous les modules : seul le contenu varie. Les boutons d'une alerte appellent
  // l'action du module (page `page`), puis la page se relit.
  import { BLOCK, TONE, ALERT_LEVEL, DAY_MINUTES, SKY, type Block, type Sky } from '@opencloudapp/core/module-contract.js';
  import { postJson, field } from '#lib/api.ts';
  import { MODULE_TEXT } from '#lib/module-text.ts';
  import type { Lang } from '#lib/i18n.ts';
  import { invalidateAll } from '$app/navigation';
  import { page as current } from '$app/state';

  interface Props { blocks: readonly Block[]; lang: Lang; page?: { plugin: string; id: string } | undefined; }
  const { blocks, lang, page }: Props = $props();
  const m = $derived(MODULE_TEXT[lang]);
  const pct = (minute: number): string => `${((minute / DAY_MINUTES) * 100).toFixed(2)}%`;
  /** Reperes de la bande : 0 h, 6 h, 12 h, 18 h, 24 h. */
  const TICKS = [0, 6, 12, 18, 24] as const;
  /** Pictogramme de chaque etat du ciel : un soleil, un soleil voile, un nuage (traits sur une grille de 24). */
  const SKY_ICON = {
    [SKY.clear]: { sun: true, cloud: false },
    [SKY.partly]: { sun: true, cloud: true },
    [SKY.cloudy]: { sun: false, cloud: true },
  } satisfies Record<Sky, { sun: boolean; cloud: boolean }>;

  let busy = $state<string | null>(null);
  let message = $state('');
  async function act(action: string): Promise<void> {
    if (!page) return;
    busy = action; message = '';
    const r = await postJson('/api/module/action', { plugin: page.plugin, page: page.id, action, lang }, m.actionError, (b) => b);
    busy = null;
    const said = field(r.ok ? r.data : r.body, 'message');
    message = typeof said === 'string' && said ? said : r.ok ? m.actionDone : r.error;
    if (r.ok) await invalidateAll();
  }
  // l'adresse de la page vient de SvelteKit : elle existe aussi au rendu sur le serveur (pas `location`)
  const filterHref = (param: string, value: string): string => {
    const u = new URL(current.url.href);
    if (value) u.searchParams.set(param, value); else u.searchParams.delete(param);
    // l'ancre aussi : dans un onglet de la page du boitier, le filtre garde son onglet (revue Codex, PR 31)
    return `${u.pathname}${u.search}${u.hash}`;
  };
</script>

<div class="mod-blocks">
  {#each blocks as b, i (i)}
    {#if b.kind === BLOCK.note}
      <p class="note">{b.text}</p>
    {:else if b.kind === BLOCK.facts}
      <div class="facts">{#each b.rows as r, j (j)}<div class="kv"><span class="k">{r.label}</span><span class="v">{r.value}</span></div>{/each}</div>
    {:else if b.kind === BLOCK.day}
      <div class="day">
        <h5>{b.title}{#if b.tag}<span class="pill mono">{b.tag}</span>{/if}</h5>
        <div>
          <div class="track" role="img" aria-label={b.rows.filter((r) => r.time).map((r) => `${r.time} ${r.label}`).join(', ')}>
            {#if b.band}<span class="sun" style:left={pct(b.band.from)} style:width={pct(b.band.to - b.band.from)}></span>{/if}
            {#each b.marks as mk, j (j)}<span class="mark" style:left={pct(mk)}></span>{/each}
          </div>
          <div class="ticks">{#each TICKS as h (h)}<span>{h} h</span>{/each}</div>
        </div>
        <ul class="plan">
          {#each b.rows as r, j (j)}
            <li class={{ idle: r.idle }}><span class="t">{r.time ?? '·'}</span><span class="a">{r.label}</span><span class="why">{r.detail}</span></li>
          {/each}
        </ul>
        {#if b.note}<p class="note">{b.note}</p>{/if}
      </div>
    {:else if b.kind === BLOCK.alerts}
      <p class="sect-label">{b.title}</p>
      {#if b.items.length}
        <div class="alerts">
          {#each b.items as a, j (j)}
            <div class={['alert', { danger: a.level === ALERT_LEVEL.danger }]}>
              <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"></path><path d="M12 10v4M12 17.5v.01"></path></svg>
              <b>{a.title}</b>
              <span class="when">{a.when}</span>
              <p>{a.text}</p>
              {#if a.actions.length && page}
                <div class="acts">
                  {#each a.actions as x, k (x.id)}
                    <button type="button" class={['btn', 'sm', { ghost: k > 0 }]} disabled={busy !== null} onclick={() => act(x.id)}>{x.label}</button>
                  {/each}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {:else if b.empty}<p class="note">{b.empty}</p>{/if}
      {#if message}<p class="note" role="status">{message}</p>{/if}
    {:else if b.kind === BLOCK.history}
      <p class="sect-label">{b.title}</p>
      {#if b.groups.length}
        <div class="hist" role="table" aria-label={b.title} style:--cols={b.columns.length}>
          <div class="hd" role="row">{#each b.columns as c, j (j)}<span role="columnheader" class={{ num: j === 0 }}>{c}</span>{/each}</div>
          {#each b.groups as g, j (j)}
            <div class="day-row" role="row"><span role="cell">{g.title}</span></div>
            {#each g.rows as r, k (k)}
              <div class="r" role="row">
                <span class="t" role="cell">{r.time}</span>
                {#each r.cells as c, n (n)}<span role="cell" class={{ src: n === r.cells.length - 1 }}>{c}</span>{/each}
                <span role="cell"><span class={['res', { ko: r.result.tone === TONE.ko, ev: r.result.tone === TONE.neutral }]}>{r.result.text}</span></span>
              </div>
            {/each}
          {/each}
        </div>
      {:else if b.empty}<p class="note">{b.empty}</p>{/if}
      {#if b.note}<p class="note hist-note">{b.note}</p>{/if}
    {:else if b.kind === BLOCK.now}
      <div class="now">
        <svg class={['sky', b.sky]} viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if SKY_ICON[b.sky].sun}
            <g class="sun-ico" transform={SKY_ICON[b.sky].cloud ? 'translate(-3 -3) scale(.85)' : ''}><circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"></path></g>
          {/if}
          {#if SKY_ICON[b.sky].cloud}<path class="cloud-ico" d="M7.5 19h9.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6-1.2A4 4 0 0 0 7.5 19z"></path>{/if}
        </svg>
        <div class="now-main">
          <span class="now-title">{b.title}</span>
          <span class="now-value">{b.value}</span>
          <span class="now-caption">{b.caption}</span>
        </div>
        <dl class="now-rows">{#each b.rows as r, j (j)}<div><dt>{r.label}</dt><dd>{r.value}</dd></div>{/each}</dl>
      </div>
    {:else if b.kind === BLOCK.filters}
      <div class="filters">
        {#each b.items as x (x.value)}
          <a class={['chip', { active: x.value === b.current }]} href={filterHref(b.param, x.value)} data-sveltekit-noscroll>{x.label}</a>
        {/each}
      </div>
    {/if}
  {/each}
</div>

<style>
  /* une seule colonne qui ne s'elargit pas a son contenu : l'historique defile en largeur dans son cadre */
  .mod-blocks { display: grid; grid-template-columns: minmax(0, 1fr); gap: .9rem; align-content: start; }
  .mod-blocks .note, .mod-blocks .sect-label, .mod-blocks .filters { margin: 0; }
  .facts { display: grid; gap: .4rem; max-width: 26rem; }
  .day { display: grid; gap: .7rem; padding: .85rem .9rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-elev); }
  /* le resume de la journee passe a la ligne plutot que de deborder d'une colonne etroite */
  .day h5 .pill { white-space: normal; max-width: 100%; }
  .day h5 { margin: 0; font-size: .84rem; font-weight: 650; display: flex; gap: .45rem; align-items: center; flex-wrap: wrap; }
  .track { position: relative; height: 38px; border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--muted) 14%, transparent); }
  .track .sun { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--warn) 20%, transparent); }
  .track .mark { position: absolute; top: 6px; bottom: 6px; width: 3px; border-radius: 2px; background: var(--accent); }
  .ticks { display: flex; justify-content: space-between; font-family: var(--font-mono); font-size: .68rem; color: var(--text-faint); }
  .plan { display: grid; gap: .35rem; margin: 0; padding: 0; list-style: none; }
  /* l'heure, puis le libelle et son explication dessous : la meme disposition dans une colonne etroite ou large */
  .plan li { display: grid; grid-template-columns: 3.4rem 1fr; gap: .1rem .6rem; font-size: .85rem; align-items: baseline; }
  .plan .why { grid-column: 2; }
  .plan .t { font-family: var(--font-mono); font-size: .8rem; color: var(--text); text-align: right; }
  .plan .a { font-weight: 600; }
  .plan .why { color: var(--text-muted); font-size: .8rem; }
  .plan li.idle .a, .plan li.idle .t { color: var(--text-faint); font-weight: 500; }
  .alerts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); gap: .8rem; }
  .alert { display: grid; grid-template-columns: auto 1fr; gap: .25rem .7rem; padding: .85rem .9rem; border-radius: var(--radius-sm); border: 1px solid color-mix(in srgb, var(--warn) 40%, var(--border)); background: color-mix(in srgb, var(--warn) 9%, var(--bg-elev)); }
  .alert.danger { border-color: color-mix(in srgb, var(--danger) 40%, var(--border)); background: color-mix(in srgb, var(--danger) 8%, var(--bg-elev)); }
  .alert .ic { grid-row: span 3; width: 22px; height: 22px; color: var(--warn); margin-top: 1px; }
  .alert.danger .ic { color: var(--danger); }
  .alert b { font-size: .92rem; }
  .alert .when { font-family: var(--font-mono); font-size: .72rem; color: var(--text-faint); }
  .alert p { margin: 0; font-size: .84rem; color: var(--text-soft); }
  .alert .acts { grid-column: 2; display: flex; gap: .5rem; flex-wrap: wrap; margin-top: .35rem; }
  /* l'historique : l'heure, les cellules du module, le resultat ; defile en largeur sur un petit ecran */
  .hist { display: grid; grid-template-columns: 4.2rem repeat(calc(var(--cols) - 1), minmax(6rem, 1fr)); column-gap: .9rem; overflow-x: auto; }
  .hist .hd, .hist .r, .hist .day-row { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: center; min-width: 36rem; }
  .hist .hd { font-family: var(--font-mono); font-size: .7rem; letter-spacing: .08em; text-transform: uppercase; color: var(--text-faint); padding: .5rem 0; border-bottom: 1px solid var(--border); }
  .hist .hd .num { text-align: right; }
  .hist .day-row { padding: .8rem 0 .3rem; font-size: .78rem; font-weight: 650; color: var(--text-muted); }
  .hist .day-row span { grid-column: 1 / -1; }
  .hist .r { padding: .5rem 0; border-bottom: 1px solid var(--border-soft); font-size: .88rem; }
  .hist .t { font-family: var(--font-mono); font-size: .8rem; text-align: right; color: var(--text); }
  .hist .src { color: var(--text-muted); font-size: .84rem; }
  .hist-note { margin-top: .4rem; }
  .res { display: inline-flex; align-items: center; gap: .35rem; font-size: .82rem; color: var(--ok); }
  .res::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .res.ko { color: var(--danger); }
  .res.ev { color: var(--text-muted); }
  /* la tuile de l'instant : pictogramme, valeur en grand, details en colonne a droite */
  /* la tuile de l'instant : pictogramme et valeur en tete, les paires en ligne dessous (une seule disposition) */
  .now { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: .7rem 1rem; padding: .9rem 1rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-elev); }
  .sky { width: 3.2rem; height: 3.2rem; }
  .sky .sun-ico { stroke: var(--warn); }
  .sky .cloud-ico { stroke: var(--text-soft); fill: var(--bg-elev); }
  .now-main { display: grid; gap: .1rem; }
  .now-title { font-size: .78rem; font-weight: 650; color: var(--text-muted); }
  .now-value { font-size: 2rem; font-weight: 700; line-height: 1.05; font-variant-numeric: tabular-nums; }
  .now-caption { font-size: .74rem; color: var(--text-faint); }
  .now-rows { grid-column: 1 / -1; display: flex; gap: .4rem 1.1rem; margin: 0; padding-top: .6rem; border-top: 1px solid var(--border-soft); }
  .now-rows div { display: grid; gap: .1rem; font-size: .84rem; }
  .now-rows dt { color: var(--text-muted); font-size: .74rem; }
  .now-rows dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
