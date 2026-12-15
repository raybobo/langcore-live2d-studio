/**
 * Zero-dependency checks for a rigged binary glTF 2.0 (.glb) character.
 *
 * Works on any local GLB (Meshy, Blender, VRoid…): it never fetches anything.
 * Used by the 3D export panel and by tests/glbRigCheck.test.mjs.
 */

export type RigCheckId =
  | 'container'
  | 'skin'
  | 'joints'
  | 'bindMatrices'
  | 'weights'
  | 'triangles'
  | 'height'
  | 'animation'
  | 'texture';

export interface RigCheckItem {
  id: RigCheckId;
  /** `pass`, `fail`, or `skip` when the check does not apply. */
  result: 'pass' | 'fail' | 'skip';
  detail: string;
}

export interface RigCheckReport {
  ok: boolean;
  items: RigCheckItem[];
  stats: {
    joints: number;
    triangles: number;
    heightMeters: number | null;
    animations: { name: string; seconds: number }[];
  };
}

export interface RigCheckOptions {
  /** Expected character height. The bind-pose height must be within ±10%. */
  expectHeightMeters?: number;
  /** Require at least one animation clip that drives the skeleton (walk/run files). */
  requireAnimation?: boolean;
  /** Fail when the mesh has more triangles than this (Meshy rigging accepts 380,000). */
  maxTriangles?: number;
}

/** Humanoid joint roles every biped rig must have. */
export const REQUIRED_ROLES = [
  'hips', 'spine', 'head',
  'upperArm.L', 'lowerArm.L', 'hand.L', 'upperArm.R', 'lowerArm.R', 'hand.R',
  'upperLeg.L', 'lowerLeg.L', 'foot.L', 'upperLeg.R', 'lowerLeg.R', 'foot.R',
] as const;

const WEIGHT_WARN = 0.01;
const WEIGHT_FAIL = 0.1;
const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

type Json = any;

export function parseGlb(buffer: ArrayBuffer): { json: Json; bin: DataView | null } {
  if (buffer.byteLength < 20) throw new Error('File is too small to be a GLB.');
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error('Not a GLB file (missing "glTF" magic).');
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`GLB version ${version}; only glTF 2.0 is supported.`);
  const length = view.getUint32(8, true);
  if (length !== buffer.byteLength) throw new Error(`Header says ${length} bytes but the file has ${buffer.byteLength}.`);

  let offset = 12;
  let json: Json = null;
  let bin: DataView | null = null;
  while (offset + 8 <= length) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + chunkLength > length) throw new Error('A chunk runs past the end of the file.');
    if (chunkType === CHUNK_JSON && json === null) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, chunkLength)));
    } else if (chunkType === CHUNK_BIN && bin === null) {
      bin = new DataView(buffer, start, chunkLength);
    }
    offset = start + chunkLength;
  }
  if (json === null) throw new Error('The GLB has no JSON chunk.');
  return { json, bin };
}

/* ---------- Accessor reading ---------- */

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(json: Json, bin: DataView | null, index: number): number[][] | null {
  const acc = json.accessors?.[index];
  if (!acc || acc.bufferView === undefined || acc.sparse || !bin) return null;
  const bv = json.bufferViews?.[acc.bufferView];
  if (!bv || (bv.buffer ?? 0) !== 0) return null;
  const n = COMPONENTS[acc.type];
  const size = acc.componentType === 5126 || acc.componentType === 5125 ? 4
    : acc.componentType === 5123 || acc.componentType === 5122 ? 2
    : acc.componentType === 5121 || acc.componentType === 5120 ? 1 : 0;
  if (!n || !size) return null;
  const stride = bv.byteStride || n * size;
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  if (base + stride * (acc.count - 1) + n * size > bin.byteLength) return null;
  const norm = acc.normalized === true;
  const out: number[][] = new Array(acc.count);
  for (let i = 0; i < acc.count; i++) {
    const row = new Array(n);
    for (let c = 0; c < n; c++) {
      const at = base + i * stride + c * size;
      let v: number;
      switch (acc.componentType) {
        case 5126: v = bin.getFloat32(at, true); break;
        case 5125: v = bin.getUint32(at, true); break;
        case 5123: v = bin.getUint16(at, true); if (norm) v /= 65535; break;
        case 5122: v = bin.getInt16(at, true); if (norm) v = Math.max(v / 32767, -1); break;
        case 5121: v = bin.getUint8(at); if (norm) v /= 255; break;
        default: v = bin.getInt8(at); if (norm) v = Math.max(v / 127, -1); break;
      }
      row[c] = v;
    }
    out[i] = row;
  }
  return out;
}

function concatRows(a: number[][] | null, b: number[][] | null | undefined): number[][] | null {
  if (!a || b === undefined) return a;
  if (!b || b.length !== a.length) return null;
  return a.map((row, i) => [...row, ...b[i]]);
}

/* ---------- Transforms (column-major 4×4, as in glTF) ---------- */

type Mat4 = number[];
const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = s;
    }
  }
  return out;
}

function localMatrix(node: Json): Mat4 {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function worldMatrices(json: Json): Mat4[] {
  const nodes: Json[] = json.nodes ?? [];
  const parent = new Array<number>(nodes.length).fill(-1);
  nodes.forEach((node, i) => (node.children ?? []).forEach((c: number) => { parent[c] = i; }));
  const cache = new Array<Mat4 | undefined>(nodes.length);
  const world = (i: number, depth = 0): Mat4 => {
    const hit = cache[i];
    if (hit) return hit;
    const local = localMatrix(nodes[i]);
    const m = parent[i] >= 0 && depth < 256 ? multiply(world(parent[i], depth + 1), local) : local;
    cache[i] = m;
    return m;
  };
  return nodes.map((_, i) => world(i));
}

function transformY(m: Mat4, p: number[]): number {
  return m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
}

/* ---------- Joint roles ---------- */

const ROLE_BY_BASE: Record<string, string> = {
  hips: 'hips', pelvis: 'hips',
  head: 'head',
  arm: 'upperArm', upperarm: 'upperArm',
  forearm: 'lowerArm', lowerarm: 'lowerArm',
  hand: 'hand',
  upleg: 'upperLeg', upperleg: 'upperLeg', thigh: 'upperLeg',
  leg: 'lowerLeg', lowerleg: 'lowerLeg', calf: 'lowerLeg', shin: 'lowerLeg', knee: 'lowerLeg',
  foot: 'foot',
};

/**
 * Map a joint name to a humanoid role, covering Mixamo (`mixamorig:LeftForeArm`),
 * Unity (`LeftLowerArm`), UE5 (`lowerarm_l`) and Blender (`DEF-forearm.L`) styles.
 */
export function jointRole(name: string): string | null {
  let n = name.toLowerCase()
    .replace(/^.*[:|]/, '')
    .replace(/^(mixamorig\d*_?|def[-_]|bip\d*\s*|cc_base_)/, '')
    .replace(/[\s-]+/g, '_');
  let side = '';
  const prefix = /^(left|right)_?/.exec(n);
  const suffix = /[._](l|r|left|right)$/.exec(n);
  if (prefix) {
    side = prefix[1][0];
    n = n.slice(prefix[0].length);
  } else if (suffix) {
    side = suffix[1][0];
    n = n.slice(0, suffix.index);
  }
  const base = n.replace(/[._]/g, '');
  if (/^spine\d*$/.test(base)) return side ? null : 'spine';
  const role = ROLE_BY_BASE[base];
  if (!role) return null;
  const sided = role !== 'hips' && role !== 'head';
  if (sided !== Boolean(side)) return null;
  return sided ? `${role}.${side.toUpperCase()}` : role;
}

/* ---------- The report ---------- */

export function checkRiggedGlb(buffer: ArrayBuffer, options: RigCheckOptions = {}): RigCheckReport {
  try {
    return runChecks(buffer, options);
  } catch (err) {
    // Out-of-range indices and similar damage inside an otherwise valid container.
    return {
      ok: false,
      items: [{ id: 'container', result: 'fail', detail: `Malformed glTF: ${err instanceof Error ? err.message : String(err)}` }],
      stats: { joints: 0, triangles: 0, heightMeters: null, animations: [] },
    };
  }
}

function runChecks(buffer: ArrayBuffer, options: RigCheckOptions): RigCheckReport {
  const items: RigCheckItem[] = [];
  const stats: RigCheckReport['stats'] = { joints: 0, triangles: 0, heightMeters: null, animations: [] };
  const add = (id: RigCheckId, result: RigCheckItem['result'], detail: string) => items.push({ id, result, detail });

  let json: Json;
  let bin: DataView | null;
  try {
    ({ json, bin } = parseGlb(buffer));
    add('container', 'pass', `glTF 2.0 binary, ${buffer.byteLength} bytes`);
  } catch (err) {
    add('container', 'fail', err instanceof Error ? err.message : String(err));
    return { ok: false, items, stats };
  }

  const compressed = (json.extensionsRequired ?? []).filter((e: string) =>
    e === 'KHR_draco_mesh_compression' || e === 'EXT_meshopt_compression');
  const nodes: Json[] = json.nodes ?? [];
  const skins: Json[] = json.skins ?? [];
  const world = worldMatrices(json);

  // Skin and joints.
  const skin = skins[0];
  const jointIdx: number[] = skin?.joints ?? [];
  stats.joints = jointIdx.length;
  if (!skin || jointIdx.length === 0) {
    add('skin', 'fail', 'No skin: the file has no skeleton bound to the mesh.');
  } else {
    const skinnedNodes = nodes.filter((n) => n.skin !== undefined && n.mesh !== undefined).length;
    add('skin', skinnedNodes > 0 ? 'pass' : 'fail',
      `${skins.length} skin(s), ${jointIdx.length} joints, ${skinnedNodes} skinned mesh node(s)`);
  }

  const roles = new Set(jointIdx.map((i) => jointRole(nodes[i]?.name ?? '')).filter(Boolean));
  const missing = REQUIRED_ROLES.filter((r) => !roles.has(r));
  if (!skin) add('joints', 'skip', 'No skin.');
  else if (missing.length === 0) add('joints', 'pass', `All ${REQUIRED_ROLES.length} humanoid roles found`);
  else if (missing.length === REQUIRED_ROLES.length) add('joints', 'fail', 'No joint names match a humanoid convention (Mixamo, Unity, UE5, Rigify).');
  else add('joints', 'fail', `Missing humanoid roles: ${missing.join(', ')}`);

  // Inverse bind matrices.
  let ibm: number[][] | null = null;
  if (!skin) add('bindMatrices', 'skip', 'No skin.');
  else if (skin.inverseBindMatrices === undefined) add('bindMatrices', 'pass', 'Not given; identity by the glTF spec');
  else {
    const acc = json.accessors?.[skin.inverseBindMatrices];
    ibm = readAccessor(json, bin, skin.inverseBindMatrices);
    if (acc?.count === jointIdx.length && acc?.type === 'MAT4') add('bindMatrices', 'pass', `${acc.count} MAT4, one per joint`);
    else add('bindMatrices', 'fail', `${acc?.count ?? 0} ${acc?.type ?? '?'} for ${jointIdx.length} joints`);
  }

  // Weights, triangles and bind-pose height.
  let weightProblem = '';
  let weightedVerts = 0;
  let roundedVerts = 0;
  let heightUnreliable = false;
  let minY = Infinity;
  let maxY = -Infinity;
  nodes.forEach((node, nodeIndex) => {
    const mesh = node.mesh !== undefined ? json.meshes?.[node.mesh] : null;
    if (!mesh) return;
    const nodeSkin = node.skin !== undefined ? skins[node.skin] : null;
    let bindToWorld = world[nodeIndex];
    if (nodeSkin) {
      // At bind pose every joint satisfies world(j) * IBM(j) = the same bind-to-world matrix.
      const j0 = nodeSkin.joints?.[0];
      const hasIbm = nodeSkin.inverseBindMatrices !== undefined;
      const ibm0 = !hasIbm ? IDENTITY
        : nodeSkin === skin ? ibm?.[0] : readAccessor(json, bin, nodeSkin.inverseBindMatrices)?.[0];
      if (!ibm0 || j0 === undefined || !world[j0]) heightUnreliable = true;
      else bindToWorld = multiply(world[j0], ibm0);
    }
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4;
      const posAcc = json.accessors?.[prim.attributes?.POSITION];
      const vertexCount = posAcc?.count ?? 0;
      const indexCount = prim.indices !== undefined ? json.accessors?.[prim.indices]?.count ?? 0 : vertexCount;
      if (mode === 4) stats.triangles += Math.floor(indexCount / 3);
      else if (mode === 5 || mode === 6) stats.triangles += Math.max(indexCount - 2, 0);

      if (Array.isArray(posAcc?.min) && Array.isArray(posAcc?.max)) {
        for (const x of [posAcc.min[0], posAcc.max[0]]) {
          for (const y of [posAcc.min[1], posAcc.max[1]]) {
            for (const z of [posAcc.min[2], posAcc.max[2]]) {
              const wy = transformY(bindToWorld, [x, y, z]);
              minY = Math.min(minY, wy);
              maxY = Math.max(maxY, wy);
            }
          }
        }
      }

      if (!nodeSkin || weightProblem) continue;
      const jIndex = prim.attributes?.JOINTS_0;
      const wIndex = prim.attributes?.WEIGHTS_0;
      if (jIndex === undefined || wIndex === undefined) {
        weightProblem = `Mesh "${mesh.name ?? node.mesh}" has no JOINTS_0/WEIGHTS_0.`;
        continue;
      }
      if (compressed.length) continue;
      // Up to 8 influences: JOINTS_1/WEIGHTS_1 extend each vertex's set.
      const extra = prim.attributes?.JOINTS_1 !== undefined && prim.attributes?.WEIGHTS_1 !== undefined;
      const joints = concatRows(readAccessor(json, bin, jIndex), extra ? readAccessor(json, bin, prim.attributes.JOINTS_1) : undefined);
      const weights = concatRows(readAccessor(json, bin, wIndex), extra ? readAccessor(json, bin, prim.attributes.WEIGHTS_1) : undefined);
      if (!joints || !weights || joints.length !== weights.length) {
        weightProblem = `Could not read JOINTS_0/WEIGHTS_0 of mesh "${mesh.name ?? node.mesh}".`;
        continue;
      }
      const jointCount = nodeSkin.joints?.length ?? 0;
      for (let v = 0; v < weights.length; v++) {
        const sum = weights[v].reduce((a, b) => a + b, 0);
        // Engines renormalize small rounding drift; a vertex far from 1 deforms visibly.
        if (Math.abs(sum - 1) > WEIGHT_FAIL) {
          weightProblem = `Vertex ${v} of "${mesh.name ?? node.mesh}" has weights summing to ${sum.toFixed(3)}.`;
          break;
        }
        if (Math.abs(sum - 1) > WEIGHT_WARN) roundedVerts++;
        if (joints[v].some((j, k) => weights[v][k] > 0 && j >= jointCount)) {
          weightProblem = `Vertex ${v} of "${mesh.name ?? node.mesh}" uses a joint index outside the skin.`;
          break;
        }
      }
      weightedVerts += weights.length;
    }
  });

  if (!skin) add('weights', 'skip', 'No skin.');
  else if (weightProblem) add('weights', 'fail', weightProblem);
  else if (compressed.length) add('weights', 'skip', `Compressed geometry (${compressed.join(', ')}); weights not read.`);
  else {
    const drift = roundedVerts ? `; ${roundedVerts} drift by 1–10% (engines renormalize)` : '';
    add('weights', 'pass', `${weightedVerts} vertices inside the skin, weights sum to 1 ± 10%${drift}`);
  }

  const maxTriangles = options.maxTriangles;
  if (maxTriangles && stats.triangles > maxTriangles) {
    add('triangles', 'fail', `${stats.triangles} triangles; the limit is ${maxTriangles}`);
  } else {
    add('triangles', 'pass', `${stats.triangles} triangles`);
  }

  if (Number.isFinite(minY) && Number.isFinite(maxY)) stats.heightMeters = Math.round((maxY - minY) * 1000) / 1000;
  const expected = options.expectHeightMeters;
  if (heightUnreliable) {
    stats.heightMeters = null;
    add('height', 'skip', 'Could not read the bind pose; height not measured.');
  } else if (stats.heightMeters === null) add('height', 'skip', 'POSITION has no min/max.');
  else if (!expected) add('height', 'pass', `Bind-pose height ${stats.heightMeters} m`);
  else if (Math.abs(stats.heightMeters - expected) <= expected * 0.1) {
    add('height', 'pass', `Bind-pose height ${stats.heightMeters} m (expected ${expected} m ± 10%)`);
  } else {
    add('height', 'fail', `Bind-pose height ${stats.heightMeters} m; expected ${expected} m ± 10%`);
  }

  // Animations.
  const jointSet = new Set(jointIdx);
  for (const anim of json.animations ?? []) {
    let seconds = 0;
    for (const sampler of anim.samplers ?? []) {
      const max = json.accessors?.[sampler.input]?.max?.[0];
      if (typeof max === 'number') seconds = Math.max(seconds, max);
    }
    const drivesSkeleton = (anim.channels ?? []).some((c: Json) => jointSet.has(c.target?.node));
    if (drivesSkeleton) stats.animations.push({ name: anim.name ?? '', seconds: Math.round(seconds * 1000) / 1000 });
  }
  const clips = stats.animations.filter((a) => a.seconds > 0);
  if (clips.length) {
    add('animation', 'pass', clips.map((a) => `"${a.name}" ${a.seconds}s`).join(', '));
  } else if (options.requireAnimation) {
    add('animation', 'fail', 'No animation clip drives the skeleton.');
  } else {
    add('animation', 'skip', 'No clips (expected for the rigged mesh; walk/run come as separate files).');
  }

  const textured = (json.materials ?? []).some((m: Json) =>
    m.pbrMetallicRoughness?.baseColorTexture?.index !== undefined && json.textures?.[m.pbrMetallicRoughness.baseColorTexture.index]);
  add('texture', textured ? 'pass' : 'fail', textured ? 'Base color texture present' : 'No material with a base color texture');

  return { ok: items.every((i) => i.result !== 'fail'), items, stats };
}
