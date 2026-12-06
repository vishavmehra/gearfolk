// The Share button's states as pure data, so the rules are tested without a DOM.

/** Why the button is off, when it is. */
export type ShareBlock = 'logged_out' | 'shared' | 'practice' | 'sending';

export interface ShareInput {
  /** The player's Reddit name, or null when logged out. */
  name: string | null;
  /** True when this run is not ranked (a replay, a past day, or logged out): only a ranked score can be shared. */
  practice: boolean;
  /** True once today's reply is posted. */
  shared: boolean;
  /** True while the request is in flight. */
  sending: boolean;
  /** The last failure, to show instead of the usual line. */
  error?: string | null;
}

export interface ShareView {
  disabled: boolean;
  label: string;
  note: string;
  reason?: ShareBlock;
  /** True when `note` reports a failure. */
  isError: boolean;
}

/** What the Share button reads and whether it answers a tap. A logged-out player and an already-shared day are always off. */
export function shareView(i: ShareInput): ShareView {
  const label = `Reply as u/${i.name ?? 'you'}`;
  const note = "Posts your score in today's thread. Once a day, no spoilers.";
  if (i.name === null) return { disabled: true, label, note: 'Log in to Reddit to share your score.', reason: 'logged_out', isError: false };
  if (i.shared) return { disabled: true, label: 'Shared', note: "Your score is in today's thread.", reason: 'shared', isError: false };
  if (i.practice) return { disabled: true, label, note: 'Only a ranked run can be shared.', reason: 'practice', isError: false };
  if (i.sending) return { disabled: true, label: 'Sending…', note, reason: 'sending', isError: false };
  if (i.error) return { disabled: false, label, note: i.error, isError: true };
  return { disabled: false, label, note, isError: false };
}
