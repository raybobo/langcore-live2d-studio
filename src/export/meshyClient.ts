/**
 * Minimal Meshy API v2 client for the optional 3D export panel.
 *
 * Bring-your-own-key: the key and the one image the user picks go only to
 * `api.meshy.ai`. Nothing here runs unless the user opens the panel and confirms.
 * Plain `fetch`, no SDK. `fetch`, `sleep` and storage are injectable for tests.
 */

export const MESHY_API_BASE = 'https://api.meshy.ai';
export const MESHY_KEYS_URL = 'https://www.meshy.ai/developers/keys';
export const MESHY_PRICING_URL = 'https://docs.meshy.ai/en/api/pricing';
export const MESHY_RETENTION_URL = 'https://docs.meshy.ai/en/api/asset-retention';

/** Published credit prices for the exact requests this client sends (meshy-7.5 geometry, meshy-7 2K texture). */
export const MESHY_CREDITS = { imageTo3d: 30, rig: 5 } as const;
/** Days Meshy keeps API results (14 on a Studio team; unlimited on Enterprise). */
export const MESHY_RETENTION_DAYS = 3;

export const MESHY_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MESHY_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** Meshy rigging refuses meshes above this many triangles. */
export const MESHY_RIG_MAX_TRIANGLES = 380_000;
/** Give up polling a task this long after it was created. */
export const MESHY_TASK_TIMEOUT_MS = 60 * 60 * 1000;
const DEFAULT_POLL_MS = 5000;

export const MESHY_SKELETONS = ['mixamo', 'unity_humanoid', 'ue5_mannequin', 'blender_rigify_basic_human'] as const;
export type MeshySkeleton = (typeof MESHY_SKELETONS)[number];

export type MeshyTaskStatus = 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'CANCELED';
export type MeshyTaskKind = 'image-to-3d' | 'rig';

export interface MeshyTaskOutput {
  model_urls?: Partial<Record<'glb' | 'fbx' | 'obj' | 'usdz', string | null>>;
  thumbnail_url?: string | null;
  face_count?: number | null;
  rigged_character_glb_url?: string | null;
  rigged_character_fbx_url?: string | null;
  basic_animations?: Partial<Record<
    'walking_glb_url' | 'walking_fbx_url' | 'running_glb_url' | 'running_fbx_url',
    string | null
  >> | null;
}

export interface MeshyTask {
  id: string;
  type?: string;
  status: MeshyTaskStatus;
  progress?: number;
  created_at?: number;
  finished_at?: number;
  expires_at?: number | null;
  consumed_credits?: number;
  task_error?: { message?: string } | null;
  output?: MeshyTaskOutput | null;
}

export interface MeshyBalance {
  balance: number;
}

export const FINAL_STATUSES: ReadonlySet<MeshyTaskStatus> = new Set(['SUCCEEDED', 'FAILED', 'CANCELED']);

export class MeshyApiError extends Error {
  readonly status: number;
  /** `no_more_pending_tasks`, `unauthorized`, `insufficient_credits`, or `http_<status>`. */
  readonly code: string;
  constructor(status: number, message: string) {
    super(message || `HTTP ${status}`);
    this.name = 'MeshyApiError';
    this.status = status;
    this.code = status === 401 ? 'unauthorized'
      : status === 402 ? 'insufficient_credits'
      : status === 429 && /NoMorePendingTasks/i.test(message) ? 'no_more_pending_tasks'
      : `http_${status}`;
  }
}

export interface ImageTo3dOptions {
  /** Ask Meshy for an A-pose. Rigging works better on A-posed characters. */
  aPose: boolean;
}

/** The exact JSON body sent to `POST /openapi/v2/image-to-3d`. */
export function buildImageTo3dBody(imageDataUri: string, { aPose }: ImageTo3dOptions) {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(imageDataUri)) {
    throw new Error('Expected a PNG, JPEG or WebP data URI.');
  }
  return {
    image_url: imageDataUri,
    ai_model: 'latest',
    should_texture: true,
    texture_model: 'meshy-7',
    // A game-ready triangle budget that stays far below the 380k rigging limit.
    should_remesh: true,
    topology: 'triangle',
    target_polycount: 30000,
    target_formats: ['glb'],
    ...(aPose ? { pose_mode: 'a-pose' } : {}),
  };
}

export interface RigOptions {
  /** Character height in meters. 0 keeps the generated size. */
  heightMeters: number;
  skeleton: MeshySkeleton;
}

/** The exact JSON body sent to `POST /openapi/v2/rigging`. No image: it refers to the finished mesh task. */
export function buildRigBody(inputTaskId: string, { heightMeters, skeleton }: RigOptions) {
  if (!inputTaskId) throw new Error('Missing input task id.');
  if (!MESHY_SKELETONS.includes(skeleton)) throw new Error(`Unsupported skeleton: ${skeleton}`);
  if (!Number.isFinite(heightMeters) || heightMeters < 0 || heightMeters > 10) {
    throw new Error('Height must be between 0 and 10 meters.');
  }
  return {
    input_task_id: inputTaskId,
    animation_type: 'biped',
    skeleton_template: skeleton,
    ...(heightMeters > 0 ? { height_meters: heightMeters } : {}),
  };
}

export type DeleteResult = 'deleted' | 'still-running' | 'gone';

export interface MeshyClientOptions {
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
}

interface Response_<T> {
  data: T;
  retryAfterMs: number | null;
}

export function createMeshyClient({ apiKey, fetch: fetchImpl, baseUrl = MESHY_API_BASE }: MeshyClientOptions) {
  const key = apiKey.trim();
  if (!key) throw new Error('Missing Meshy API key.');
  const doFetch = fetchImpl ?? globalThis.fetch.bind(globalThis);

  async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response_<T>> {
    const res = await doFetch(`${baseUrl}${path}`, {
      method,
      signal,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = null; }
    }
    if (!res.ok) {
      const message = data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
        ? data.message
        : text.slice(0, 200);
      throw new MeshyApiError(res.status, message);
    }
    const retryAfter = Number(res.headers.get('Retry-After'));
    return { data: data as T, retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null };
  }

  /** v2 create calls return the task (202); older contracts return `{ result: id }`. Accept both. */
  async function created(path: string, body: unknown): Promise<MeshyTask> {
    const { data } = await request<MeshyTask & { result?: string }>('POST', path, body);
    if (data && typeof data.id === 'string') return data;
    if (data && typeof data.result === 'string') return { id: data.result, status: 'PENDING' };
    throw new Error('Meshy did not return a task id.');
  }

  return {
    async balance(signal?: AbortSignal): Promise<MeshyBalance> {
      return (await request<MeshyBalance>('GET', '/openapi/v2/balance', undefined, signal)).data;
    },
    createImageTo3d(imageDataUri: string, options: ImageTo3dOptions): Promise<MeshyTask> {
      return created('/openapi/v2/image-to-3d', buildImageTo3dBody(imageDataUri, options));
    },
    createRig(inputTaskId: string, options: RigOptions): Promise<MeshyTask> {
      return created('/openapi/v2/rigging', buildRigBody(inputTaskId, options));
    },
    getTask(id: string, signal?: AbortSignal): Promise<Response_<MeshyTask>> {
      return request<MeshyTask>('GET', `/openapi/v2/tasks/${encodeURIComponent(id)}`, undefined, signal);
    },
    /**
     * Meshy cannot stop a running task. PENDING: deleted and refunded.
     * IN_PROGRESS: 409, the task keeps running and is charged. Finished: deleted, not refunded.
     */
    async deleteTask(id: string): Promise<DeleteResult> {
      try {
        await request('DELETE', `/openapi/v2/tasks/${encodeURIComponent(id)}`);
        return 'deleted';
      } catch (err) {
        if (err instanceof MeshyApiError && err.status === 409) return 'still-running';
        if (err instanceof MeshyApiError && err.status === 404) return 'gone';
        throw err;
      }
    },
  };
}

export type MeshyClient = ReturnType<typeof createMeshyClient>;

export interface WaitOptions {
  signal?: AbortSignal;
  onUpdate?: (task: MeshyTask) => void;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

/**
 * Poll `GET /openapi/v2/tasks/{id}` until the task is final. Waits `Retry-After`
 * (or 5 s) between polls. Polling, not SSE: `EventSource` cannot send the auth header.
 * Aborting stops polling only. It does not stop the task on Meshy's side.
 */
export async function waitForTask(client: MeshyClient, id: string, options: WaitOptions = {}): Promise<MeshyTask> {
  const { signal, onUpdate, sleep = abortableSleep, now = Date.now } = options;
  const started = now();
  for (;;) {
    const { data: task, retryAfterMs } = await client.getTask(id, signal);
    onUpdate?.(task);
    if (FINAL_STATUSES.has(task.status)) return task;
    if (now() - (task.created_at ?? started) > MESHY_TASK_TIMEOUT_MS) {
      throw new Error('Meshy did not finish this task within 60 minutes.');
    }
    await sleep(retryAfterMs ?? DEFAULT_POLL_MS, signal);
  }
}

/** Validate a picked image before anything is sent. Returns an error code, or null when acceptable. */
export function checkImageFile(file: { type: string; size: number }): 'type' | 'size' | null {
  if (!(MESHY_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'type';
  if (file.size > MESHY_MAX_IMAGE_BYTES) return 'size';
  return null;
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function bytesToDataUri(bytes: ArrayBuffer, mime: string): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/* ---------- Local state: the key and the ids of tasks still on Meshy ---------- */

export const MESHY_KEY_STORAGE_KEY = 'live2d-studio-meshy-key';
export const MESHY_TASKS_STORAGE_KEY = 'live2d-studio-meshy-tasks';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The key lives in sessionStorage unless the user ticks "Remember on this device". */
export function loadMeshyKey(session: StorageLike | null, local: StorageLike | null): { key: string; remembered: boolean } {
  try {
    const remembered = local?.getItem(MESHY_KEY_STORAGE_KEY);
    if (remembered) return { key: remembered, remembered: true };
    return { key: session?.getItem(MESHY_KEY_STORAGE_KEY) ?? '', remembered: false };
  } catch {
    return { key: '', remembered: false };
  }
}

export function saveMeshyKey(session: StorageLike | null, local: StorageLike | null, key: string, remember: boolean): void {
  try {
    const value = key.trim();
    local?.removeItem(MESHY_KEY_STORAGE_KEY);
    session?.removeItem(MESHY_KEY_STORAGE_KEY);
    if (!value) return;
    (remember ? local : session)?.setItem(MESHY_KEY_STORAGE_KEY, value);
  } catch {
    // Private mode or storage disabled: the key stays in memory for this panel only.
  }
}

export interface StoredMeshyTask {
  id: string;
  kind: MeshyTaskKind;
  createdAt: number;
  expiresAt: number | null;
  /** The user cancelled it while running: delete it as soon as it is final. */
  discard?: boolean;
}

export function loadStoredTasks(local: StorageLike | null, now = Date.now()): StoredMeshyTask[] {
  try {
    const parsed: unknown = JSON.parse(local?.getItem(MESHY_TASKS_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is StoredMeshyTask =>
      !!t && typeof t === 'object' && typeof t.id === 'string' && (t.kind === 'image-to-3d' || t.kind === 'rig')
      && typeof t.createdAt === 'number' && (t.expiresAt === null || typeof t.expiresAt === 'number')
      // Meshy has already deleted expired tasks.
      && (t.expiresAt === null || t.expiresAt > now));
  } catch {
    return [];
  }
}

export function saveStoredTasks(local: StorageLike | null, tasks: StoredMeshyTask[]): void {
  try {
    local?.setItem(MESHY_TASKS_STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // Storage unavailable: tasks still expire on Meshy's side.
  }
}

/** Insert or update by id. Fields not given (such as `discard`) keep their stored value. */
export function upsertStoredTask(tasks: StoredMeshyTask[], task: StoredMeshyTask): StoredMeshyTask[] {
  const existing = tasks.find((t) => t.id === task.id);
  return [...tasks.filter((t) => t.id !== task.id), { ...existing, ...task }];
}

export function removeStoredTask(tasks: StoredMeshyTask[], id: string): StoredMeshyTask[] {
  return tasks.filter((t) => t.id !== id);
}
