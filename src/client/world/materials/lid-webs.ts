/**
 * The music box's lid, repaired at load. Its four polished-brass straps are modelled as solid slices of the lid's vault, 8 mm thick: each slice's
 * two big faces (normal +-x) stand inside the open lid as flat plates that run into the walnut's curved inner face in a saw-tooth line. They drew as
 * jagged brass sheets (black, before the metals were lightened) across the lid's inside, the first thing the splash and the bench show. The straps
 * are meant to be seen from outside, so the plates are dropped and the thin skin of each strap (the faces near the vault's edge, and the underside)
 * stays. The lid's walnut end walls also face +-x and are never touched: only the polished brass is trimmed.
 */
import type { Mesh } from '@iwsdk/core';

const LID_PART = /^MusicBoxCase_Lid_/;
const BRASS = 'Mat_PolishedBrass';
/** A face counts as a plate when its normal is this close to +-x. */
export const PLATE_NORMAL_X = 0.9;
/** The outermost fraction of the vault (0 centre, 1 skin) that stays: the strap's visible edge. Inside it, a +-x face is a plate. */
export const SKIN_RADIUS = 0.93;

/** Drops the plates from a lid mesh in place (its index only, so the shared vertex data is untouched). Returns how many triangles went. Safe to call twice. */
export function trimLidWebs(mesh: Mesh): number {
  const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!LID_PART.test(mesh.name) || m?.name !== BRASS) return 0;
  const g = mesh.geometry;
  const index = g.getIndex();
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  if (!index || !nrm || g.userData.gfLidTrimmed === true) return 0;
  g.userData.gfLidTrimmed = true;
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const y0 = box.min.y;
  const height = Math.max(box.max.y - box.min.y, 1e-6);
  const zMid = (box.max.z + box.min.z) / 2;
  const halfWidth = Math.max((box.max.z - box.min.z) / 2, 1e-6);
  const keep: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    const nx = (nrm.getX(a) + nrm.getX(b) + nrm.getX(c)) / 3;
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const radius = Math.hypot((y - y0) / height, (z - zMid) / halfWidth);
    if (Math.abs(nx) > PLATE_NORMAL_X && radius < SKIN_RADIUS) continue;
    keep.push(a, b, c);
  }
  const dropped = (index.count - keep.length) / 3;
  if (dropped > 0) g.setIndex(keep);
  return dropped;
}
