// The repair checklist's content and its keeping: what today's job asks of the player, step by step, and the parts of the machine. Pure (no DOM, no scene), so
// Vitest holds the steps to the real challenges. `ui/checklist.ts` draws it; the 3D scroll on the bench paints the same steps (`short`).

import type { Challenge } from '../../shared/api';
import { getBlueprint } from '../../shared/content/blueprints';
import { requirePart } from '../../shared/content/parts';
import { GRAND_TASK, grandStages, rulesOf, stageTitle } from '../../shared/race';
import type { ConditionRules } from '../../shared/race/conditions';
import { sheetSlots } from '../game/race-plan';
import { WOUND_BY_HAND } from '../world/stage-framing';
import { MACHINE_TITLES, symptomLine } from './format';
import { store } from './storage';

export interface ChecklistStep {
  id: string;
  /** The line on the sheet, in the game's own words (Run, X-ray, Finish). */
  title: string;
  /** What to tap, one sentence. */
  hint: string;
  /** The line on the bench's 3D scroll: a few words, set in large type. */
  short: string;
}

export interface ChecklistPart {
  id: string;
  label: string;
}

export interface ChecklistPlan {
  /** `day:machine`: what the crossed steps are kept under. */
  key: string;
  kind: 'repair' | 'grand';
  /** The sheet's title. */
  heading: string;
  eyebrow: string;
  /** The day's job in one sentence: the symptom of a repair, the task of a Grand Build. */
  job: string;
  /** What the job line is called ("The fault", "The build"). */
  jobLabel: string;
  steps: ChecklistStep[];
  partsHeading: string;
  /** A line under the parts heading, or null. */
  partsNote: string | null;
  parts: ChecklistPart[];
}

/** The X-ray step: the lens is optional (a Clean Repair is a run without it, without the Helper and with no wrong Run), and a condition may ration it or take the Helper. */
function xrayStep(rules: ConditionRules): ChecklistStep {
  const once = Number.isFinite(rules.xrayUses);
  const bonus = rules.helper ? 'Skip the lens, the Helper and any wrong Run for the Clean Repair bonus.' : 'The Helper is out today. Skip the lens and any wrong Run for the Clean Repair bonus.';
  return {
    id: 'xray',
    title: 'Optional: look inside with the X-ray lens',
    short: once ? 'X-ray (once only)' : 'X-ray (optional)',
    hint: `${once ? 'The lamp is low today, so the lens works once.' : 'Tap the X-ray lens to see what turns inside the case.'} ${bonus}`,
  };
}

/** The seven things a repair asks, in order. A machine with a winding key is wound before each Run; the others come wound. */
function repairSteps(key: boolean, rules: ConditionRules): ChecklistStep[] {
  const run = key ? 'Wind the key and press Run' : 'Press Run';
  return [
    { id: 'read', title: 'Read the letter and the symptom', short: 'Read the letter', hint: 'Tap Letter at the top to read it again. It says what the machine does wrong.' },
    { id: 'run1', title: `${run}, to watch the fault`, short: 'Run it, watch it', hint: key ? 'Tap the key to wind it, then Run, and see how it goes wrong.' : 'See how it goes wrong.' },
    xrayStep(rules),
    { id: 'pull', title: 'Find the faulty part and pull it out', short: 'Pull the bad part', hint: 'Tap the part you think is wrong, and it comes out of its socket.' },
    { id: 'seat', title: 'Seat the right part from the tray', short: 'Seat a tray part', hint: 'Tap a tray part, then tap the empty socket.' },
    { id: 'run2', title: `${run} again`, short: 'Run it again', hint: rules.helper ? 'It should run true. If not, try another part: the Helper can give a hint.' : 'It should run true. If not, try another part. The Helper is out today.' },
    { id: 'finish', title: 'Press Finish', short: 'Finish', hint: 'Finish lights once it runs true. Pressing it sends in your time.' },
  ];
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The Grand Build's seven stages, by the names the stage plaque uses ("Stage 3 of 7: the melody cylinder"), each with the parts it takes. */
function grandSteps(challenge: Challenge): ChecklistStep[] {
  const blueprint = getBlueprint(challenge.machine);
  const plan = grandStages(challenge.machine);
  return plan.stages.map((stage, i) => {
    const name = stageTitle(stage.id, stage.name);
    const names = blueprint ? stage.byHand.map((socket) => requirePart(blueprint.intended[socket]).name) : [];
    const parts = [...new Set(names)].map((n) => (names.filter((m) => m === n).length > 1 ? `${names.filter((m) => m === n).length} x ${n}` : n));
    const last = i === plan.stages.length - 1;
    const hint = `${parts.length > 0 ? `Parts: ${parts.join(', ')}.` : 'Tap a part, then its glowing socket.'}${last ? ' Then wind the key and press Run.' : ''}`;
    return { id: stage.id, title: `Stage ${i + 1}: ${name}`, short: capital(name.replace(/^the /, '')), hint };
  });
}

/** Today's checklist: the repair steps for a repair or a Saturday design, the seven stages for a Grand Build, and the machine's parts list. */
export function checklistFor(challenge: Challenge): ChecklistPlan {
  const grand = challenge.grand !== undefined;
  const blueprint = getBlueprint(challenge.machine);
  const machine = MACHINE_TITLES[challenge.machine] ?? 'the machine';
  const unlocked = new Set(challenge.unlocked);
  const parts = blueprint ? sheetSlots({ blueprint, unlocked, stages: grand ? grandStages(challenge.machine) : undefined }) : [];
  const named = !grand && parts.some((p) => unlocked.has(p.id));
  return {
    key: `${challenge.day}:${challenge.machine}`,
    kind: grand ? 'grand' : 'repair',
    heading: grand ? 'Build checklist' : 'Repair checklist',
    eyebrow: grand ? `Grand Build Sunday, ${machine}` : `Repair no. ${challenge.seasonDay}, ${machine}`,
    job: grand ? GRAND_TASK : symptomLine(challenge.symptom),
    jobLabel: grand ? 'The build. ' : 'The fault. ',
    steps: grand ? grandSteps(challenge) : repairSteps(WOUND_BY_HAND.has(challenge.machine), rulesOf(challenge.condition)),
    partsHeading: 'Parts on the bench',
    partsNote: named ? 'A part you may change is listed by its job, not its name.' : null,
    parts,
  };
}

// ---- keeping the crossed steps ----------------------------------------------------------------------------------------------

/** The one key. The `v1` is the shape below: change the shape, change the number, and an old value is ignored. */
export const CHECKLIST_KEY = 'gearfolk:checklist:v1';
/** How many days' worth is kept: the key stays a few hundred bytes. */
const KEEP = 12;

type Kept = Record<string, string[]>;

/** The store as `store` is: the checklist asks for nothing more. */
export interface Keeping {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

function read(keeping: Keeping): Kept {
  try {
    const raw = JSON.parse(keeping.get(CHECKLIST_KEY) ?? 'null') as { v?: unknown; days?: unknown } | null;
    if (raw?.v !== 1 || typeof raw.days !== 'object' || raw.days === null || Array.isArray(raw.days)) return {};
    const days: Kept = {};
    for (const [day, ids] of Object.entries(raw.days)) if (Array.isArray(ids)) days[day] = ids.filter((id): id is string => typeof id === 'string');
    return days;
  } catch {
    return {};
  }
}

/** The ids crossed off under `key`, only those that are steps of the plan (a step that no longer exists is not counted). */
export function readCrossed(plan: ChecklistPlan, keeping: Keeping = store): Set<string> {
  const valid = new Set(plan.steps.map((s) => s.id));
  return new Set((read(keeping)[plan.key] ?? []).filter((id) => valid.has(id)));
}

/** Keeps `crossed` under the plan's key (an empty set removes it), and forgets the oldest days beyond `KEEP`. */
export function writeCrossed(plan: ChecklistPlan, crossed: ReadonlySet<string>, keeping: Keeping = store): void {
  const days = read(keeping);
  delete days[plan.key]; // re-added last: the newest day is the last to be forgotten
  if (crossed.size > 0) days[plan.key] = plan.steps.map((s) => s.id).filter((id) => crossed.has(id));
  const kept = Object.fromEntries(Object.entries(days).slice(-KEEP));
  keeping.set(CHECKLIST_KEY, JSON.stringify({ v: 1, days: kept }));
}
