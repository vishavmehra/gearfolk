// The finished Saltwind Lighthouse (a daily-puzzle machine of the harbour town): a `MachineRig` the bench and the demo can stand, built from
// `lighthouse_base.glb` and the part GLBs seated at the blueprint's poses (`assembleMachine`).
//
// Everything that moves is driven by the solver's result, never by a clip: the spring (with its key), the pinion, both stages of the train, bevel A, bevel B, the
// vertical shaft and the lens are rotors of their own sockets, so the lens turns exactly as fast as the blueprint's gear ratios make it.
// The lamp is the lens's bulb (`Mat_WarmEmissive`, the palette's lamp light #FFC66D): it is dark while the machine stands and glows as it runs, with two soft beams
// (additive cones that fade to nothing) running out along the lens's two panels, so the beam sweeps the harbour as the lens turns.
// The gears need no tooth phase here: the blueprint poses carry it (gear-phase.ts), so the rotors start from the pose the socket seats.
import { AdditiveBlending, Color, CylinderGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import type { MeshStandardMaterial } from 'three';
import { LIGHTHOUSE } from '../../../../shared/content/blueprints';
import type { MaterialRegistry } from '../../materials';
import { axisOfGlb, createRotor } from '../../town/motion';
import type { MachineRig, Rotor } from '../../town/motion';
import type { ModelSource } from '../../town/scene';
import type { Object3D } from '@iwsdk/core';
import { assembleMachine, machineModelPaths } from '../assemble';

/** The lamp's bulb in `lighthouse_lens.glb`. */
export const LIGHTHOUSE_BULB_NODE = 'LighthouseLens_Bulb';
/** The two beams are children of the lens, named so a test or a probe can find them. */
export const LIGHTHOUSE_BEAM_NAME = 'Lighthouse_Beam';

/** Every file the finished Lighthouse loads, for a warm-up while the player reads the letter. */
export const LIGHTHOUSE_MODEL_PATHS: readonly string[] = machineModelPaths(LIGHTHOUSE);

/** The bulb's glow while the lamp is off, as a share of its lit strength, and how strong the beams are at full run. */
export const LAMP_OFF_GLOW = 0.1;
const BEAM_OPACITY = 0.55;
/** A beam: starts just outside the lens's panels (radius 22 mm) and runs 14 cm, widening from 3 mm to 3 cm. */
const BEAM = { from: 0.022, length: 0.14, r0: 0.003, r1: 0.03, segments: 14 } as const;
const LAMP = new Color(0xffc66d);

/** One beam along local +X, as an open cone whose vertex colour fades to black (additive blending) away from the lens. */
function beamGeometry(): CylinderGeometry {
  const g = new CylinderGeometry(BEAM.r1, BEAM.r0, BEAM.length, BEAM.segments, 6, true); // top (+Y) wide, bottom (-Y) at the lens
  g.rotateZ(-Math.PI / 2); // +Y becomes +X: the wide end is far from the lens
  g.translate(BEAM.from + BEAM.length / 2, 0, 0);
  const pos = g.getAttribute('position');
  const colours = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getX(i) - BEAM.from) / BEAM.length));
    const k = (1 - t) ** 1.6;
    colours.set([LAMP.r * k, LAMP.g * k, LAMP.b * k], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return g;
}

export async function buildLighthouse(source: ModelSource, registry: MaterialRegistry): Promise<MachineRig> {
  const { rig, parts } = await assembleMachine(LIGHTHOUSE, 'lighthouse', source, registry);
  const turn = (socket: string, solverSocket: string = socket): Rotor => {
    const node = parts.get(socket) as Object3D;
    const rotor = createRotor(node, solverSocket, { axis: axisOfGlb(node) });
    rig.rotors.push(rotor);
    return rotor;
  };
  turn('spring');
  turn('key', 'spring'); // the key sits on the spring's arbor and unwinds with it
  turn('pinion');
  turn('mid_gear');
  turn('mid_pinion');
  turn('drive_gear');
  turn('bevel_a');
  turn('bevel_b');
  turn('shaft');
  const lens = turn('lens');

  // The lamp: the bulb gets a material of its own (the library's is shared by every lamp in the town), lit by how fast the machine runs.
  let bulb: MeshStandardMaterial | undefined;
  let litIntensity = 1.5;
  lens.node.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh !== true || bulb || !(mesh.name === LIGHTHOUSE_BULB_NODE || mesh.parent?.name === LIGHTHOUSE_BULB_NODE)) return;
    bulb = (mesh.material as MeshStandardMaterial).clone();
    litIntensity = bulb.emissiveIntensity;
    mesh.material = bulb;
  });
  if (!bulb) console.warn(`[gearfolk] lighthouse_lens has no ${LIGHTHOUSE_BULB_NODE}; the lamp will not glow.`);

  const beamMaterial = new MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const geometry = beamGeometry();
  for (const side of [1, -1]) {
    const beam = new Mesh(geometry, beamMaterial);
    beam.name = LIGHTHOUSE_BEAM_NAME;
    beam.scale.x = side; // the second beam is the first one turned about the lens's axis, out of the other panel
    beam.raycast = () => undefined; // a beam is light, never something a hand can grab
    beam.frustumCulled = false;
    lens.node.add(beam);
  }
  rig.updaters.push((r) => {
    if (bulb) bulb.emissiveIntensity = litIntensity * (LAMP_OFF_GLOW + (1 - LAMP_OFF_GLOW) * r.speed);
    beamMaterial.opacity = BEAM_OPACITY * r.speed;
  });
  return rig;
}
