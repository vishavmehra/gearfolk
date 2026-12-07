// The stage gate of a Sunday Grand Build: one stage of the Music Box is open at a time. It arms only the open stage's sockets (`applyArming`, so the snap system and the
// touch layer both take them and nothing else), shows only the open stage's parts in the tray (the later stages' lie hidden in their own compartments, which never
// reshuffle), and seals each stage's parts once it is complete. The parts go in through the race's own path (`seatNow`, `snapped`); this only decides what may.

import type { Entity, Object3D } from '@iwsdk/core';
import type { Assembly, MachineBlueprint, StagesPlan } from '../../shared/content/blueprints';
import { sameView, stageParts, stageViewOf } from '../game/grand-plan';
import type { GrandStageView } from '../game/grand-plan';
import { applyArming } from './interaction/arming';
import { SnappedTo, Socket } from './interaction/components';
import type { PartInstance } from './parts';

/** A part that has just become the open stage's pops in over this many seconds. */
const POP_S = 0.35;

export interface GrandStagesOptions {
  readonly blueprint: MachineBlueprint;
  readonly plan: StagesPlan;
  /** Blueprint socket id to socket entity, for the machine on the bench. */
  readonly sockets: ReadonlyMap<string, Entity>;
  /** Every part of the bench. */
  readonly parts: () => readonly PartInstance[];
  /** What stands in the machine now, hardware included. */
  readonly assembly: () => Assembly;
  /** Makes a seated part the machine's own: nothing takes it out again. */
  readonly seal: (part: Entity) => void;
  /** Called when the stage, or how much of it is in, changes. */
  readonly onView: (view: GrandStageView) => void;
  /** `prefers-reduced-motion`: parts appear without the pop. */
  readonly reducedMotion?: boolean;
}

interface Pop {
  readonly object: Object3D;
  readonly base: number;
  t: number;
}

export class GrandStages {
  private readonly stageOf = new Map<string, number>();
  /** The parts that are on show: the ones a stage has opened (a part that is not in here and is due to show pops in). */
  private readonly shown = new Set<Object3D>();
  private readonly sealed = new Set<Entity>();
  private readonly pops: Pop[] = [];
  private view: GrandStageView | null = null;

  constructor(private readonly opt: GrandStagesOptions) {
    stageParts(opt.blueprint, opt.plan).forEach((ids, index) => ids.forEach((id) => this.stageOf.set(id, index)));
    for (const part of opt.parts()) this.shown.add(part.object); // spawned in view: the first sync only puts the later stages' away
  }

  /** The stage the build is at now (as of the last `sync`). */
  current(): GrandStageView | null {
    return this.view;
  }

  /**
   * Brings the bench to what the assembly says: the open stage's sockets armed, its parts in the tray, the completed stages' parts sealed. Returns the view; calls
   * `onView` when it changed. Call after every seat and pull, and once when the bench is set out.
   */
  sync(): GrandStageView {
    const { blueprint, plan, sockets } = this.opt;
    const view = stageViewOf(blueprint, plan, this.opt.assembly());
    applyArming(sockets, view.armed);
    const open = view.complete ? plan.stages.length : view.stage - 1;
    for (const part of this.opt.parts()) {
      const index = this.stageOf.get(part.partId) ?? 0;
      const object = part.object;
      if (index > open) {
        object.visible = false;
        this.shown.delete(object);
        continue;
      }
      object.visible = true;
      if (!this.shown.has(object)) {
        this.shown.add(object);
        this.pop(object);
      }
      if (index < open && part.entity.hasComponent(SnappedTo) && !this.sealed.has(part.entity)) {
        this.sealed.add(part.entity);
        this.opt.seal(part.entity);
      }
    }
    const changed = !sameView(this.view, view);
    this.view = view;
    if (changed) this.opt.onView(view);
    return view;
  }

  /** What the Helper points at: the first open socket's node and a loose part that belongs in it. */
  next(): { part: PartInstance | undefined; node: Object3D | null } {
    const id = this.view?.armed[0];
    if (id === undefined) return { part: undefined, node: null };
    const partId = this.opt.blueprint.intended[id];
    const part = this.opt.parts().find((p) => p.partId === partId && p.object.visible && !p.entity.hasComponent(SnappedTo));
    return { part, node: (this.opt.sockets.get(id)?.getValue(Socket, 'node') as Object3D | undefined) ?? null };
  }

  /** Steps the pops. True while one is still growing (the page keeps drawing). */
  update(dt: number): boolean {
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pop = this.pops[i];
      pop.t += dt;
      const u = Math.min(1, pop.t / POP_S);
      pop.object.scale.setScalar(Math.max(0.001, pop.base * (1 - (1 - u) ** 3)));
      if (u >= 1) this.pops.splice(i, 1);
    }
    return this.pops.length > 0;
  }

  private pop(object: Object3D): void {
    if (this.opt.reducedMotion) return;
    const base = object.scale.x;
    object.scale.setScalar(base * 0.001);
    this.pops.push({ object, base, t: 0 });
  }
}
