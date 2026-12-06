import { DistanceGrabbable, OneHandGrabbable, RayInteractable } from '@iwsdk/core';
import type { MeshStandardMaterial } from 'three';
import { BoxGeometry, Mesh, MeshStandardMaterial as Standard } from 'three';
import { describe, expect, it } from 'vitest';
import { GrabFeedbackSystem } from '../../src/client/world/grab-feedback.js';
import { GrabModeSystem } from '../../src/client/world/grab-mode.js';
import { ReturnsToRest } from '../../src/client/world/returns-to-rest-component.js';
import { SnapPart } from '../../src/client/world/interaction/components.js';
import { boot, run } from './world.js';

/** The two hooks the touch controller adds to the existing systems: a part that goes home by itself or glows when chosen, and parts with no grab component. */

function litPart(world: ReturnType<typeof boot>['world'], scene: ReturnType<typeof boot>['scene'], x: number) {
  const mesh = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), new Standard());
  mesh.position.set(x, 0, 0);
  scene.add(mesh);
  const entity = world.createEntity();
  entity.object3D = mesh;
  entity.addComponent(SnapPart, { partId: 'gear', family: 'spur_gear' });
  entity.addComponent(ReturnsToRest, {});
  return { entity, mesh };
}

describe('GrabFeedbackSystem for touch', () => {
  it('highlight glows a part until it is put out', () => {
    const { world, scene } = boot();
    world.registerSystem(GrabFeedbackSystem, { priority: 0 });
    const { entity, mesh } = litPart(world, scene, 0);
    run(world, 2);
    const material = mesh.material as MeshStandardMaterial;
    expect(material.emissiveIntensity).toBe(0);
    world.getSystem(GrabFeedbackSystem)?.highlight(entity, 0.8);
    run(world, 40);
    expect(material.emissiveIntensity).toBeGreaterThan(0.2);
    world.getSystem(GrabFeedbackSystem)?.highlight(entity, 0);
    run(world, 80);
    expect(material.emissiveIntensity).toBeCloseTo(0, 3);
  });

  it('puts the glow of a part out when it stops being grabbable (a locked machine part keeps no stuck warm wash)', () => {
    const { world, scene } = boot();
    world.registerSystem(GrabFeedbackSystem, { priority: 0 });
    const { entity, mesh } = litPart(world, scene, 0);
    run(world, 2);
    const material = mesh.material as MeshStandardMaterial;
    world.getSystem(GrabFeedbackSystem)?.highlight(entity, 1);
    run(world, 2); // the glow is on its way up, not yet at its target
    expect(material.emissiveIntensity).toBeGreaterThan(0);
    entity.removeComponent(ReturnsToRest); // the game locks a machine's own part in
    run(world, 2);
    expect(material.emissiveIntensity).toBe(0);
    run(world, 40);
    expect(material.emissiveIntensity).toBe(0); // and nothing brings it back
  });

  it('sendHome eases a part moved away back to where it lay', () => {
    const { world, scene } = boot();
    world.registerSystem(GrabFeedbackSystem, { priority: 0 });
    const { entity, mesh } = litPart(world, scene, -0.05);
    run(world, 2);
    mesh.position.set(0.1, 0.05, 0.02); // taken off a socket somewhere else
    world.getSystem(GrabFeedbackSystem)?.sendHome(entity);
    run(world, 40);
    expect(mesh.position.x).toBeCloseTo(-0.05, 4);
    expect(mesh.position.y).toBeCloseTo(0, 4);
  });
});

describe('GrabModeSystem.useTouch', () => {
  it('takes the grab components off every part, and gives later parts none', () => {
    const { world, scene } = boot();
    world.registerSystem(GrabModeSystem, { configData: { hands: false } });
    const early = litPart(world, scene, 0).entity;
    expect(early.hasComponent(DistanceGrabbable)).toBe(true);
    expect(early.hasComponent(RayInteractable)).toBe(true);
    world.getSystem(GrabModeSystem)?.useTouch();
    for (const c of [DistanceGrabbable, OneHandGrabbable, RayInteractable]) expect(early.hasComponent(c)).toBe(false);
    const late = litPart(world, scene, 0.05).entity;
    for (const c of [DistanceGrabbable, OneHandGrabbable, RayInteractable]) expect(late.hasComponent(c)).toBe(false);
    expect(early.hasComponent(ReturnsToRest)).toBe(true); // the feedback and snap systems still know the part
  });
});
