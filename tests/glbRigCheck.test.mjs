import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRiggedGlb, jointRole, parseGlb, REQUIRED_ROLES } from '../src/export/glbRigCheck.ts';

/** Build a small GLB in memory: one skinned triangle mesh plus a humanoid joint chain. */
function buildGlb({
  jointNames = MIXAMO,
  weights = [1, 0, 0, 0],
  height = 1.7,
  withSkin = true,
  withTexture = true,
  animSeconds = 0,
  ibmCount,
  weights1,
  badMesh = false,
} = {}) {
  const chunks = [];
  let byteLength = 0;
  const bufferViews = [];
  const accessors = [];
  const push = (typed, accessor) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length });
    chunks.push(padded);
    byteLength += padded.length;
    accessors.push({ bufferView: bufferViews.length - 1, ...accessor });
    return accessors.length - 1;
  };

  const positions = new Float32Array([0, 0, 0, 0.5, 0, 0, 0, height, 0]);
  const pos = push(positions, { componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0.5, height, 0] });
  const idx = push(new Uint16Array([0, 1, 2, 0]), { componentType: 5123, count: 3, type: 'SCALAR' });
  const attributes = { POSITION: pos };
  if (withSkin) {
    attributes.JOINTS_0 = push(new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]), { componentType: 5121, count: 3, type: 'VEC4' });
    attributes.WEIGHTS_0 = push(new Float32Array([...weights, ...weights, ...weights]), { componentType: 5126, count: 3, type: 'VEC4' });
    if (weights1) {
      attributes.JOINTS_1 = push(new Uint8Array(12), { componentType: 5121, count: 3, type: 'VEC4' });
      attributes.WEIGHTS_1 = push(new Float32Array([...weights1, ...weights1, ...weights1]), { componentType: 5126, count: 3, type: 'VEC4' });
    }
  }

  const nodes = [{ name: 'Body', mesh: 0, ...(withSkin ? { skin: 0 } : {}) }];
  const jointStart = nodes.length;
  jointNames.forEach((name, i) => nodes.push({ name, ...(i + 1 < jointNames.length ? { children: [jointStart + i + 1] } : {}) }));
  const joints = jointNames.map((_, i) => jointStart + i);

  const skins = [];
  if (withSkin) {
    const count = ibmCount ?? joints.length;
    const ibm = new Float32Array(count * 16);
    for (let i = 0; i < count; i++) ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
    skins.push({ joints, inverseBindMatrices: push(ibm, { componentType: 5126, count, type: 'MAT4' }) });
  }

  const animations = [];
  if (animSeconds > 0) {
    const input = push(new Float32Array([0, animSeconds]), { componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [animSeconds] });
    const output = push(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]), { componentType: 5126, count: 2, type: 'VEC4' });
    animations.push({ name: 'Walking', samplers: [{ input, output }], channels: [{ sampler: 0, target: { node: joints[0], path: 'rotation' } }] });
  }

  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, jointStart] }],
    nodes,
    meshes: [{ name: 'Body', primitives: badMesh ? 5 : [{ attributes, indices: idx, material: 0 }] }],
    materials: [withTexture ? { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } } : {}],
    ...(withTexture ? { textures: [{ source: 0 }], images: [{ uri: 'data:image/png;base64,' }] } : {}),
    ...(skins.length ? { skins } : {}),
    ...(animations.length ? { animations } : {}),
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPadded = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4).fill(0x20);
  jsonPadded.set(jsonBytes);
  const bin = new Uint8Array(byteLength);
  let o = 0;
  for (const c of chunks) { bin.set(c, o); o += c.length; }

  const total = 12 + 8 + jsonPadded.length + 8 + bin.length;
  const out = new ArrayBuffer(total);
  const view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonPadded.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, jsonPadded.length).set(jsonPadded);
  const binAt = 20 + jsonPadded.length;
  view.setUint32(binAt, bin.length, true);
  view.setUint32(binAt + 4, 0x004e4942, true);
  new Uint8Array(out, binAt + 8).set(bin);
  return out;
}

const MIXAMO = [
  'Hips', 'Spine', 'Spine1', 'Neck', 'Head',
  'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot',
].map((n) => `mixamorig:${n}`);

const byId = (report) => Object.fromEntries(report.items.map((i) => [i.id, i]));

test('a well-formed rigged character passes every check', () => {
  const report = checkRiggedGlb(buildGlb(), { expectHeightMeters: 1.7, maxTriangles: 380000 });
  assert.equal(report.ok, true, JSON.stringify(report.items, null, 1));
  assert.equal(report.stats.joints, MIXAMO.length);
  assert.equal(report.stats.triangles, 1);
  assert.equal(report.stats.heightMeters, 1.7);
  assert.equal(byId(report).animation.result, 'skip');
});

test('walk and run files must carry a clip that drives the skeleton', () => {
  assert.equal(byId(checkRiggedGlb(buildGlb(), { requireAnimation: true })).animation.result, 'fail');
  const report = checkRiggedGlb(buildGlb({ animSeconds: 1.2 }), { requireAnimation: true });
  assert.equal(report.ok, true);
  assert.deepEqual(report.stats.animations, [{ name: 'Walking', seconds: 1.2 }]);
});

test('reports each defect on its own line', () => {
  const noSkin = byId(checkRiggedGlb(buildGlb({ withSkin: false })));
  assert.equal(noSkin.skin.result, 'fail');
  assert.equal(noSkin.weights.result, 'skip');

  const badWeights = checkRiggedGlb(buildGlb({ weights: [0.5, 0.2, 0, 0] }));
  assert.equal(badWeights.ok, false);
  assert.match(byId(badWeights).weights.detail, /summing to 0\.700/);

  const drift = byId(checkRiggedGlb(buildGlb({ weights: [0.6, 0.389, 0, 0] }))).weights;
  assert.equal(drift.result, 'pass');
  assert.match(drift.detail, /3 drift by 1–10%/);

  assert.equal(byId(checkRiggedGlb(buildGlb({ ibmCount: 3 }))).bindMatrices.result, 'fail');
  assert.equal(byId(checkRiggedGlb(buildGlb({ withTexture: false }))).texture.result, 'fail');
  assert.equal(byId(checkRiggedGlb(buildGlb({ height: 1.2 }), { expectHeightMeters: 1.7 })).height.result, 'fail');
  assert.equal(byId(checkRiggedGlb(buildGlb(), { maxTriangles: 0.5 })).triangles.result, 'fail');

  const missing = byId(checkRiggedGlb(buildGlb({ jointNames: MIXAMO.filter((n) => !n.endsWith('LeftFoot')) })));
  assert.equal(missing.joints.result, 'fail');
  assert.match(missing.joints.detail, /foot\.L/);
  assert.match(byId(checkRiggedGlb(buildGlb({ jointNames: ['torso_joint_1', 'torso_joint_2'] }))).joints.detail, /No joint names match/);
});

test('rejects files that are not GLB 2.0', () => {
  const report = checkRiggedGlb(new TextEncoder().encode('not a glb file at all').buffer);
  assert.equal(report.ok, false);
  assert.equal(report.items[0].id, 'container');

  const truncated = buildGlb().slice(0, 200);
  assert.throws(() => parseGlb(truncated), /Header says/);
});

test('joint names map to humanoid roles across common rig conventions', () => {
  const cases = {
    'mixamorig:LeftForeArm': 'lowerArm.L',
    'mixamorig_RightUpLeg': 'upperLeg.R',
    LeftUpperArm: 'upperArm.L',
    RightLowerLeg: 'lowerLeg.R',
    upperarm_l: 'upperArm.L',
    calf_r: 'lowerLeg.R',
    pelvis: 'hips',
    spine_01: 'spine',
    'DEF-forearm.L': 'lowerArm.L',
    'DEF-thigh.R': 'upperLeg.R',
    Head: 'head',
    HeadTop_End: null,
    LeftShoulder: null,
    LeftHandIndex1: null,
  };
  for (const [name, role] of Object.entries(cases)) assert.equal(jointRole(name), role, name);
  assert.equal(REQUIRED_ROLES.length, 15);
});

test('counts up to eight influences and survives damaged indices', () => {
  const eight = byId(checkRiggedGlb(buildGlb({ weights: [0.4, 0.2, 0, 0], weights1: [0.3, 0.1, 0, 0] })));
  assert.equal(eight.weights.result, 'pass');
  const broken = checkRiggedGlb(buildGlb({ badMesh: true }));
  assert.equal(broken.ok, false);
  assert.match(broken.items[0].detail, /^Malformed glTF/);
});
