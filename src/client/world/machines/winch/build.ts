// The finished Saltwind Winch (a daily-puzzle machine of the harbour town): a `MachineRig` the bench and the demo can stand, built from `winch_base.glb`
// and the part GLBs seated at the blueprint's poses (`assembleMachine`).
//
// Everything that moves is driven by the solver's result, never by a clip:
//  - the spring (with the crank), the 10T drive gear, the 20T gear (with its 12T pinion and the ratchet), the 16T gear and the drum are rotors of their sockets,
//  - the ratchet turns clockwise, the way the Well's does, so the pawl rocks over each tooth and clicks exactly as the Well's pawl does,
//  - the rope winds on the drum: the hook rises by `metresPerRad` for each radian of drum, to the end of its travel (it never comes back down while it runs),
//    and the rope shortens with it (the rope node hangs from its top, so scaling it in Y draws it shorter).
// The gears need no tooth phase here: the blueprint poses carry it (gear-phase.ts), so the rotors start from the pose the socket seats.
import { WINCH, WINCH_ROPE } from '../../../../shared/content/blueprints';
import type { MaterialRegistry } from '../../materials';
import { axisOfGlb, createHinge, createRotor, turnHinge } from '../../town/motion';
import type { MachineRig, Rotor } from '../../town/motion';
import type { ModelSource } from '../../town/scene';
import type { Object3D } from '@iwsdk/core';
import { assembleMachine, machineModelPaths } from '../assemble';
import { PAWL_LIFT_RAD, pawlLift, RATCHET_TEETH } from '../well/build';

/** Nodes of `winch_base.glb` the builder moves: the rope (its origin is its top, on the drum's rim) and the hook (its origin is its eye). */
export const WINCH_NODE = { rope: 'Winch_Rope', hook: 'Winch_Hook' } as const;

/** Every file the finished Winch loads, for a warm-up while the player reads the letter. */
export const WINCH_MODEL_PATHS: readonly string[] = machineModelPaths(WINCH);

const TAU = Math.PI * 2;

/** How high the hook stands above its resting height once the drum has turned `drumAngle` radians: the rope wound on, clamped to the travel the quay allows. */
export const hookRise = (drumAngle: number): number => Math.min(WINCH_ROPE.travelM, Math.max(0, WINCH_ROPE.metresPerRad * drumAngle));

export async function buildWinch(source: ModelSource, registry: MaterialRegistry): Promise<MachineRig> {
  const { rig, base, parts } = await assembleMachine(WINCH, 'winch', source, registry);
  const turn = (socket: string, solverSocket: string = socket): Rotor => {
    const node = parts.get(socket) as Object3D;
    const rotor = createRotor(node, solverSocket, { axis: axisOfGlb(node) });
    rig.rotors.push(rotor);
    return rotor;
  };
  turn('spring');
  turn('crank', 'spring'); // the crank sits on the spring's arbor and unwinds with it
  turn('drive_gear');
  turn('mid_gear');
  turn('mid_pinion');
  const ratchet = turn('ratchet');
  turn('drum_gear');
  const drum = turn('drum');

  // The pawl rocks about its post once a tooth and clicks as it drops into the next gap.
  const pawl = createHinge(base, 'Part_Pawl');
  if (pawl) {
    rig.moving.push(pawl.node);
    let tooth = 0;
    rig.updaters.push((r) => {
      const progress = (-ratchet.theta * RATCHET_TEETH) / TAU; // teeth passed, counted the way the ratchet turns (clockwise)
      const whole = Math.floor(progress);
      turnHinge(pawl, -PAWL_LIFT_RAD * pawlLift(progress - whole)); // a positive turn would push the hook of the pawl into the ratchet
      if (whole > tooth && r.speed > 0.3) r.audio?.tick?.((whole & 1) as 0 | 1);
      tooth = whole;
    });
  }

  // The rope and the hook: the hook rises as the drum winds, and the rope, hung from the drum's rim, shortens to meet it.
  const rope = base.getObjectByName(WINCH_NODE.rope);
  const hook = base.getObjectByName(WINCH_NODE.hook);
  if (!rope || !hook) console.warn(`[gearfolk] winch_base has no ${WINCH_NODE.rope} or ${WINCH_NODE.hook}; the hook will not rise.`);
  else {
    rig.moving.push(rope, hook);
    const restY = hook.position.y;
    const ropeAtRest = WINCH_ROPE.topY - WINCH_ROPE.hookRestY;
    rig.updaters.push(() => {
      const rise = hookRise(drum.theta);
      hook.position.y = restY + rise;
      rope.scale.y = Math.max(0.02, (ropeAtRest - rise) / ropeAtRest);
    });
  }
  return rig;
}
