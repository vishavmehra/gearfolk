// Touch input for the bench (contract C-CMD): pointer events -> commands -> the game's own paths. See controller.ts for the gestures.

export { commands, commandClock, stamp } from './commands';
export type { Command, CommandBody, Executor } from './commands';
export { installTouch } from './controller';
export type { Touch, TouchOptions } from './controller';
export { BenchExecutor, entitiesWith, seatedIn, socketStatus } from './executor';
export type { BenchView, Pressable } from './executor';
export { CircleWind, PointerGesture, TAP_MAX_MS, TAP_SLOP_PX } from './gesture';
export { gatherHits, MIN_TARGET_PX, TAP_REACH_PX } from './pick';
export { commandOf, plaqueCommand, resolveDown, resolvePointer } from './resolve';
export type { Action, DownTarget, Hit } from './resolve';
