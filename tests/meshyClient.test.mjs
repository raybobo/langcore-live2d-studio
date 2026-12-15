import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImageTo3dBody, buildRigBody, bytesToDataUri, checkImageFile, createMeshyClient, loadMeshyKey,
  loadStoredTasks, MESHY_KEY_STORAGE_KEY, MESHY_TASKS_STORAGE_KEY, MeshyApiError, saveMeshyKey,
  saveStoredTasks, upsertStoredTask, waitForTask,
} from '../src/export/meshyClient.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** A fake fetch that answers from a queue and records every request. */
function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected request ${init.method} ${url}`);
    const { status = 200, body = {}, headers = {} } = next;
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
  };
  fn.calls = calls;
  return fn;
}

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

test('sends the picked image once, as a data URI, only to api.meshy.ai v2', async () => {
  const fetch = fakeFetch([{ status: 202, body: { id: 'mesh-1', status: 'PENDING' } }]);
  const client = createMeshyClient({ apiKey: ' msy_test ', fetch });
  const task = await client.createImageTo3d(PNG, { aPose: true });
  assert.equal(task.id, 'mesh-1');
  assert.equal(fetch.calls.length, 1);
  const [call] = fetch.calls;
  assert.equal(call.url, 'https://api.meshy.ai/openapi/v2/image-to-3d');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers.Authorization, 'Bearer msy_test');
  assert.deepEqual(call.body, {
    image_url: PNG,
    ai_model: 'latest',
    should_texture: true,
    texture_model: 'meshy-7',
    should_remesh: true,
    topology: 'triangle',
    target_polycount: 30000,
    target_formats: ['glb'],
    pose_mode: 'a-pose',
  });
  assert.equal('pose_mode' in buildImageTo3dBody(PNG, { aPose: false }), false);
  assert.throws(() => buildImageTo3dBody('https://example.com/a.png', { aPose: false }), /data URI/);
});

test('rigging sends no image, only the finished mesh task id', async () => {
  const fetch = fakeFetch([{ status: 202, body: { id: 'rig-1', status: 'PENDING' } }]);
  const client = createMeshyClient({ apiKey: 'k', fetch });
  await client.createRig('mesh-1', { heightMeters: 1.6, skeleton: 'unity_humanoid' });
  assert.equal(fetch.calls[0].url, 'https://api.meshy.ai/openapi/v2/rigging');
  assert.deepEqual(fetch.calls[0].body, {
    input_task_id: 'mesh-1', animation_type: 'biped', skeleton_template: 'unity_humanoid', height_meters: 1.6,
  });
  assert.equal('height_meters' in buildRigBody('m', { heightMeters: 0, skeleton: 'mixamo' }), false);
  assert.throws(() => buildRigBody('m', { heightMeters: 1.7, skeleton: 'daz_genesis9' }), /Unsupported/);
  assert.throws(() => buildRigBody('m', { heightMeters: -1, skeleton: 'mixamo' }), /between/);
});

test('cancel maps to Meshy delete semantics: refund while pending, 409 while running', async () => {
  const fetch = fakeFetch([
    { status: 200, body: {} },
    { status: 409, body: { message: 'Task is in progress' } },
    { status: 404, body: { message: 'Not found' } },
  ]);
  const client = createMeshyClient({ apiKey: 'k', fetch });
  assert.equal(await client.deleteTask('a'), 'deleted');
  assert.equal(await client.deleteTask('b'), 'still-running');
  assert.equal(await client.deleteTask('c'), 'gone');
  assert.deepEqual(fetch.calls.map((c) => `${c.method} ${c.url}`), [
    'DELETE https://api.meshy.ai/openapi/v2/tasks/a',
    'DELETE https://api.meshy.ai/openapi/v2/tasks/b',
    'DELETE https://api.meshy.ai/openapi/v2/tasks/c',
  ]);
});

test('API errors carry a stable code and are never retried', async () => {
  const fetch = fakeFetch([
    { status: 401, body: { message: 'Invalid API key' } },
    { status: 402, body: { message: 'Insufficient credits' } },
    { status: 429, body: { message: 'NoMorePendingTasks: limit reached' } },
  ]);
  const client = createMeshyClient({ apiKey: 'k', fetch });
  for (const code of ['unauthorized', 'insufficient_credits', 'no_more_pending_tasks']) {
    await assert.rejects(client.createImageTo3d(PNG, { aPose: false }), (err) => err instanceof MeshyApiError && err.code === code);
  }
  assert.equal(fetch.calls.length, 3);
  assert.throws(() => createMeshyClient({ apiKey: '  ', fetch }), /Missing/);
});

test('waitForTask polls at Retry-After until a final status and reports progress', async () => {
  const fetch = fakeFetch([
    { body: { id: 't', status: 'PENDING', progress: 0, created_at: 0 }, headers: { 'Retry-After': '2' } },
    { body: { id: 't', status: 'IN_PROGRESS', progress: 40, created_at: 0 } },
    { body: { id: 't', status: 'SUCCEEDED', progress: 100, created_at: 0, consumed_credits: 30 } },
  ]);
  const client = createMeshyClient({ apiKey: 'k', fetch });
  const sleeps = [];
  const seen = [];
  const task = await waitForTask(client, 't', {
    sleep: async (ms) => { sleeps.push(ms); },
    onUpdate: (t) => seen.push(t.progress),
    now: () => 1000,
  });
  assert.equal(task.status, 'SUCCEEDED');
  assert.deepEqual(seen, [0, 40, 100]);
  assert.deepEqual(sleeps, [2000, 5000]);
  assert.equal(fetch.calls.every((c) => c.method === 'GET' && c.url === 'https://api.meshy.ai/openapi/v2/tasks/t'), true);
});

test('waitForTask stops polling when aborted and gives up after 60 minutes', async () => {
  const controller = new AbortController();
  const client = createMeshyClient({
    apiKey: 'k',
    fetch: fakeFetch([{ body: { id: 't', status: 'IN_PROGRESS', created_at: Date.now() } }]),
  });
  const pending = waitForTask(client, 't', { signal: controller.signal });
  setTimeout(() => controller.abort(new Error('stopped')), 10);
  await assert.rejects(pending, /stopped/);

  const slow = createMeshyClient({ apiKey: 'k', fetch: fakeFetch([{ body: { id: 't', status: 'IN_PROGRESS', created_at: 0 } }]) });
  await assert.rejects(waitForTask(slow, 't', { now: () => 61 * 60 * 1000, sleep: async () => {} }), /60 minutes/);
});

test('only PNG, JPEG and WebP up to 20 MB are accepted, and the bytes are encoded unchanged', () => {
  assert.equal(checkImageFile({ type: 'image/png', size: 1024 }), null);
  assert.equal(checkImageFile({ type: 'image/gif', size: 1024 }), 'type');
  assert.equal(checkImageFile({ type: 'image/webp', size: 20 * 1024 * 1024 + 1 }), 'size');
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
  assert.equal(bytesToDataUri(bytes, 'image/png'), 'data:image/png;base64,iVBORw==');
});

test('the key stays in session storage unless the user asks to remember it', () => {
  const session = new MemoryStorage();
  const local = new MemoryStorage();
  saveMeshyKey(session, local, ' msy_a ', false);
  assert.equal(session.getItem(MESHY_KEY_STORAGE_KEY), 'msy_a');
  assert.equal(local.getItem(MESHY_KEY_STORAGE_KEY), null);
  assert.deepEqual(loadMeshyKey(session, local), { key: 'msy_a', remembered: false });

  saveMeshyKey(session, local, 'msy_b', true);
  assert.equal(session.getItem(MESHY_KEY_STORAGE_KEY), null);
  assert.deepEqual(loadMeshyKey(session, local), { key: 'msy_b', remembered: true });

  saveMeshyKey(session, local, '', true);
  assert.deepEqual(loadMeshyKey(session, local), { key: '', remembered: false });
});

test('open task ids persist so the user can delete them later; expired ones drop out', () => {
  const local = new MemoryStorage();
  let tasks = upsertStoredTask([], { id: 'a', kind: 'image-to-3d', createdAt: 1, expiresAt: 5000 });
  tasks = upsertStoredTask(tasks, { id: 'b', kind: 'rig', createdAt: 2, expiresAt: null });
  tasks = upsertStoredTask(tasks, { id: 'a', kind: 'image-to-3d', createdAt: 1, expiresAt: 9000 });
  saveStoredTasks(local, tasks);
  assert.deepEqual(loadStoredTasks(local, 1000).map((t) => t.id), ['b', 'a']);
  assert.deepEqual(loadStoredTasks(local, 10000).map((t) => t.id), ['b']);
  local.setItem(MESHY_TASKS_STORAGE_KEY, '{oops');
  assert.deepEqual(loadStoredTasks(local), []);
});

test('create calls accept both the v2 task body and a bare { result: id }', async () => {
  const fetch = fakeFetch([
    { status: 200, body: { result: 'legacy-id' } },
    { status: 200, body: { message: 'ok' } },
  ]);
  const client = createMeshyClient({ apiKey: 'k', fetch });
  assert.deepEqual(await client.createRig('mesh-1', { heightMeters: 0, skeleton: 'mixamo' }), { id: 'legacy-id', status: 'PENDING' });
  await assert.rejects(client.createImageTo3d(PNG, { aPose: false }), /task id/);
});

test('a cancelled-while-running mark survives later progress updates', () => {
  let tasks = upsertStoredTask([], { id: 'a', kind: 'rig', createdAt: 1, expiresAt: null, discard: true });
  tasks = upsertStoredTask(tasks, { id: 'a', kind: 'rig', createdAt: 1, expiresAt: 9000 });
  assert.deepEqual(tasks, [{ id: 'a', kind: 'rig', createdAt: 1, expiresAt: 9000, discard: true }]);
});
