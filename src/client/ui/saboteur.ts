// Saboteur Saturday (P2): on Friday the community designs the next fault and votes for one. A design is three ids picked from lists the server sends
// (a machine, a socket, a part), so there is no free text. The server proves the design with the solver before it counts; this panel only asks and shows.

import type { SaboteurDesign, SaboteurEntry, SaboteurOption, SaboteurStateResponse } from '../../shared/api';
import { SABOTEUR_VOTES } from '../../shared/lists';
import { ApiError, api } from './api';
import { button, h, setEnabled } from './dom';
import { designLine, MACHINE_TITLES, partLabel, rejectionLine, socketLabel } from './format';
import { createStateView, createTip, failure, type Pane, type PaneCtx } from './pane';

/** Labels for a list of part ids, told apart when two read the same (`20-tooth gear (brass)` and `20-tooth gear (walnut)`). */
export function partChoices(ids: readonly string[]): { id: string; label: string }[] {
  const base = ids.map(partLabel);
  return ids.map((id, i) => {
    const clash = base.filter((b) => b === base[i]).length > 1;
    const material = /_([a-z]+)$/.exec(id)?.[1] ?? '';
    return { id, label: clash && material ? `${base[i]} (${material})` : (base[i] ?? id) };
  });
}

export function createSaboteurPane(ctx: PaneCtx): Pane {
  const { init } = ctx;
  const me = init.user;
  let data: SaboteurStateResponse | null = null;
  let fetchedAt = 0;
  let loadingNow = false;
  let sending = false;
  let note = '';
  let noteIsError = false;
  const picked: { machine?: SaboteurOption; socket?: string; partId?: string } = {};
  const voteNotes = new Map<string, string>();
  let votingId: string | null = null;

  const state = createStateView();
  const tip = createTip('saboteur', 'Pick a machine, one socket and a part that does not belong there. The workshop checks that it breaks and that the tray can mend it.');
  const head = h('div', 'gf-saboteur-head');
  const designer = h('div', 'gf-designer');
  const votes = h('div', 'gf-block');
  const chosen = h('div', 'gf-block');
  const content = h('div', 'gf-saboteur', head, chosen, designer, votes);
  content.hidden = true;
  const el = h('div', 'gf-pane gf-saboteur-pane', state.el, tip, content);

  // ---- the designer
  const chip = (label: string, on: boolean, tap: () => void): HTMLButtonElement => {
    const b = button('gf-opt', label, tap);
    b.setAttribute('aria-pressed', String(on));
    return b;
  };
  const step = (n: number, title: string, ...kids: HTMLElement[]): HTMLElement =>
    h('section', 'gf-step', h('h4', 'gf-step-title', h('span', 'gf-step-n', String(n)), title), h('div', 'gf-opts', ...kids));

  function drawDesigner(): void {
    if (!data || data.phase !== 'open') return void designer.replaceChildren();
    if (me === null) return void designer.replaceChildren(h('p', 'gf-lede', 'Log in to Reddit to design a fault or vote.'));
    const parts: HTMLElement[] = [h('h3', 'gf-h3', 'Design a fault')];
    if (data.mine) {
      parts.push(h('p', 'gf-lede gf-yours', h('strong', 'gf-lede-label', 'Your design'), designLine(data.mine.design), ` ${data.mine.votes} vote${data.mine.votes === 1 ? '' : 's'}. A new one replaces it.`));
    }
    const options = data.options;
    parts.push(
      step(1, 'Choose a machine', ...options.map((o) => chip(MACHINE_TITLES[o.machine] ?? o.machine, picked.machine?.machine === o.machine, () => {
        if (picked.machine?.machine !== o.machine) Object.assign(picked, { machine: o, socket: undefined, partId: undefined });
        drawDesigner();
      })))
    );
    const machine = picked.machine;
    if (machine) {
      parts.push(
        step(2, 'Choose a socket', ...machine.sockets.map((s) => chip(socketLabel(s.socket), picked.socket === s.socket, () => {
          if (picked.socket !== s.socket) Object.assign(picked, { socket: s.socket, partId: undefined });
          drawDesigner();
        })))
      );
    }
    const socket = machine?.sockets.find((s) => s.socket === picked.socket);
    if (machine && socket) {
      parts.push(
        step(3, 'Choose the wrong part', ...partChoices(socket.partIds).map((p) => chip(p.label, picked.partId === p.id, () => {
          picked.partId = p.id;
          drawDesigner();
        })))
      );
    }
    if (machine && socket && picked.partId) {
      const design: SaboteurDesign = { machine: machine.machine, socket: socket.socket, partId: picked.partId };
      const submit = button('gf-primary', sending ? 'Proving it…' : 'Submit this design', () => void submitDesign(design));
      setEnabled(submit, !sending);
      ctx.skins.plaque(submit);
      parts.push(
        h('p', 'gf-lede gf-summary', h('strong', 'gf-lede-label', 'Your fault'), designLine(design), ' The solver works out what players will notice.'),
        submit
      );
    }
    if (note) parts.push(h('p', `gf-note${noteIsError ? ' gf-note--error' : ''}`, note));
    designer.replaceChildren(...parts);
  }

  // ---- votes and the pick
  function entryRow(e: SaboteurEntry): HTMLElement {
    const left = data?.votesLeft ?? 0;
    const vote = button('gf-ghost gf-ghost--small', e.voted ? 'Voted' : 'Vote', () => void toggleVote(e));
    vote.setAttribute('aria-pressed', String(e.voted));
    setEnabled(vote, !(e.mine || (!e.voted && left <= 0) || votingId === e.id || me === null));
    const why = voteNotes.get(e.id);
    return h(
      'li',
      `gf-entry${e.mine ? ' is-mine' : ''}`,
      h('div', 'gf-entry-text', h('strong', 'gf-name', `u/${e.name}`, ...(e.mine ? [h('em', '', ' you')] : [])), h('span', 'gf-entry-design', designLine(e.design))),
      h('div', 'gf-entry-side', h('span', 'gf-pts', `${e.votes}`, h('small', '', e.votes === 1 ? ' vote' : ' votes')), vote),
      ...(why ? [h('p', 'gf-note gf-note--error', why)] : [])
    );
  }

  function drawVotes(): void {
    if (!data || data.phase !== 'open') return void votes.replaceChildren();
    votes.replaceChildren(
      h('h3', 'gf-h3', 'Vote for a fault'),
      h('p', 'gf-live', `${Math.max(0, data.votesLeft)} of ${SABOTEUR_VOTES} votes left. The most-voted design is Saturday’s repair.`),
      data.entries.length === 0
        ? h('p', 'gf-empty-line', 'No designs yet. Be the first to break something.')
        : h('ul', 'gf-entries', ...data.entries.map(entryRow))
    );
  }

  function drawChosen(): void {
    if (!data?.chosen) return void chosen.replaceChildren();
    const c = data.chosen;
    chosen.replaceChildren(
      h('h3', 'gf-h3', 'Saturday’s fault is chosen'),
      h('p', 'gf-lede', designLine(c.design)),
      h('p', 'gf-credit', `Designed by u/${c.credit}, picked by ${c.votes} vote${c.votes === 1 ? '' : 's'}.`)
    );
  }

  function draw(): void {
    if (!data) return;
    head.replaceChildren(
      h('p', 'gf-lede', data.phase === 'open' ? 'Every Saturday the repair is a fault one of you designed. Fridays are for designing and voting.' : 'The community has picked this Saturday’s fault. Tomorrow the bench is broken just so.')
    );
    drawChosen();
    drawDesigner();
    drawVotes();
    content.hidden = false;
    state.clear();
  }

  // ---- calls
  async function load(): Promise<void> {
    if (loadingNow) return;
    loadingNow = true;
    if (data === null) {
      content.hidden = true;
      state.loading('Unrolling the workshop lists…');
    }
    try {
      data = await api('GET /api/saboteur', {});
      fetchedAt = Date.now();
      draw();
    } catch (e) {
      if (data === null) state.error(failure(e, 'Could not reach the Saboteur desk.'), () => void load());
      else state.clear();
    }
    loadingNow = false;
  }

  async function submitDesign(design: SaboteurDesign): Promise<void> {
    if (sending || !data) return;
    sending = true;
    note = '';
    drawDesigner();
    try {
      const res = await api('POST /api/saboteur', { design });
      data.mine = res.entry;
      data.entries = [res.entry, ...data.entries.filter((e) => !e.mine && e.id !== res.entry.id)].sort((a, b) => b.votes - a.votes);
      note = 'Design accepted. The solver proved it.';
      noteIsError = false;
    } catch (e) {
      note = e instanceof ApiError && e.status === 422 ? rejectionLine(e.saboteurReason) : failure(e, 'Could not send your design. Try again.');
      noteIsError = true;
    }
    sending = false;
    drawDesigner();
    drawVotes();
  }

  async function toggleVote(e: SaboteurEntry): Promise<void> {
    if (votingId || !data) return;
    votingId = e.id;
    voteNotes.delete(e.id);
    drawVotes();
    try {
      const res = await api('POST /api/saboteur/vote', { id: e.id, on: !e.voted });
      e.voted = !e.voted;
      e.votes = res.votes;
      data.votesLeft = res.votesLeft;
      data.entries.sort((a, b) => b.votes - a.votes);
    } catch (err) {
      voteNotes.set(e.id, failure(err, 'Could not record that vote. Try again.'));
    }
    votingId = null;
    drawVotes();
  }

  return {
    el,
    show() {
      if (!data || Date.now() - fetchedAt > 20_000) void load();
    },
    hide() {
      /* nothing runs while hidden */
    },
    dispose() {
      /* nothing to stop */
    },
  };
}
