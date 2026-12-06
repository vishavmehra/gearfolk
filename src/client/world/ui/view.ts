import type { LetterDef } from '../../../shared/game/content.js';
import type { Mode, ModeState } from '../game/modes.js';
import type { ResultView } from './copy.js';

/** What the player has done inside a mode, which the mode state machine does not record. */
export interface LocalFlow {
  /** The trunk lid and its withdrawal. `gone` for a returning player, whose town is already out. */
  trunk: 'closed' | 'opening' | 'withdrawing' | 'gone';
  envelope: 'sealed' | 'open';
  parcel: 'closed' | 'open';
  /** The last Run's verdict, cleared when the player goes back to Build. */
  result: ResultView | null;
}

/**
 * Whether the town's models are in. A first-time player's page is usable before they are (4.4 MiB load behind the landing, src/index.ts),
 * so the trunk can be opened first: the town is then `loading` (a short wait) or `failed` (the player can try again).
 */
export type TownLoad = 'loading' | 'ready' | 'failed';

export const freshLocal = (): LocalFlow => ({ trunk: 'closed', envelope: 'sealed', parcel: 'closed', result: null });

export interface ViewContext {
  letter: LetterDef | null;
  closing: string | null;
  giftAvailable: boolean;
  /** Today's daily repair can be started now (`GameSession.dailyRepair`): the "Repair" medallion shows in the town. */
  dailyAvailable?: boolean;
  /** The X-ray hint setting (SaveV1 `settings.xrayHint`). */
  xrayHint: boolean;
  /** A build with stages is on the bench (the director gave the UI a step list): the Helper medallion shows while it is built and wound (ADR-050). */
  helper?: boolean;
  /** The first-build difficulty card is due: the next build has stages and the player has not chosen a level yet. It stands over the closed parcel. */
  chooseDifficulty?: boolean;
  /** Whether the town's models are in (`TownLoad`). Absent: they are, which is every page that has no deferred town. */
  townLoad?: TownLoad;
  /**
   * The daily race: the bench is the whole game. No trunk, no letter or closing card, no parcel (the tray and the sheet are out from the first frame), no
   * pause, gift or daily medallion, no town to wait for, and the Helper is always on offer while the machine is built or wound.
   */
  race?: boolean;
}

export interface View {
  trunk: boolean;
  envelope: 'hidden' | 'sealed' | 'open';
  closingCard: boolean;
  bench: boolean;
  parcel: 'hidden' | 'closed' | 'open';
  /** Tray and blueprint appear when the parcel opens. */
  tray: boolean;
  blueprint: boolean;
  /** The run sign's post and label: the wind counter or result in Wind, the "It works!" label that stays through Place. */
  runSign: boolean;
  /** The Run and Adjust plaques: Wind only. */
  runControls: boolean;
  /** `Place` hint label above the bench, for a player who arrives in Place without a result to show. */
  placeHint: boolean;
  pauseButton: boolean;
  giftButton: boolean;
  /** The daily repair medallion (ADR-027): the town, when today's repair is on offer. */
  dailyButton: boolean;
  /** The lens button (the accessible way to X-ray): wherever a machine is being built or carried. */
  lens: boolean;
  /** The Helper medallion (ADR-050): with the tray, while a machine with stages is built or wound. */
  helperButton: boolean;
  /** The X-ray hint: after a run that did not work out, when looking inside can help, and only if the player left the hint on. */
  xrayHint: boolean;
  panel: 'none' | 'pause' | 'restart' | 'gift' | 'difficulty';
  /** The slip over the town once the trunk has opened but the town is not there: it is still `waiting` to arrive, or `failed` to load and offers a retry. */
  townCue: 'none' | 'waiting' | 'failed';
}

const BENCH_MODES: readonly Mode[] = ['build', 'wind', 'place'];

/**
 * The single place that says which props exist in which mode (UI_UX_SPEC §6 to §17; GAMEPLAY_SYSTEMS §3). Pure: the same mode state
 * and local progress always give the same view, so a returning player and a continuing one see the same thing.
 * Pause shows the view of the mode it will return to, with its panel over it.
 */
export function viewFor(state: ModeState, local: LocalFlow, ctx: ViewContext): View {
  const paused = state.mode === 'pause';
  const mode: Mode = paused ? (state.resume ?? 'town') : state.mode;
  const bench = BENCH_MODES.includes(mode);
  const race = ctx.race === true;
  const parcelOpen = bench && (race || local.parcel === 'open');
  const inTown = mode === 'town' && !race;
  const panel: View['panel'] = paused
    ? (state.restartArmed ? 'restart' : 'pause')
    : mode === 'gift'
      ? 'gift'
      : ctx.chooseDifficulty === true && mode === 'build' && local.parcel === 'closed'
        ? 'difficulty'
        : 'none';
  const townLoad = ctx.townLoad ?? 'ready';
  return {
    trunk: !race && (mode === 'intro' || local.trunk === 'opening' || local.trunk === 'withdrawing'),
    envelope: inTown && ctx.letter !== null ? (local.envelope === 'open' ? 'open' : 'sealed') : 'hidden',
    // The card stays up beside the sealed envelope of an optional letter (they come after the story), and gives the reading spot to the open letter.
    closingCard: inTown && !paused && ctx.closing !== null && (ctx.letter === null || (ctx.letter.optional === true && local.envelope !== 'open')),
    bench,
    parcel: !bench || race ? 'hidden' : parcelOpen ? 'open' : 'closed',
    tray: parcelOpen,
    blueprint: parcelOpen,
    runSign: mode === 'wind' || (mode === 'place' && local.result !== null),
    runControls: mode === 'wind',
    placeHint: mode === 'place' && local.result === null,
    pauseButton: !race && !paused && mode !== 'gift',
    giftButton: inTown && ctx.giftAvailable && !paused,
    dailyButton: inTown && ctx.dailyAvailable === true && !paused,
    lens: bench && !paused,
    helperButton: ctx.helper === true && parcelOpen && (mode === 'build' || mode === 'wind') && !paused,
    xrayHint: bench && !paused && ctx.xrayHint && local.result !== null && !local.result.canContinue,
    panel,
    // Nothing to wait for before the trunk opens (the town is hidden until then); a panel has the player's attention and covers the spot.
    townCue: race || mode === 'intro' || panel !== 'none' || townLoad === 'ready' ? 'none' : townLoad === 'failed' ? 'failed' : 'waiting',
  };
}
