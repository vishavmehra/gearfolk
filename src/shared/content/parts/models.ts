/// <reference types="vite/client" />
// Where each GLB lives, by asset id (ADR-033 folders, manifest `glbPath` without the `public/assets/models/` prefix).
// Kept here, not in src/assets.ts: that file is the critical-start manifest of the app entry (Agent 0); these are loaded on
// demand by `src/parts/loader.ts`. Only files that exist on disk are listed; a test checks them against the manifest.

export const MODEL_PATHS: Readonly<Record<string, string>> = {
  // shared mechanical library (Family A) and Music Box parts (Family C)
  gear_spur_10_m1: 'shared/spur_gear/gear_spur_10_m1.glb',
  gear_spur_12_m1: 'shared/spur_gear/gear_spur_12_m1.glb',
  gear_spur_16_m1: 'shared/spur_gear/gear_spur_16_m1.glb',
  gear_spur_18_m1: 'shared/spur_gear/gear_spur_18_m1.glb',
  gear_spur_20_m1: 'shared/spur_gear/gear_spur_20_m1.glb',
  gear_spur_22_m1: 'shared/spur_gear/gear_spur_22_m1.glb',
  gear_spur_24_m1: 'shared/spur_gear/gear_spur_24_m1.glb',
  gear_bevel_12: 'shared/bevel_gear/gear_bevel_12.glb',
  shaft_short: 'shared/shaft/shaft_short.glb',
  shaft_long: 'shared/shaft/shaft_long.glb',
  spring_standard: 'shared/spring/spring_standard.glb',
  spring_worn: 'shared/spring/spring_worn.glb',
  governor_standard: 'shared/governor/governor_standard.glb',
  winding_key: 'shared/winding_key/winding_key.glb',
  bearing_pillow_block: 'shared/structural/bearing_pillow_block.glb',
  cam_eccentric: 'shared/cam/cam_eccentric.glb',
  follower_roller: 'shared/follower/follower_roller.glb',
  pulley_standard: 'shared/pulley/pulley_standard.glb',
  // ADR-048: promoted from G2 and moved into public/ with the Well (WELL_FOUNTAIN_BLUEPRINT §11)
  ratchet_wheel: 'shared/ratchet/ratchet_wheel.glb',
  pawl_standard: 'shared/pawl/pawl_standard.glb',
  flywheel_standard: 'shared/flywheel/flywheel_standard.glb',
  bracket_support: 'shared/structural/bracket_support.glb',
  cylinder_music_box: 'shared/cylinder/cylinder_music_box.glb',
  comb_music_box: 'shared/comb/comb_music_box.glb',
  // Hardware of the Music Box deep build (ADR-050, family A `fastener`). The GLBs are built by the asset agents; until the manifest names them
  // a checkout may not have the files, which only skips the suites that need every file (tests/content/glb-contract.test.ts).
  pin_taper_2: 'shared/fastener/pin_taper_2.glb',
  pin_dowel_3: 'shared/fastener/pin_dowel_3.glb',
  collar_set_8: 'shared/fastener/collar_set_8.glb',
  washer_plain_8: 'shared/fastener/washer_plain_8.glb',
  bush_split_8: 'shared/fastener/bush_split_8.glb',
  screw_slot_m3: 'shared/fastener/screw_slot_m3.glb',
  clip_angle_small: 'shared/fastener/clip_angle_small.glb',
  // The fixed fitting at the front of every machine base (SOCKET_BaseHandle). Not a blueprint part, so no PartDefinition: the
  // place-in-town flow owns it. Listed so it can be loaded on demand like the rest (PartLoader.load).
  machine_base_handle: 'shared/interaction/machine_base_handle.glb',
  // Tockton machines (Families C to E): housings and their own pieces
  music_box_case: 'tockton/music_box/music_box_case.glb',
  carousel_base: 'tockton/carousel/carousel_base.glb',
  carousel_platform: 'tockton/carousel/carousel_platform.glb',
  carousel_horse: 'tockton/carousel/carousel_horse.glb',
  carousel_canopy: 'tockton/carousel/carousel_canopy.glb',
  carousel_lamp: 'tockton/carousel/carousel_lamp.glb',
  carousel_column: 'tockton/carousel/carousel_column.glb',
  windmill_base: 'tockton/windmill/windmill_base.glb',
  windmill_tower: 'tockton/windmill/windmill_tower.glb',
  windmill_sails: 'tockton/windmill/windmill_sails.glb',
  windmill_millstone: 'tockton/windmill/windmill_millstone.glb',
  // Clock Tower (Families A and F, ADR-047). The base is the housing; the shell stands on it and is not a blueprint part (the
  // tower's structural slots are meshes of these two files, see src/content/blueprints/clock-tower.ts).
  clock_tower_base: 'tockton/clock_tower/clock_tower_base.glb',
  clock_tower_shell: 'tockton/clock_tower/clock_tower_shell.glb',
  clock_face: 'tockton/clock_tower/clock_face.glb',
  clock_hands: 'tockton/clock_tower/clock_hands.glb',
  clock_bell: 'tockton/clock_tower/clock_bell.glb',
  pendulum_clock: 'shared/pendulum/pendulum_clock.glb',
  escapement_wheel: 'shared/escapement/escapement_wheel.glb',
  escapement_anchor: 'shared/escapement/escapement_anchor.glb',
  cam_hourly_chime: 'shared/cam/cam_hourly_chime.glb',
  spring_barrel: 'shared/spring/spring_barrel.glb',
  // The Well and the Belfry (ADR-048, `blender/scripts/gen_well.py`, `gen_belfry.py`): their housings and the Belfry's weathervane
  well_base: 'tockton/well/well_base.glb',
  belfry_base: 'tockton/belfry/belfry_base.glb',
  belfry_vane: 'tockton/belfry/belfry_vane.glb',
  // Saltwind (the harbour town; `blender/scripts/gen_winch.py`, `gen_lighthouse.py`): the Winch's crank, drum and housing, the Lighthouse's lens and housing
  crank_standard: 'shared/crank/crank_standard.glb',
  winch_base: 'saltwind/winch/winch_base.glb',
  winch_drum: 'saltwind/winch/winch_drum.glb',
  lighthouse_base: 'saltwind/lighthouse/lighthouse_base.glb',
  lighthouse_lens: 'saltwind/lighthouse/lighthouse_lens.glb',
};

/** The path of an asset's GLB under `assets/models/`, or undefined for an unknown asset id. */
export function modelPath(assetId: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(MODEL_PATHS, assetId) ? MODEL_PATHS[assetId] : undefined;
}

/** URL of an asset's GLB under the app's base path, or undefined for an unknown asset id. */
export function modelUrl(assetId: string): string | undefined {
  const path = modelPath(assetId);
  return path === undefined ? undefined : `${import.meta.env.BASE_URL}assets/models/${path}`;
}
