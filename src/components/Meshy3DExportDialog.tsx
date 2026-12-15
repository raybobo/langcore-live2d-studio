import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PromptDialog } from './PromptDialog';
import { useI18n } from '../i18n/translations';
import { MESHY_COPY } from '../export/meshyCopy';
import { checkRiggedGlb, type RigCheckReport } from '../export/glbRigCheck';
import {
  bytesToDataUri, checkImageFile, createMeshyClient, FINAL_STATUSES, loadMeshyKey, loadStoredTasks,
  MESHY_CREDITS, MESHY_KEYS_URL, MESHY_RETENTION_DAYS, MESHY_RIG_MAX_TRIANGLES, MESHY_SKELETONS,
  MeshyApiError, removeStoredTask, saveMeshyKey, saveStoredTasks, sha256Hex, upsertStoredTask, waitForTask,
  type MeshyClient, type MeshySkeleton, type MeshyTask, type MeshyTaskKind, type StoredMeshyTask,
} from '../export/meshyClient';

interface PickedImage {
  name: string;
  mime: string;
  bytes: ArrayBuffer;
  sha: string;
  url: string;
}

type Step = 'setup' | 'confirm-mesh' | 'confirm-rig' | 'running' | 'result';

const storage = (kind: 'session' | 'local'): Storage | null => {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
};

const btn = 'md3-interactive min-h-9 px-3 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const tonal = { background: 'var(--md-sys-color-surface-container-high)', color: 'var(--md-sys-color-on-surface)' };
const filled = { background: 'var(--md-sys-color-primary)', color: 'var(--md-sys-color-on-primary)' };
const muted = 'text-[11.5px] leading-snug text-[var(--md-sys-color-on-surface-variant)]';

/** Optional, BYOK Meshy image-to-3D + auto-rig. Lazy-loaded; nothing runs until the user confirms. */
const Meshy3DExportDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { locale } = useI18n();
  const copy = MESHY_COPY[locale];
  const initialKey = useMemo(() => loadMeshyKey(storage('session'), storage('local')), []);
  const [apiKey, setApiKey] = useState(initialKey.key);
  const [remember, setRemember] = useState(initialKey.remembered);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [imageError, setImageError] = useState('');
  const [rights, setRights] = useState(false);
  const [aPose, setAPose] = useState(true);
  const [heightMeters, setHeightMeters] = useState(1.6);
  const [skeleton, setSkeleton] = useState<MeshySkeleton>('mixamo');
  const [step, setStep] = useState<Step>('setup');
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceFailed, setBalanceFailed] = useState(false);
  const [keyRejected, setKeyRejected] = useState(false);
  const [running, setRunning] = useState<{ kind: MeshyTaskKind; task: MeshyTask } | null>(null);
  const [meshTask, setMeshTask] = useState<MeshyTask | null>(null);
  const [rigTask, setRigTask] = useState<MeshyTask | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [stored, setStored] = useState<StoredMeshyTask[]>(() => loadStoredTasks(storage('local')));
  const [check, setCheck] = useState<{ name: string; report: RigCheckReport } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Polls for cancelled-but-running tasks; they must not be cut off by the next foreground task. */
  const discardRef = useRef(new Map<string, AbortController>());
  /** What was actually sent for each task id, for the export-info file. */
  const sentRef = useRef(new Map<string, Record<string, unknown>>());
  const balanceRequest = useRef(0);
  const backRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => () => {
    abortRef.current?.abort(new Error('closed'));
    discardRef.current.forEach((c) => c.abort(new Error('closed')));
  }, []);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);
  useEffect(() => saveMeshyKey(storage('session'), storage('local'), apiKey, remember), [apiKey, remember]);
  useEffect(() => {
    if (step !== 'confirm-mesh' && step !== 'confirm-rig') return;
    const raf = window.requestAnimationFrame(() => backRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [step]);

  const client = useCallback((): MeshyClient => createMeshyClient({ apiKey }), [apiKey]);

  const explain = useCallback((err: unknown) => {
    if (err instanceof MeshyApiError) {
      if (err.code === 'unauthorized') return copy.errUnauthorized;
      if (err.code === 'insufficient_credits') return copy.errCredits;
      if (err.code === 'no_more_pending_tasks') return copy.errBusy;
    }
    return copy.errFailed(err instanceof Error ? err.message : String(err));
  }, [copy]);

  /** Write the task list to storage at once, so a paid task is never lost if the panel closes mid-request. */
  const persist = useCallback((update: (list: StoredMeshyTask[]) => StoredMeshyTask[]) => {
    const next = update(loadStoredTasks(storage('local')));
    saveStoredTasks(storage('local'), next);
    setStored(next);
  }, []);

  const trackTask = useCallback((kind: MeshyTaskKind, task: MeshyTask, discard?: boolean) => {
    persist((list) => upsertStoredTask(list, {
      id: task.id, kind, createdAt: task.created_at ?? Date.now(), expiresAt: task.expires_at ?? null,
      ...(discard ? { discard } : {}),
    }));
  }, [persist]);

  const pickImage = useCallback(async (file: File | undefined) => {
    setImageError('');
    if (!file) return;
    const problem = checkImageFile(file);
    if (problem) {
      setImageError(problem === 'type' ? copy.imageTypeError : copy.imageSizeError);
      return;
    }
    const bytes = await file.arrayBuffer();
    setImage({ name: file.name, mime: file.type, bytes, sha: await sha256Hex(bytes), url: URL.createObjectURL(file) });
  }, [copy]);

  const openConfirm = useCallback(async (next: 'confirm-mesh' | 'confirm-rig') => {
    const request = ++balanceRequest.current;
    setMessage('');
    setBalance(null);
    setBalanceFailed(false);
    setKeyRejected(false);
    setStep(next);
    try {
      const { balance: credits } = await client().balance();
      if (request === balanceRequest.current) setBalance(credits);
    } catch (err) {
      if (request !== balanceRequest.current) return;
      setBalanceFailed(true);
      setKeyRejected(err instanceof MeshyApiError && err.code === 'unauthorized');
      setMessage(explain(err));
    }
  }, [client, explain]);

  /** The user cancelled a running task: keep polling in the background and delete it once it is final. */
  const discardWhenDone = useCallback(async (id: string) => {
    if (discardRef.current.has(id)) return;
    const controller = new AbortController();
    discardRef.current.set(id, controller);
    try {
      const done = await waitForTask(client(), id, { signal: controller.signal });
      const outcome = await client().deleteTask(done.id);
      if (outcome !== 'still-running') {
        persist((list) => removeStoredTask(list, done.id));
        setMessage(copy.discardedLater);
      }
    } catch (err) {
      if (err instanceof MeshyApiError && err.status === 404) persist((list) => removeStoredTask(list, id));
      // Otherwise the task stays listed with `discard`, and the next panel visit retries.
    } finally {
      discardRef.current.delete(id);
    }
  }, [client, copy, persist]);

  // Resume deleting tasks the user cancelled in an earlier visit.
  const keyReady = apiKey.trim().length > 0;
  useEffect(() => {
    if (!keyReady) return;
    for (const t of stored) if (t.discard) void discardWhenDone(t.id);
  }, [discardWhenDone, keyReady, stored]);

  const showResult = useCallback((kind: MeshyTaskKind, done: MeshyTask) => {
    if (kind === 'image-to-3d') {
      setMeshTask(done);
      setRigTask(null);
    } else {
      setRigTask(done);
    }
    setStep('result');
  }, []);

  /** Poll one task to the end and show its result. */
  const follow = useCallback(async (kind: MeshyTaskKind, task: MeshyTask) => {
    const controller = new AbortController();
    abortRef.current?.abort(new Error('superseded'));
    abortRef.current = controller;
    setRunning({ kind, task });
    try {
      const done = await waitForTask(client(), task.id, {
        signal: controller.signal,
        onUpdate: (t) => {
          setRunning({ kind, task: t });
          trackTask(kind, t);
        },
      });
      setRunning(null);
      if (done.status !== 'SUCCEEDED') {
        setMessage(copy.errFailed(done.task_error?.message || copy.status[done.status]));
        setStep(kind === 'rig' ? 'result' : 'setup');
        return;
      }
      showResult(kind, done);
    } catch (err) {
      if (!controller.signal.aborted) {
        setRunning(null);
        setStep(kind === 'rig' ? 'result' : 'setup');
        setMessage(explain(err));
      }
    }
  }, [client, copy, explain, showResult, trackTask]);

  const send = useCallback(async (kind: MeshyTaskKind) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    try {
      let task: MeshyTask;
      if (kind === 'image-to-3d') {
        if (!image) return;
        task = await client().createImageTo3d(bytesToDataUri(image.bytes, image.mime), { aPose });
        sentRef.current.set(task.id, { sourceImageSha256: image.sha, aiModel: 'latest', textureModel: 'meshy-7', aPose });
      } else {
        if (!meshTask) return;
        task = await client().createRig(meshTask.id, { heightMeters, skeleton });
        sentRef.current.set(task.id, { skeleton, heightMeters });
      }
      trackTask(kind, task);
      setStep('running');
      void follow(kind, task);
    } catch (err) {
      setMessage(explain(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [aPose, client, explain, follow, heightMeters, image, meshTask, trackTask, skeleton]);

  /** Delete one task on Meshy. A running task cannot be stopped: mark it and delete it when final. */
  const removeTask = useCallback(async (kind: MeshyTaskKind, id: string): Promise<'deleted' | 'later'> => {
    const outcome = await client().deleteTask(id);
    if (outcome === 'still-running') {
      trackTask(kind, { id, status: 'IN_PROGRESS' }, true);
      void discardWhenDone(id);
      return 'later';
    }
    persist((list) => removeStoredTask(list, id));
    return 'deleted';
  }, [client, discardWhenDone, persist, trackTask]);

  const cancelRunning = useCallback(async () => {
    if (!running) return;
    const { kind, task } = running;
    abortRef.current?.abort(new Error('cancelled'));
    setRunning(null);
    try {
      // It may have finished since the last poll: then keep the paid result instead of deleting it.
      const { data: latest } = await client().getTask(task.id);
      if (latest.status === 'SUCCEEDED') {
        showResult(kind, latest);
        return;
      }
      setStep(kind === 'rig' ? 'result' : 'setup');
      if (FINAL_STATUSES.has(latest.status)) {
        setMessage(copy.errFailed(latest.task_error?.message || copy.status[latest.status]));
        return;
      }
      const outcome = await removeTask(kind, task.id);
      setMessage(outcome === 'later' ? copy.cancelRunning : copy.cancelledRefund);
    } catch (err) {
      setStep(kind === 'rig' ? 'result' : 'setup');
      setMessage(explain(err));
    }
  }, [client, copy, explain, removeTask, running, showResult]);

  const deleteTask = useCallback(async (kind: MeshyTaskKind, id: string) => {
    try {
      const outcome = await removeTask(kind, id);
      if (meshTask?.id === id) setMeshTask(null);
      if (rigTask?.id === id) setRigTask(null);
      if (meshTask?.id === id || rigTask?.id === id) setStep('setup');
      setMessage(outcome === 'later' ? copy.cancelRunning : copy.deleted);
    } catch (err) {
      setMessage(explain(err));
    }
  }, [copy, explain, meshTask, removeTask, rigTask]);

  const showStored = useCallback(async (entry: StoredMeshyTask) => {
    setMessage('');
    try {
      const { data } = await client().getTask(entry.id);
      if (!FINAL_STATUSES.has(data.status)) {
        setStep('running');
        void follow(entry.kind, data);
        return;
      }
      if (data.status !== 'SUCCEEDED') {
        setMessage(copy.errFailed(data.task_error?.message || copy.status[data.status]));
        return;
      }
      // A stored rig is shown on its own: its mesh task may belong to another session.
      if (entry.kind === 'rig') setMeshTask(null);
      showResult(entry.kind, data);
    } catch (err) {
      if (err instanceof MeshyApiError && err.status === 404) persist((list) => removeStoredTask(list, entry.id));
      setMessage(explain(err));
    }
  }, [client, copy, explain, follow, persist, showResult]);

  const runCheck = useCallback(async (file: File | undefined) => {
    if (!file) return;
    const report = checkRiggedGlb(await file.arrayBuffer(), {
      maxTriangles: MESHY_RIG_MAX_TRIANGLES,
      requireAnimation: /walk|run|anim/i.test(file.name),
    });
    setCheck({ name: file.name, report });
  }, []);

  /** Closing never interrupts a create request: its task id must reach storage first. */
  const close = useCallback(() => {
    if (!busyRef.current) onClose();
  }, [onClose]);

  const exportInfoUrl = useMemo(() => {
    if (!meshTask) return '';
    const info = {
      tool: 'LangCore Live2D Studio · Meshy 3D export',
      createdAt: new Date().toISOString(),
      imageTo3d: { taskId: meshTask.id, ...sentRef.current.get(meshTask.id), credits: meshTask.consumed_credits ?? null },
      rig: rigTask ? { taskId: rigTask.id, ...sentRef.current.get(rigTask.id), credits: rigTask.consumed_credits ?? null } : null,
      expiresAt: meshTask.expires_at ? new Date(meshTask.expires_at).toISOString() : null,
    };
    return URL.createObjectURL(new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' }));
  }, [meshTask, rigTask]);
  useEffect(() => () => { if (exportInfoUrl) URL.revokeObjectURL(exportInfoUrl); }, [exportInfoUrl]);

  const shown = meshTask ?? rigTask;
  const date = (ms?: number | null) => (ms ? new Date(ms).toLocaleString(locale) : '');
  const canReview = keyReady && !!image && rights;
  const link = (href: string | null | undefined, label: string) => href ? (
    <a key={label} href={href} target="_blank" rel="noopener noreferrer" download className={`${btn} inline-flex items-center`} style={tonal}>
      {label}
    </a>
  ) : null;

  return (
    <PromptDialog titleId="meshy-export-title" descriptionId="meshy-export-intro" wide onClose={close}>
      <div className="min-w-0">
        <h2 id="meshy-export-title" className="text-[14px] font-semibold leading-tight">{copy.title}</h2>
        <p id="meshy-export-intro" className={`mt-1 ${muted}`}>{copy.intro}</p>
      </div>

      {step === 'setup' && (
        <>
          <label className="flex flex-col gap-1 text-[12px] font-medium">
            {copy.keyLabel}
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="msy_…"
              className="h-9 px-3 rounded-full text-base lg:text-[12px] outline-none"
              style={tonal}
            />
          </label>
          <div className={`flex flex-wrap items-center gap-3 ${muted}`}>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              {copy.keyRemember}
            </label>
            {keyReady && (
              <button type="button" className="underline cursor-pointer" onClick={() => { setApiKey(''); setRemember(false); }}>
                {copy.keyForget}
              </button>
            )}
            <a href={MESHY_KEYS_URL} target="_blank" rel="noopener noreferrer" className="underline">{copy.keyGet}</a>
          </div>
          <p className={muted}>{copy.keyNote}</p>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium">{copy.imageLabel}</span>
            <label className={`${btn} inline-flex items-center w-fit`} style={tonal}>
              {copy.imageChoose}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ''; }}
              />
            </label>
            <p className={muted}>{copy.imageHint}</p>
            {imageError && <p role="alert" className="text-[12px] text-[var(--md-sys-color-error)]">{imageError}</p>}
            {image && (
              <div className="flex items-center gap-3">
                <img src={image.url} alt={image.name} className="w-20 h-20 object-contain rounded-xl" style={tonal} />
                <span className={`${muted} break-all`}>{image.name}<br />{copy.imageMeta(Math.ceil(image.bytes.byteLength / 1024), image.sha)}</span>
              </div>
            )}
          </div>

          <label className={`inline-flex items-start gap-1.5 cursor-pointer ${muted}`}>
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5" />
            {copy.rights}
          </label>
          <label className={`inline-flex items-center gap-1.5 cursor-pointer ${muted}`}>
            <input type="checkbox" checked={aPose} onChange={(e) => setAPose(e.target.checked)} />
            {copy.aPose}
          </label>
        </>
      )}

      {(step === 'confirm-mesh' || step === 'confirm-rig') && (
        <div className="flex flex-col gap-2" role="group" aria-labelledby="meshy-confirm-title">
          <h3 id="meshy-confirm-title" className="text-[13px] font-semibold">{step === 'confirm-mesh' ? copy.confirmTitle : copy.rigTitle}</h3>
          {step === 'confirm-mesh' && image && (
            <div className="flex items-start gap-3">
              <img src={image.url} alt={image.name} className="w-28 max-h-40 object-contain rounded-xl" style={tonal} />
              <span className={`${muted} break-all`}>{image.name}<br />{copy.imageMeta(Math.ceil(image.bytes.byteLength / 1024), image.sha)}</span>
            </div>
          )}
          <ul className={`${muted} list-disc pl-4 flex flex-col gap-1`}>
            {step === 'confirm-mesh' && <li>{copy.confirmWhat}</li>}
            <li><b>{copy.cost(step === 'confirm-mesh' ? MESHY_CREDITS.imageTo3d : MESHY_CREDITS.rig, balanceFailed ? null : balance)}</b></li>
            <li>{copy.retention(MESHY_RETENTION_DAYS)}</li>
            <li>{copy.cancelNote}</li>
          </ul>
        </div>
      )}

      {step === 'running' && running && (
        <div className="flex flex-col gap-1.5" aria-live="polite">
          <span className="text-[12px] font-medium">
            {running.kind === 'image-to-3d' ? copy.stepMesh : copy.stepRig} · {copy.status[running.task.status]} · {running.task.progress ?? 0}%
          </span>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={running.task.progress ?? 0}
            className="w-full h-1.5 rounded-full overflow-hidden"
            style={{ background: 'var(--md-sys-color-surface-container-highest)' }}
          >
            <div
              className="h-full rounded-full transition-[width] duration-500"
              style={{ width: `${running.task.progress ?? 0}%`, background: 'var(--md-sys-color-primary)' }}
            />
          </div>
        </div>
      )}

      {step === 'result' && shown && (
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-3">
            {meshTask?.output?.thumbnail_url && (
              <img src={meshTask.output.thumbnail_url} alt={copy.resultMesh} className="w-28 h-28 object-contain rounded-xl" style={tonal} />
            )}
            <div className={`${muted} flex flex-col gap-0.5`}>
              <b className="text-[12px] text-[var(--md-sys-color-on-surface)]">{rigTask ? copy.resultRig : copy.resultMesh}</b>
              <span>{copy.spent((meshTask?.consumed_credits ?? 0) + (rigTask?.consumed_credits ?? 0))}</span>
              {shown.expires_at && <span>{copy.expires(date(shown.expires_at))}</span>}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {link(meshTask?.output?.model_urls?.glb, copy.downloadMesh)}
            {link(rigTask?.output?.rigged_character_glb_url, copy.downloadRigged)}
            {link(rigTask?.output?.basic_animations?.walking_glb_url, copy.downloadWalk)}
            {link(rigTask?.output?.basic_animations?.running_glb_url, copy.downloadRun)}
            {link(rigTask?.output?.rigged_character_fbx_url, copy.downloadFbx)}
            {exportInfoUrl && (
              <a href={exportInfoUrl} download="meshy-export-info.json" className={`${btn} inline-flex items-center`} style={tonal}>
                {copy.downloadInfo}
              </a>
            )}
          </div>
          {meshTask && !rigTask && (
            <div className="flex flex-wrap items-end gap-2">
              <span className="text-[12px] font-medium w-full">{copy.rigTitle}</span>
              <label className={`flex flex-col gap-0.5 ${muted}`}>
                {copy.rigHeight}
                <input
                  type="number" min={0} max={10} step={0.05} value={heightMeters}
                  onChange={(e) => setHeightMeters(Number(e.target.value))}
                  className="h-8 w-20 px-2 rounded-lg text-base lg:text-[12px]" style={tonal}
                />
              </label>
              <label className={`flex flex-col gap-0.5 ${muted}`}>
                {copy.rigSkeleton}
                <select
                  value={skeleton} onChange={(e) => setSkeleton(e.target.value as MeshySkeleton)}
                  className="h-8 px-2 rounded-lg text-base lg:text-[12px]" style={tonal}
                >
                  {MESHY_SKELETONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <button type="button" className={btn} style={filled} onClick={() => void openConfirm('confirm-rig')}>{copy.rigReview}</button>
            </div>
          )}
        </div>
      )}

      {message && <p role="status" className="text-[12px] leading-snug">{message}</p>}

      {step === 'setup' && stored.length > 0 && keyReady && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium">{copy.openTasks}</span>
          {stored.map((t) => (
            <div key={t.id} className={`flex flex-wrap items-center gap-2 ${muted}`}>
              <span className="font-mono">{t.kind} · {t.id.slice(0, 8)}</span>
              {t.expiresAt && <span>{copy.expires(date(t.expiresAt))}</span>}
              <button type="button" className="underline cursor-pointer" onClick={() => void showStored(t)}>{copy.openTaskShow}</button>
              <button type="button" className="underline cursor-pointer" onClick={() => void deleteTask(t.kind, t.id)}>{copy.openTaskDelete}</button>
            </div>
          ))}
        </div>
      )}

      {(step === 'setup' || step === 'result') && (
        <details className="text-[12px]">
          <summary className="cursor-pointer font-medium">{copy.checkTitle}</summary>
          <div className="mt-1.5 flex flex-col gap-1.5">
            <p className={muted}>{copy.checkHint}</p>
            <label className={`${btn} inline-flex items-center w-fit`} style={tonal}>
              {copy.checkChoose}
              <input type="file" accept=".glb,model/gltf-binary" className="sr-only"
                onChange={(e) => { void runCheck(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {check && (
              <div className="flex flex-col gap-0.5" aria-live="polite">
                <b>{check.name}: {check.report.ok ? copy.checkOk : copy.checkFail}</b>
                {check.report.items.map((item) => (
                  <span key={item.id} className={muted}>
                    {item.result === 'pass' ? '✓' : item.result === 'fail' ? '✗' : '–'} {copy.checkIds[item.id]}: {item.detail}
                  </span>
                ))}
              </div>
            )}
          </div>
        </details>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {step === 'setup' && (
          <>
            <button type="button" className={btn} style={tonal} onClick={close}>{copy.close}</button>
            <button type="button" className={btn} style={filled} disabled={!canReview} onClick={() => void openConfirm('confirm-mesh')}>
              {copy.review}
            </button>
          </>
        )}
        {(step === 'confirm-mesh' || step === 'confirm-rig') && (
          <>
            <button ref={backRef} type="button" className={btn} style={tonal} onClick={() => setStep(step === 'confirm-rig' ? 'result' : 'setup')}>
              {copy.back}
            </button>
            <button type="button" className={btn} style={filled} disabled={busy || keyRejected}
              onClick={() => void send(step === 'confirm-mesh' ? 'image-to-3d' : 'rig')}>
              {copy.send(step === 'confirm-mesh' ? MESHY_CREDITS.imageTo3d : MESHY_CREDITS.rig)}
            </button>
          </>
        )}
        {step === 'running' && (
          <button type="button" className={btn} style={tonal} onClick={() => void cancelRunning()}>{copy.cancel}</button>
        )}
        {step === 'result' && (
          <>
            <button type="button" className={btn} style={tonal}
              onClick={() => { void (async () => { if (rigTask) await deleteTask('rig', rigTask.id); if (meshTask) await deleteTask('image-to-3d', meshTask.id); })(); }}>
              {copy.deleteNow}
            </button>
            <button type="button" className={btn} style={tonal} onClick={close}>{copy.close}</button>
          </>
        )}
      </div>
    </PromptDialog>
  );
};

export default Meshy3DExportDialog;
