// Guilds (P1.4), the weekly Cup (P1.5) and the weekend duel (P2). The picker offers the four guilds and a "Later" that is always there: a guild is
// never needed to play. The same pane shows the day's standings, the Cup and, on a weekend, the duel. `createGuildKit` also makes the small nudge the
// score card carries, so the pane and the nudge share one idea of "which guild, and has the player said later".

import type { Guild, GuildStateResponse, InitResponse } from '../../shared/api';
import { GUILDS, GUILD_LABELS } from '../../shared/lists';
import { api } from './api';
import { button, h, setEnabled } from './dom';
import { cupRows, duelView, GUILD_BLURBS, guildName, guildRows, leaderLine, weekLabel } from './format';
import { createStateView, createTip, failure, type Pane, type PaneCtx, type Tab } from './pane';
import { store } from './storage';

const LATER_KEY = 'gearfolk:guild:later';
/** The pane re-asks the server when it is opened and the last answer is older than this. */
const STALE_MS = 15_000;

/** A guild's medal: a round pip in its colour with an ink rim, drawn by CSS (the paper face carries the brass). */
const medal = (guild: Guild, big = false): HTMLElement => {
  const m = h('i', `gf-gmed gf-gmed--${guild}${big ? ' gf-gmed--big' : ''}`);
  m.setAttribute('aria-hidden', 'true');
  return m;
};

const crown = (): HTMLElement => {
  const c = h('span', 'gf-crown');
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', 'Wears the crown this week');
  c.innerHTML =
    '<svg viewBox="0 0 24 16" width="22" height="15" focusable="false" aria-hidden="true"><path fill="currentColor" d="M2 14 1 4l6 4 5-7 5 7 6-4-1 10z"/></svg>';
  return c;
};

export interface GuildKit {
  pane: Pane;
  /** A small "join a guild?" slip for the score card; hidden for a guild member, a logged-out viewer, and after "Later". */
  nudge: HTMLElement;
  /** The viewer's guild now. */
  guild(): Guild | null;
}

export function createGuildKit(ctx: PaneCtx, openTab: (tab: Tab) => void): GuildKit {
  const init: InitResponse = ctx.init;
  const me = init.user;
  let guild: Guild | null = me?.guild ?? null;
  let later = store.get(LATER_KEY) === '1';
  let data: GuildStateResponse | null = init.guilds ? { day: init.postDay, guild, standings: init.guilds } : null;
  let fetchedAt = 0;
  let busy = false;
  let note = '';
  let stale = false;
  let leaving = false;
  let loadingNow = false;

  const state = createStateView();
  const tip = createTip('guild', 'Guilds are for fun. Your score counts toward your guild’s day and the weekly Cup. You can leave or switch whenever you like.');
  const head = h('div', 'gf-guild-head');
  const standings = h('div', 'gf-block');
  const duel = h('div', 'gf-block');
  const cup = h('div', 'gf-block');
  const noteEl = h('p', 'gf-note', '');
  noteEl.hidden = true;
  const el = h('div', 'gf-pane gf-guild-pane', state.el, noteEl, head, duel, standings, cup, tip);

  // ---- drawing
  const option = (g: Guild): HTMLButtonElement => {
    const b = button('gf-guild-opt', '', () => void join(g));
    b.append(medal(g, true), h('strong', '', GUILD_LABELS[g]), h('small', '', GUILD_BLURBS[g]));
    b.setAttribute('aria-label', `Join the ${guildName(g)}. ${GUILD_BLURBS[g]}`);
    setEnabled(b, !busy);
    return b;
  };

  function drawHead(): void {
    if (me === null) {
      head.replaceChildren(h('p', 'gf-lede', 'Log in to Reddit to join a guild. You can still see how the guilds stand.'));
      return;
    }
    if (guild !== null) {
      const g = guild;
      const leave = button('gf-link', leaving ? 'Leave for good?' : 'Leave guild', () => {
        if (!leaving) {
          leaving = true;
          drawHead();
        } else void join(null);
      });
      const stay = leaving ? button('gf-link', 'Stay', () => ((leaving = false), drawHead())) : null;
      head.replaceChildren(
        h('div', 'gf-member', medal(g, true), h('div', 'gf-member-text', h('h3', 'gf-h3', `You are in the ${guildName(g)}`), h('p', 'gf-lede', GUILD_BLURBS[g]))),
        h('div', 'gf-member-actions', leave, ...(stay ? [stay] : []))
      );
      return;
    }
    if (later) {
      head.replaceChildren(
        h('p', 'gf-lede', 'You are not in a guild. Joining is optional.'),
        button('gf-ghost', 'Choose a guild', () => ((later = false), store.set(LATER_KEY, '0'), drawHead(), drawNudge()))
      );
      return;
    }
    head.replaceChildren(
      h('h3', 'gf-h3', 'Choose a guild'),
      h('p', 'gf-lede', 'Pick the colour you will race under. Nothing is locked: play without one, or change your mind any day.'),
      h('div', 'gf-guild-grid', ...GUILDS.map(option)),
      button('gf-ghost', 'Later', () => {
        later = true;
        store.set(LATER_KEY, '1');
        drawHead();
        drawNudge();
      })
    );
  }

  function drawStandings(): void {
    const rows = guildRows(data?.standings, guild);
    const isToday = init.postDay === init.today;
    const lead = leaderLine(rows, isToday);
    const list = h(
      'ol',
      'gf-board gf-board--guilds',
      ...rows.map((r) => {
        const li = h(
          'li',
          r.mine ? 'is-you' : '',
          h('span', 'gf-rank', r.rank === null ? '-' : String(r.rank)),
          h('span', 'gf-name', medal(r.guild), r.label, ...(r.mine ? [h('em', '', ' yours')] : [])),
          h('span', 'gf-ms', r.members === null ? '' : `${r.members} racer${r.members === 1 ? '' : 's'}`),
          h('span', 'gf-pts', r.score === null ? '-' : String(r.score))
        );
        li.setAttribute('aria-label', `${r.rank === null ? 'Not scored' : `Number ${r.rank}`}, ${guildName(r.guild)}${r.score === null ? '' : `, ${r.score} points`}`);
        return li;
      })
    );
    standings.replaceChildren(
      h('h3', 'gf-h3', isToday ? 'Today’s standings' : 'Standings that day'),
      ...(lead ? [h('p', 'gf-live', lead)] : [h('p', 'gf-live', 'No guild has scored yet. Be the first to finish.')]),
      list,
      h('p', 'gf-note', 'A guild’s day is the average of its top ten scores, plus a bonus for turnout.')
    );
  }

  function drawDuel(): void {
    const d = data?.duel;
    if (!d) return void duel.replaceChildren();
    const v = duelView(d);
    const head = (s: typeof v.a, cls: string): HTMLElement => h('span', `gf-duel-head ${cls}`, medal(s.guild), h('span', 'gf-duel-name', s.label), h('strong', '', String(s.score)));
    const bar = (s: typeof v.a): HTMLElement => {
      const seg = h('i', `gf-duel-bar gf-duel-bar--${s.guild}`);
      seg.style.setProperty('flex-grow', String(Math.max(0.02, s.share)));
      return seg;
    };
    const wrap = h('div', 'gf-duel', h('div', 'gf-duel-heads', head(v.a, 'is-a'), head(v.b, 'is-b')), h('div', 'gf-duel-track', bar(v.a), bar(v.b)));
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', `${v.a.label} ${v.a.score}, ${v.b.label} ${v.b.score}. ${v.line}`);
    duel.replaceChildren(h('h3', 'gf-h3', 'Weekend Duel'), h('p', 'gf-live', v.closed ? v.line : `${v.line} It closes when Sunday ends.`), wrap);
  }

  function drawCup(): void {
    const rows = cupRows(data?.cup);
    if (rows.length === 0) return void cup.replaceChildren();
    const list = h(
      'ol',
      'gf-board gf-board--cup',
      ...rows.map((r, i) =>
        h('li', r.guild === guild ? 'is-you' : '', h('span', 'gf-rank', String(i + 1)), h('span', 'gf-name', medal(r.guild), r.label, ...(r.crowned ? [crown()] : [])), h('span', 'gf-pts', String(r.total)))
      )
    );
    const crowned = data?.cup?.crowned;
    cup.replaceChildren(
      h('h3', 'gf-h3', 'Weekly Guild Cup'),
      h('p', 'gf-live', crowned ? `${weekLabel(data?.cup?.week ?? '')}. ${GUILD_LABELS[crowned]} wears last week’s crown.` : `${weekLabel(data?.cup?.week ?? '')}. The winner is crowned on Monday.`),
      list
    );
  }

  function draw(): void {
    drawHead();
    drawStandings();
    drawDuel();
    drawCup();
    noteEl.textContent = note || (stale ? 'Could not refresh the guilds. Showing the last table.' : '');
    noteEl.hidden = noteEl.textContent === '';
    noteEl.classList.toggle('gf-note--error', note !== '' || stale);
  }

  // ---- calls
  async function load(): Promise<void> {
    if (loadingNow) return;
    loadingNow = true;
    if (data === null) state.loading('Counting the guilds…');
    try {
      const res = await api('GET /api/guild', { day: init.postDay });
      data = res;
      guild = res.guild ?? guild;
      fetchedAt = Date.now();
      stale = false;
      state.clear();
    } catch (e) {
      stale = data !== null;
      if (data === null) state.error(failure(e, 'Could not reach the guilds.'), () => void load());
      else state.clear();
    }
    loadingNow = false;
    draw();
    drawNudge();
  }

  async function join(next: Guild | null): Promise<void> {
    if (busy || me === null) return;
    busy = true;
    note = '';
    draw();
    try {
      const res = await api('POST /api/guild', { guild: next });
      guild = res.guild;
      me.guild = res.guild ?? undefined;
      leaving = false;
      stale = false;
      fetchedAt = 0;
      busy = false;
      draw();
      drawNudge();
      void load(); // the table now has the player in it
      return;
    } catch (e) {
      note = failure(e, 'Could not change your guild. Try again.');
    }
    busy = false;
    draw();
  }

  // ---- the score card's nudge
  const nudge = h('div', 'gf-nudge slip');
  function drawNudge(): void {
    nudge.hidden = me === null || guild !== null || later;
    if (nudge.hidden) return;
    nudge.replaceChildren(
      h('p', '', 'Race under a guild colour for the weekly Cup.'),
      h('div', 'gf-nudge-actions', button('gf-link', 'Later', () => ((later = true), store.set(LATER_KEY, '1'), drawNudge(), drawHead())), button('gf-link', 'Choose', () => openTab('guild')))
    );
  }

  draw();
  drawNudge();

  return {
    nudge,
    guild: () => guild,
    pane: {
      el,
      show() {
        if (Date.now() - fetchedAt > STALE_MS) void load();
      },
      hide() {
        /* nothing runs while hidden */
      },
      dispose() {
        /* nothing to stop */
      },
    },
  };
}
