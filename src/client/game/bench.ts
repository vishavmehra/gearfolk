// The race controller's view of the 3D bench: `Gameplay` behind the `RaceBenchPort` the controller asks for. Thin on purpose; the logic is Gameplay's.

import type { Entity } from '@iwsdk/core';
import { Socket } from '../world/interaction/components';
import type { Gameplay } from '../world/gameplay';
import { partIdOf } from '../touch/executor';
import type { RaceBenchPort, RaceVerdict } from './race';

/** The bench as the controller sees it, and the winding key's count for the panels: `byHand` is false for a machine with no key to turn. */
export type RaceBench = RaceBenchPort & { onWind(cb: (units: number, max: number, byHand: boolean) => void): () => void };

/** Wraps the loop as the controller's bench. Takes over `gameplay.raceHooks`: one controller per page. */
export function benchPortOf(gameplay: Gameplay): RaceBench {
  const winds = new Set<(units: number, max: number, byHand: boolean) => void>();
  const runStarts = new Set<() => void>();
  const verdicts = new Set<(v: RaceVerdict) => void>();
  const xrays = new Set<(on: boolean) => void>();
  gameplay.raceHooks = {
    runStart: () => runStarts.forEach((cb) => cb()),
    verdict: (status, build) => verdicts.forEach((cb) => cb({ status, build })),
    xray: (on) => xrays.forEach((cb) => cb(on)),
    wind: (units, max, byHand) => winds.forEach((cb) => cb(units, max, byHand)),
  };
  const subscribe =
    <T>(set: Set<T>) =>
    (cb: T): (() => void) => {
      set.add(cb);
      return () => void set.delete(cb);
    };
  return {
    begin: (challenge) => gameplay.startRace(challenge),
    pressRun: () => gameplay.pressPlaque('UI_Run'),
    pressHelper: () => gameplay.pressPlaque('UI_Helper'),
    setXray: (on) => gameplay.setXray(on),
    xrayOn: () => gameplay.xrayOn(),
    reset: () => gameplay.resetRace(),
    occupantOf: (socket) => {
      const occupant = gameplay.benchSockets().get(socket)?.getValue(Socket, 'occupant') as Entity | null | undefined;
      return occupant?.active ? partIdOf(occupant) || null : null;
    },
    onRunStart: subscribe(runStarts),
    onVerdict: subscribe(verdicts),
    onXray: subscribe(xrays),
    onWind: subscribe(winds),
  };
}
