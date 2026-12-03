<script lang="ts">
  // Editeur d'une LISTE du boitier (ex. ses programmes horaires), dessine depuis le schema que declare
  // sa famille (BoxListDecl) : le portail ne sait rien du domaine. Une ligne repliee par element
  // (interrupteur, heure, jours, resume), une ligne ouverte en edition, l'ajout, puis la barre d'envoi :
  // la liste ENTIERE part en une fois, et « enregistre » ne s'affiche qu'a la reponse du boitier (il
  // republie sa liste) ; son refus s'affiche tel qu'il le dit. Hors ligne, la liste se lit sans se
  // modifier. Meme forme pour toutes les listes : seul le contenu change.
  import { LIST_FIELD, WEEKDAY_PRESET, WEEKDAY_COUNT, type ListFieldDecl, type ListChoiceOption, type ListValue } from '@opencloudapp/core/family-contract.js';
  import { checkListItems, completeItem, fieldVisible, choiceOptions, LIST_CHECK, LIST_SEND, isListSendOutcome, type DraftItem } from '@opencloudapp/core/record-list.js';
  import { t, type Lang } from '#lib/i18n.ts';
  import { postJson, field } from '#lib/api.ts';
  import type { BoxListView } from '#lib/types.ts';
  import { invalidateAll } from '$app/navigation';

  interface Props { list: BoxListView; boxId: string; online: boolean; lang: Lang; }
  const { list, boxId, online, lang }: Props = $props();
  const s = $derived(t(lang));

  /** Date du jour (AAAA-MM-JJ), pour un champ date qui n'a pas d'autre valeur. */
  const today = (): string => new Date().toISOString().slice(0, 10);
  /** La liste telle que le boitier l'a publiee, en brouillon modifiable. */
  const fromBox = (): DraftItem[] => (list.items ?? []).map((it) => ({ ...it }));
  /** Un element tel qu'il partira : ses champs visibles seulement, chacun avec sa valeur. */
  const ready = (it: DraftItem): DraftItem => completeItem(list, list.options, it, today());
  const snapshot = (items: readonly DraftItem[]): string => JSON.stringify(items.map(ready));

  let draft = $state<DraftItem[]>(fromBox());
  let open = $state<number | null>(null);
  /** Ce que la barre d'envoi dit : rien, envoi en cours, enregistre, refus du boitier, echec. */
  const STEP = { idle: 'idle', sending: 'sending', saved: 'saved', refused: 'refused', failed: 'failed' } as const;
  type Step = (typeof STEP)[keyof typeof STEP];
  let step = $state<Step>(STEP.idle);
  let message = $state('');

  const boxSnapshot = $derived(JSON.stringify(list.items ?? []));
  const dirty = $derived(list.items !== null && snapshot(draft) !== boxSnapshot);
  const editable = $derived(online && list.items !== null && step !== STEP.sending);
  // la liste du boitier change (page relue) : le brouillon la suit tant qu'on n'y a rien change
  const boxNow = (): string => boxSnapshot;
  let seen = boxNow();
  $effect(() => {
    if (boxSnapshot === seen) return;
    if (snapshot(draft) === seen) { draft = fromBox(); open = null; }
    seen = boxSnapshot;
  });

  // les champs qui ont leur place sur la ligne repliee : l'heure (ou la date), les jours, l'interrupteur
  const whenField = $derived(list.fields.find((f) => f.kind === LIST_FIELD.time) ?? list.fields.find((f) => f.kind === LIST_FIELD.date));
  const daysField = $derived(list.fields.find((f) => f.kind === LIST_FIELD.weekdays));
  const enabledField = $derived(list.fields.find((f) => f.key === list.enabled && f.kind === LIST_FIELD.toggle));
  const onRow = (f: ListFieldDecl): boolean => f.key === list.enabled || f.key === whenField?.key || f.key === daysField?.key;

  const dayOn = (mask: ListValue | undefined, d: number): boolean => typeof mask === 'number' && (mask & (1 << d)) !== 0;
  const DAYS = Array.from({ length: WEEKDAY_COUNT }, (_, d) => d);

  /** Valeur d'un champ, lisible : libelle d'une option, nombre et unite, jours en lettres. */
  function shown(f: ListFieldDecl, v: ListValue | undefined): string {
    if (v === undefined) return '';
    switch (f.kind) {
      case LIST_FIELD.number: return f.unit ? `${v} ${f.unit}` : String(v);
      case LIST_FIELD.choice: return choiceOptions(f, list.options).find((o) => o.value === v)?.label[lang] ?? String(v);
      case LIST_FIELD.weekdays: return DAYS.filter((d) => dayOn(v, d)).map((d) => s.weekdayShort[d] ?? '').join(' ');
      case LIST_FIELD.toggle: return v === true ? (f.short ?? f.label)[lang] : '';
      default: return String(v);
    }
  }
  /** Resume d'un element : ses champs visibles hors de la ligne (le premier en gras), puis ses cases cochees. */
  function summary(it: DraftItem): { lead: string; rest: string; tags: { key: string; text: string }[] } {
    const full = ready(it);
    const parts = list.fields.filter((f) => !onRow(f) && f.kind !== LIST_FIELD.toggle && full[f.key] !== undefined).map((f) => shown(f, full[f.key])).filter((x) => x !== '');
    // identifiees par la cle de leur champ : deux cases peuvent porter le meme libelle
    const tags = list.fields.filter((f) => !onRow(f) && f.kind === LIST_FIELD.toggle && full[f.key] === true).map((f) => ({ key: f.key, text: shown(f, true) }));
    return { lead: parts[0] ?? '', rest: parts.slice(1).join(' · '), tags };
  }

  /** Options d'un choix rangees sous leurs intertitres, dans l'ordre ou elles viennent. */
  function grouped(opts: readonly ListChoiceOption[]): { label: string | null; options: ListChoiceOption[] }[] {
    const out: { label: string | null; options: ListChoiceOption[] }[] = [];
    for (const o of opts) {
      const label = o.group ? o.group[lang] : null;
      const g = out.find((x) => x.label === label);
      if (g) g.options.push(o); else out.push({ label, options: [o] });
    }
    return out;
  }

  const value = (i: number, f: ListFieldDecl): ListValue | undefined => {
    const it = draft[i];
    return it ? ready(it)[f.key] : undefined;
  };
  function set(i: number, key: string, v: ListValue): void {
    const it = draft[i];
    if (!it) return;
    it[key] = v;
    if (step !== STEP.sending) step = STEP.idle;
  }
  const toggleDay = (i: number, f: ListFieldDecl, d: number): void => {
    const m = value(i, f);
    set(i, f.key, (typeof m === 'number' ? m : 0) ^ (1 << d));
  };
  function add(): void {
    if (draft.length >= list.max) return;
    draft.push(ready({}));
    open = draft.length - 1;
    step = STEP.idle;
  }
  function duplicate(i: number): void {
    const it = draft[i];
    if (!it || draft.length >= list.max) return;
    draft.splice(i + 1, 0, { ...it });
    open = i + 1;
    step = STEP.idle;
  }
  function remove(i: number): void {
    draft.splice(i, 1);
    open = null;
    step = STEP.idle;
  }
  function revert(): void {
    draft = fromBox();
    open = null;
    step = STEP.idle;
  }

  /** Raison d'un refus du boitier, verifiee (fr et en) avant d'etre montree. */
  const reasonOf = (body: unknown): string => {
    const r = field(body, 'reason'), txt = field(r, lang);
    return typeof txt === 'string' ? txt : '';
  };
  async function send(): Promise<void> {
    const items = draft.map(ready);
    // meme verification que le serveur (record-list.ts), pour dire tout de suite ce qui ne va pas
    const pre = checkListItems(list, list.options, items, LIST_CHECK.write);
    if ('error' in pre) { step = STEP.failed; message = s.listInvalid(pre.error); return; }
    step = STEP.sending; message = '';
    const r = await postJson('/api/boitier/list', { device_id: boxId, list: list.id, items }, s.listSendError,
      (b) => (field(b, 'outcome') === LIST_SEND.saved ? true : null));
    if (r.ok) {
      // la liste affichee devient celle que le boitier vient de republier
      await invalidateAll();
      draft = fromBox(); seen = JSON.stringify(list.items ?? []); open = null;
      step = STEP.saved;
      return;
    }
    const outcome = field(r.body, 'outcome');
    if (!isListSendOutcome(outcome)) { step = STEP.failed; message = r.error; return; }
    switch (outcome) {
      case LIST_SEND.refused: step = STEP.refused; message = reasonOf(r.body); return;
      case LIST_SEND.noAnswer: step = STEP.failed; message = s.listNoAnswer; return;
      case LIST_SEND.invalid: step = STEP.failed; message = s.listInvalid(r.error); return;
      case LIST_SEND.offline: step = STEP.failed; message = s.listOfflineTitle; return;
      case LIST_SEND.busy: step = STEP.failed; message = s.listBusy; return;
      default: step = STEP.failed; message = s.listSendError;
    }
  }
  const status = $derived(step === STEP.sending ? s.listSending : step === STEP.saved && !dirty ? s.listSaved : step === STEP.failed ? message : dirty ? s.listDirty : s.listClean);
</script>

<div class="blist" data-list={list.id}>
  {#if list.hint}<p class="note group-hint">{list.hint[lang]}</p>{/if}

  <div class="blist-head">
    <h3>{list.label[lang]}</h3>
    <span class="count" data-list-count>{draft.length} / {list.max}</span>
  </div>

  {#if list.items === null}<p class="note" data-list-missing>{s.listNotLoaded}</p>{/if}

  <!-- hors ligne : chaque ligne se deplie pour se lire, mais rien ne se modifie -->
  <div class="blist-body">
    <div class="rows">
      {#each draft as it, i (i)}
        {@const sum = summary(it)}
        {@const off = enabledField !== undefined && value(i, enabledField) === false}
        <div class={['row', { open: open === i, off }]} data-item={i}>
          {#if enabledField}
            {@const key = enabledField.key}
            <button type="button" class={['sw', { on: !off }]} role="switch" aria-checked={!off} aria-label={s.listActive} data-item-enabled disabled={!editable} onclick={() => set(i, key, off)}></button>
          {:else}<span></span>{/if}
          <span class="when">{whenField ? shown(whenField, value(i, whenField)) : ''}</span>
          <span class="days">
            {#if daysField}{#each DAYS as d (d)}<span class={['dchip', { on: dayOn(value(i, daysField), d) }]} title={s.weekdayLong[d]}>{s.weekdayShort[d]}</span>{/each}{/if}
          </span>
          <span class="what"><b>{sum.lead}</b>{#if sum.rest}<span class="rest">{` · ${sum.rest}`}</span>{/if}{#if off}<span class="rest">{` · ${s.listPaused}`}</span>{/if}</span>
          <span class="tags">{#each sum.tags as tag (tag.key)}<span class="tag">{tag.text}</span>{/each}</span>
          <button type="button" class={['btn', 'ghost', 'sm', { primary: open === i }]} aria-expanded={open === i} data-item-toggle
            onclick={() => { open = open === i ? null : i; }}>{open === i ? s.editClose : s.editOpen}</button>
        </div>
        {#if open === i}
          <fieldset class="edit" data-item-edit={i} disabled={!editable}>
            <div class="fgrid">
              {#each list.fields.filter((f) => f.key !== list.enabled && fieldVisible(list, ready(it), f)) as f (f.key)}
                {@const v = value(i, f)}
                {@const id = `bl-${list.id}-${i}-${f.key}`}
                <div class={['f', { wide: f.kind === LIST_FIELD.weekdays, 'seg-field': f.kind === LIST_FIELD.choice && f.options !== undefined }]} data-field={f.key}>
                  {#if f.kind === LIST_FIELD.toggle}
                    <label class="check"><input type="checkbox" checked={v === true} onchange={(e) => set(i, f.key, e.currentTarget.checked)} /> {f.label[lang]}</label>
                  {:else}
                    <label for={id}>{f.label[lang]}</label>
                    {#if f.kind === LIST_FIELD.number}
                      <span class="num"><input {id} class="inp" type="number" min={f.min} max={f.max} step={f.step} value={v} oninput={(e) => set(i, f.key, e.currentTarget.valueAsNumber)} />{#if f.unit}<span>{f.unit}</span>{/if}</span>
                    {:else if f.kind === LIST_FIELD.date}
                      <input {id} class="inp" type="date" value={v} oninput={(e) => set(i, f.key, e.currentTarget.value)} />
                    {:else if f.kind === LIST_FIELD.time}
                      <input {id} class="inp time" type="time" step="60" value={v} oninput={(e) => set(i, f.key, e.currentTarget.value)} />
                    {:else if f.kind === LIST_FIELD.text}
                      <input {id} class="inp" type="text" maxlength={f.maxLength} value={v} oninput={(e) => set(i, f.key, e.currentTarget.value)} />
                    {:else if f.kind === LIST_FIELD.weekdays}
                      <span class="big-days" {id}>
                        {#each DAYS as d (d)}
                          <button type="button" class={['dchip', { on: dayOn(v, d) }]} aria-pressed={dayOn(v, d)} aria-label={s.weekdayLong[d]} onclick={() => toggleDay(i, f, d)}>{s.weekdayShort[d]}</button>
                        {/each}
                        <button type="button" class="preset" onclick={() => set(i, f.key, WEEKDAY_PRESET.week)}>{s.weekdaysWeek}</button>
                        <button type="button" class="preset" onclick={() => set(i, f.key, WEEKDAY_PRESET.weekend)}>{s.weekdaysWeekend}</button>
                        <button type="button" class="preset" onclick={() => set(i, f.key, WEEKDAY_PRESET.all)}>{s.weekdaysAll}</button>
                      </span>
                    {:else if f.options}
                      <!-- choix aux options fixes (vocabulaire court du schema) : boutons segmentes -->
                      <span class="seg" {id} role="radiogroup" aria-label={f.label[lang]}>
                        {#each f.options as o (o.value)}
                          <button type="button" role="radio" aria-checked={v === o.value} class={{ on: v === o.value }} onclick={() => set(i, f.key, o.value)}>{o.label[lang]}</button>
                        {/each}
                      </span>
                    {:else}
                      <!-- choix aux options fournies par le boitier (ses appareils...) : liste deroulante -->
                      <select {id} class="inp" value={v} onchange={(e) => set(i, f.key, e.currentTarget.value)}>
                        {#each grouped(choiceOptions(f, list.options)) as g (g.label)}
                          {#if g.label !== null}
                            <optgroup label={g.label}>{#each g.options as o (o.value)}<option value={o.value}>{o.label[lang]}</option>{/each}</optgroup>
                          {:else}
                            {#each g.options as o (o.value)}<option value={o.value}>{o.label[lang]}</option>{/each}
                          {/if}
                        {/each}
                      </select>
                    {/if}
                  {/if}
                  {#if f.hint}<span class="hint">{f.hint[lang]}</span>{/if}
                </div>
              {/each}
            </div>
            <div class="erow">
              <button type="button" class="btn ghost sm" disabled={draft.length >= list.max} onclick={() => duplicate(i)}>{s.listDuplicate}</button>
              <button type="button" class="btn ghost sm danger" data-item-remove onclick={() => remove(i)}>{s.listRemove}</button>
            </div>
          </fieldset>
        {/if}
      {:else}
        {#if list.items !== null}<p class="note">{s.listEmpty}</p>{/if}
      {/each}
      <button type="button" class="add" data-list-add disabled={!editable || draft.length >= list.max} title={draft.length >= list.max ? s.listFull(list.max) : undefined} onclick={add}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>{list.addLabel[lang]}
      </button>
    </div>
  </div>

  {#if !online}
    <div class="offbox" data-list-offline><b>{s.listOfflineTitle}</b><br />{s.listOfflineNote}</div>
  {/if}
  {#if step === STEP.refused}
    <div class="warnbox" role="alert" data-list-refused><b>{s.listRefusedTitle}</b><br />{message ? `${message} ` : ''}{s.listRefusedNote}</div>
  {/if}

  <div class="savebar">
    <button type="button" class="btn primary" data-list-send disabled={!editable || !dirty} onclick={send}>{s.listSend}</button>
    <button type="button" class="btn ghost" data-list-revert disabled={step === STEP.sending || !dirty} onclick={revert}>{s.listRevert}</button>
    <span class="n" role="status" data-list-status>{status}</span>
  </div>
</div>

<style>
  .blist { display: grid; gap: 1rem; max-width: 60rem; }
  .group-hint { margin: 0; max-width: 65ch; }
  .blist-head { display: flex; align-items: baseline; gap: .6rem; }
  .blist-head h3 { margin: 0; font-size: 1rem; }
  .count { font-family: var(--font-mono); font-size: .78rem; color: var(--text-muted); }
  .blist-body { min-width: 0; }
  .rows { display: grid; gap: 8px; }
  .row { display: grid; grid-template-columns: 38px 3.6rem 9.5rem minmax(0, 1fr) auto auto; gap: 12px; align-items: center; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-2); }
  .row.open { border-color: var(--accent-line); border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
  .row.off .when, .row.off .what { color: var(--text-faint); }
  .sw { appearance: none; width: 38px; height: 22px; border-radius: 999px; border: 0; padding: 0; background: color-mix(in srgb, var(--text-muted) 35%, transparent); position: relative; cursor: pointer; }
  .sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: var(--surface); transition: left .14s; }
  .sw.on { background: var(--accent); }
  .sw.on::after { left: 19px; }
  .when { font-family: var(--font-mono); font-size: .95rem; text-align: right; color: var(--text); font-variant-numeric: tabular-nums; }
  .days, .big-days { display: flex; gap: 3px; }
  .big-days { gap: 5px; flex-wrap: wrap; align-items: center; }
  .dchip { width: 21px; height: 21px; display: inline-grid; place-items: center; border-radius: 6px; font-size: .7rem; font-weight: 650; border: 1px solid var(--border); color: var(--text-faint); background: var(--surface); padding: 0; font-family: inherit; }
  .dchip.on { border-color: var(--accent-line); color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--surface)); }
  .big-days .dchip { width: 30px; height: 30px; font-size: .8rem; border-radius: 8px; cursor: pointer; }
  .preset { appearance: none; border: 0; background: none; font: inherit; font-size: .78rem; color: var(--accent); margin-left: .4rem; padding: 0; cursor: pointer; }
  .what { font-size: .9rem; min-width: 0; overflow-wrap: anywhere; }
  .rest { color: var(--text-muted); }
  .tags { display: inline-flex; gap: .4rem; }
  .tag { font-size: .74rem; color: var(--warn); white-space: nowrap; }
  .edit { min-width: 0; margin-inline: 0; display: grid; gap: 14px; padding: 16px 14px; border: 1px solid var(--accent-line); border-top: 0; border-radius: 0 0 var(--radius-sm) var(--radius-sm); background: var(--surface); margin-top: -8px; }
  .fgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr)); gap: 12px; }
  .f { display: grid; gap: .3rem; align-content: start; font-size: .82rem; color: var(--text-muted); }
  .f.wide { grid-column: 1 / -1; }
  .inp { font: inherit; font-size: .9rem; padding: .45rem .6rem; border-radius: 8px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); min-width: 0; }
  .inp.time { font-family: var(--font-mono); width: 7rem; text-align: right; }
  .num { display: inline-flex; gap: .4rem; align-items: center; }
  .num .inp { width: 6rem; }
  .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; justify-self: start; }
  .seg button { appearance: none; font: inherit; font-size: .85rem; padding: .42rem .7rem; border: 0; border-right: 1px solid var(--border); background: transparent; color: var(--text-soft); cursor: pointer; }
  .seg button:last-child { border-right: 0; }
  .seg button.on { background: color-mix(in srgb, var(--accent) 14%, var(--surface)); color: var(--accent); font-weight: 600; }
  .hint { font-size: .8rem; color: var(--text-muted); }
  .erow { display: flex; gap: .6rem; flex-wrap: wrap; align-items: center; }
  .add { appearance: none; font: inherit; display: flex; align-items: center; justify-content: flex-start; gap: .5rem; width: 100%; padding: 10px 12px; border: 1px dashed var(--border); border-radius: var(--radius-sm); background: transparent; color: var(--accent); font-size: .9rem; font-weight: 600; cursor: pointer; text-align: left; }
  .add svg { flex: none; }
  .add:disabled, .sw:disabled, .edit:disabled button, .edit:disabled input, .edit:disabled select, .savebar .btn:disabled { cursor: default; opacity: .55; }
  /* un choix aux options fixes (boutons segmentes) tient sur une ligne : il prend deux colonnes quand il y en a */
  @media (min-width: 640px) { .f.seg-field { grid-column: span 2; } }
  .savebar { display: flex; gap: .8rem; align-items: center; flex-wrap: wrap; padding: .8rem .9rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-elev); }
  .savebar .n { font-size: .84rem; color: var(--text-muted); }
  .warnbox, .offbox { padding: .7rem .8rem; border-radius: var(--radius-sm); font-size: .84rem; color: var(--text-soft); }
  .warnbox { border: 1px solid color-mix(in srgb, var(--danger) 40%, var(--border)); background: color-mix(in srgb, var(--danger) 7%, var(--bg-elev)); }
  .warnbox b { color: var(--danger); }
  .offbox { border: 1px solid color-mix(in srgb, var(--warn) 40%, var(--border)); background: color-mix(in srgb, var(--warn) 8%, var(--bg-elev)); }
  /* telephone : la ligne passe sur trois rangees (interrupteur, heure, bouton ; jours et cases ; resume) */
  @media (max-width: 560px) {
    .row { grid-template-columns: 38px minmax(0, 1fr) auto; grid-template-areas: "sw when btn" "days days tags" "what what what"; gap: 8px 12px; }
    .row > :nth-child(1) { grid-area: sw; }
    .row > .when { grid-area: when; text-align: left; }
    .seg { flex-wrap: wrap; }
    .row > .days { grid-area: days; }
    .row > .what { grid-area: what; }
    .row > .tags { grid-area: tags; }
    .row > .btn { grid-area: btn; }
  }
</style>
