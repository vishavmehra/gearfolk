/**
 * The frozen and awake looks (CLAUDE.md §8) and the wake ripple, done once in the shared library materials (ADR-032).
 *
 * The registry owns one material per library name. This patches those instances through `onBeforeCompile`, so no material is
 * cloned per object and the cost is one program variant per material type. Two shared uniforms drive it:
 *  - `uGfToTown`: world -> town-local matrix. The vertex shader turns each vertex into town space, where the scenery volumes
 *    and the ripple sources (layout.ts) are constants at scale 1, whatever the town scale or the table's pose.
 *  - `uGfWake[i]`: (ripple radius, glow) of source i, from `WakeField`.
 * A fragment inside a scenery volume is frozen (saturation 0.15, cool tint, emissive off) until a ripple has reached it; the
 * ripple's front carries a thin warm glow. Fragments outside every volume (machines, workbench, trunk, hands) are untouched.
 * Nothing allocates per frame: the system copies numbers into these uniforms.
 *
 * Two more uniforms serve the dressing and the night (ADR-045, PRODUCT_SPEC F16): `uGfDress` is the byte grid of dressing.ts
 * (the wake group bits of every house, prop and lamp post, read above the paving), and `uGfNight` (0 day, 1 night) strengthens
 * the emissive windows and lamp bulbs of the scenery, which carry the town at night.
 */
import { DataTexture, Matrix4, NearestFilter, RGFormat, UnsignedByteType, Vector2 } from '@iwsdk/core';
import type { Material, WebGLProgramParametersWithUniforms } from '@iwsdk/core';
import type { MaterialRegistry } from '../materials';
import { dressingGrid } from './dressing-table';
import { DRESS_GRID, DRESS_READ_Y_M, MAX_SCENERY_BOXES, MAX_WAKE_SOURCES, SCENERY_BOXES, WAKE_SOURCES, type Box, type WakeSource } from './layout';
import { FROZEN_RESIDUAL, FROZEN_TINT } from './wake';

export interface WakeUniforms {
  uGfToTown: { value: Matrix4 };
  uGfWake: { value: Vector2[] };
  uGfDress: { value: DataTexture };
  uGfNight: { value: number };
}

/** How much brighter the scenery's emissive surfaces are at full night: windows and lamp bulbs carry the dark town. */
export const NIGHT_GLOW = 1.2;

/**
 * The dressing's wake groups as a 120 x 60 texture of two bytes a cell (red the low byte of the group bits, green the high byte:
 * sixteen groups), nearest, no mips, built once from the table in dressing-table.ts.
 */
export function createDressTexture(bits: Uint16Array = dressingGrid()): DataTexture {
  const bytes = new Uint8Array(bits.length * 2);
  for (let i = 0; i < bits.length; i++) {
    bytes[i * 2] = bits[i] & 0xff;
    bytes[i * 2 + 1] = bits[i] >> 8;
  }
  const texture = new DataTexture(bytes, DRESS_GRID.w, DRESS_GRID.h, RGFormat, UnsignedByteType);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** `grid` is the dressing's wake grid: Tockton's table unless the town is another one (Saltwind's, saltwind.ts). */
export function createWakeUniforms(grid?: Uint16Array): WakeUniforms {
  return {
    uGfToTown: { value: new Matrix4() },
    uGfWake: { value: Array.from({ length: MAX_WAKE_SOURCES }, () => new Vector2(-1, 0)) },
    uGfDress: { value: createDressTexture(grid) },
    uGfNight: { value: 0 },
  };
}

const f = (n: number): string => n.toFixed(5);
const vec3 = (v: readonly [number, number, number]): string => `vec3( ${f(v[0])}, ${f(v[1])}, ${f(v[2])} )`;

/** GLSL constants for the volumes and sources. Unused box slots are empty (min above max); unused sources sit at the origin. */
export function constants(boxes: readonly Box[], sources: readonly WakeSource[]): string {
  const empty: Box = { min: [1, 1, 1], max: [-1, -1, -1], group: 0 };
  const b = Array.from({ length: MAX_SCENERY_BOXES }, (_, i) => boxes[i] ?? empty);
  const s = Array.from({ length: MAX_WAKE_SOURCES }, (_, i) => sources[i] ?? { x: 0, z: 0, wakes: 0 });
  return [
    `#define GF_BOXES ${MAX_SCENERY_BOXES}`,
    `#define GF_SOURCES ${MAX_WAKE_SOURCES}`,
    `const vec3 GF_BOX_MIN[ GF_BOXES ] = vec3[ GF_BOXES ]( ${b.map((x) => vec3(x.min)).join(', ')} );`,
    `const vec3 GF_BOX_MAX[ GF_BOXES ] = vec3[ GF_BOXES ]( ${b.map((x) => vec3(x.max)).join(', ')} );`,
    `const int GF_BOX_GROUP[ GF_BOXES ] = int[ GF_BOXES ]( ${b.map((x) => x.group).join(', ')} );`,
    `const vec2 GF_SRC_POS[ GF_SOURCES ] = vec2[ GF_SOURCES ]( ${s.map((x) => `vec2( ${f(x.x)}, ${f(x.z)} )`).join(', ')} );`,
    `const int GF_SRC_WAKES[ GF_SOURCES ] = int[ GF_SOURCES ]( ${s.map((x) => x.wakes).join(', ')} );`,
    `#define GF_DRESS_Y ${f(DRESS_READ_Y_M)}`,
    `const vec2 GF_DRESS_ORIGIN = vec2( ${f(DRESS_GRID.x0)}, ${f(DRESS_GRID.z0)} );`,
    `const vec2 GF_DRESS_SIZE = vec2( ${f(DRESS_GRID.w * DRESS_GRID.cell)}, ${f(DRESS_GRID.h * DRESS_GRID.cell)} );`,
  ].join('\n');
}

const VERTEX_DECL = 'uniform mat4 uGfToTown;\nvarying vec3 vGfTown;';
const VERTEX_BODY = `
	vec4 gfW = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
		gfW = instanceMatrix * gfW;
	#endif
	vGfTown = ( uGfToTown * ( modelMatrix * gfW ) ).xyz;`;

const FRAGMENT_DECL = 'uniform vec2 uGfWake[ GF_SOURCES ];\nuniform sampler2D uGfDress;\nuniform float uGfNight;\nvarying vec3 vGfTown;';
const FRAGMENT_SCENERY = `
	float gfScenery = 0.0;
	float gfAwake = 0.0;
	float gfRing = 0.0;
	vec3 gfP = vGfTown;
	if ( gfP.y < 0.21 && abs( gfP.x ) < 0.31 && abs( gfP.z ) < 0.16 ) {
		int gfGroups = 0;
		for ( int i = 0; i < GF_BOXES; i ++ ) {
			vec3 a = step( GF_BOX_MIN[ i ], gfP ) * step( gfP, GF_BOX_MAX[ i ] );
			if ( a.x * a.y * a.z > 0.0 ) gfGroups |= GF_BOX_GROUP[ i ];
		}
		if ( gfP.y > GF_DRESS_Y ) {
			vec2 gfUv = ( gfP.xz - GF_DRESS_ORIGIN ) / GF_DRESS_SIZE;
			if ( gfUv.x >= 0.0 && gfUv.x < 1.0 && gfUv.y >= 0.0 && gfUv.y < 1.0 ) { vec2 gfBits = texture2D( uGfDress, gfUv ).rg * 255.0 + 0.5; gfGroups |= int( gfBits.x ) | ( int( gfBits.y ) << 8 ); }
		}
		if ( gfGroups != 0 ) {
			gfScenery = 1.0;
			for ( int i = 0; i < GF_SOURCES; i ++ ) {
				if ( ( GF_SRC_WAKES[ i ] & gfGroups ) == 0 ) continue;
				float d = distance( gfP.xz, GF_SRC_POS[ i ] );
				float r = uGfWake[ i ].x;
				gfAwake = max( gfAwake, 1.0 - smoothstep( r - 0.008, r, d ) );
				gfRing += uGfWake[ i ].y * ( 1.0 - smoothstep( 0.0, 0.012, abs( d - r ) ) );
			}
		}
	}
	float gfFrozen = gfScenery * ( 1.0 - clamp( gfAwake, 0.0, 1.0 ) );
	totalEmissiveRadiance *= 1.0 - gfFrozen;
	totalEmissiveRadiance *= 1.0 + uGfNight * ${f(NIGHT_GLOW)} * gfScenery;`;
const FRAGMENT_GRADE = `
	if ( gfScenery > 0.0 ) {
		float gfLum = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
		vec3 gfCold = mix( vec3( gfLum ), outgoingLight, ${f(FROZEN_RESIDUAL)} ) * ${vec3(FROZEN_TINT)};
		outgoingLight = mix( outgoingLight, gfCold, gfFrozen );
		outgoingLight += vec3( 1.0, 0.78, 0.43 ) * ( gfRing * 0.32 );
	}`;

/**
 * Baked vertex ambient occlusion (COLOR_0, blender/scripts/lib/vertex_ao.py). three.js multiplies COLOR_0 into the base colour, which
 * darkens direct light and the metals' reflections too, and the baked values of the town and the tower are low (mean 0.14 to 0.45,
 * a tenth of the vertices exactly 0; the gears are 0.77): that alone made the whole scene read black. So the multiply is dropped and
 * the value is used as what it is, occlusion: a floor and a mix, on the indirect light (hemisphere light and environment) and, less,
 * on the direct light (the town has no real-time shadows, so the baked occlusion is its only contact shading).
 */
export const AO_INDIRECT_FLOOR = 0.4;
export const AO_DIRECT_FLOOR = 0.75;
const FRAGMENT_AO = `
	#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
		float gfOccl = vColor.r;
		float gfOcclIndirect = mix( ${f(AO_INDIRECT_FLOOR)}, 1.0, gfOccl );
		float gfOcclDirect = mix( ${f(AO_DIRECT_FLOOR)}, 1.0, gfOccl );
		reflectedLight.indirectDiffuse *= gfOcclIndirect;
		reflectedLight.indirectSpecular *= gfOcclIndirect;
		reflectedLight.directDiffuse *= gfOcclDirect;
		reflectedLight.directSpecular *= gfOcclDirect;
	#endif`;

function insert(src: string, anchor: string, text: string, before = false): string {
  if (!src.includes(anchor)) throw new Error(`wake shader: anchor "${anchor}" not found`);
  return src.replace(anchor, before ? `${text}\n${anchor}` : `${anchor}\n${text}`);
}

/** Replaces the chunk include `anchor` by `text` (an empty text drops the chunk). */
function swap(src: string, anchor: string, text: string): string {
  if (!src.includes(anchor)) throw new Error(`wake shader: anchor "${anchor}" not found`);
  return src.replace(anchor, text);
}

/** The patched sources of a MeshStandardMaterial or MeshPhysicalMaterial program. Throws when a chunk it hooks into is missing. */
export function patchWakeShader(vertex: string, fragment: string): { vertexShader: string; fragmentShader: string } {
  const defs = constants(SCENERY_BOXES, WAKE_SOURCES);
  let v = insert(vertex, '#include <common>', VERTEX_DECL);
  v = insert(v, '#include <project_vertex>', VERTEX_BODY);
  let fs = insert(fragment, '#include <common>', `${defs}\n${FRAGMENT_DECL}`);
  fs = swap(fs, '#include <color_fragment>', ''); // the vertex colour is occlusion, not paint (FRAGMENT_AO)
  fs = insert(fs, '#include <emissivemap_fragment>', FRAGMENT_SCENERY);
  fs = insert(fs, '#include <aomap_fragment>', FRAGMENT_AO);
  fs = insert(fs, '#include <opaque_fragment>', FRAGMENT_GRADE, true);
  return { vertexShader: v, fragmentShader: fs };
}

/** `customProgramCacheKey` of every patched material: a patched and a plain program never share a cache entry. */
export const WAKE_PROGRAM_KEY = 'gf-wake-3';

/** Patches one material in place. */
export function patchMaterial(material: Material, uniforms: WakeUniforms): void {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    try {
      const patched = patchWakeShader(shader.vertexShader, shader.fragmentShader);
      shader.vertexShader = patched.vertexShader;
      shader.fragmentShader = patched.fragmentShader;
      shader.uniforms.uGfToTown = uniforms.uGfToTown;
      shader.uniforms.uGfWake = uniforms.uGfWake;
      shader.uniforms.uGfDress = uniforms.uGfDress;
      shader.uniforms.uGfNight = uniforms.uGfNight;
    } catch (error) {
      console.error('[gearfolk] The wake shading could not be applied; the town stays unshaded.', error);
    }
  };
  material.customProgramCacheKey = () => WAKE_PROGRAM_KEY;
  material.needsUpdate = true;
}

/**
 * Patches every shared library material (both variants, with and without vertex colours). Call it once, after
 * `createMaterialRegistry` and before the first frame that draws the town. Returns the number of materials patched.
 */
export function installWakeShading(registry: MaterialRegistry, uniforms: WakeUniforms): number {
  let count = 0;
  for (const name of registry.names()) {
    for (const vertexColors of [false, true]) {
      patchMaterial(registry.get(name, vertexColors), uniforms);
      count++;
    }
  }
  return count;
}
