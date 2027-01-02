// The jobs worker (build spec §15 step 7): a loop in the API process. Commands queue their effects
// as private.jobs rows in the same transaction as their writes (a transactional outbox); the worker
// claims due jobs (private.claim_jobs: skip-locked, with backoff), runs each to completion (a job that
// throws is retried later, and dead after its last allowed attempt: private.finish_job), and records
// the outcome. It also drops change sets past their keep date (sync.purge_expired), and SwoleGPT
// imports left open for a week.
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/client.js';
import { deliverPushes, readReceipts, type PushSender, type ReceiptReader } from '../social/push.js';
import type { SocialStore } from '../social/store.js';

export interface Job {
  id: string;
  owner_id: string | null;
  kind: 'notify' | 'push' | 'delete_storage' | 'friend_record' | 'catalog_report';
  payload: Record<string, unknown>;
  attempts: number;
}

/** Removes a file, or every file under a folder, from a Storage bucket (Supabase admin API). */
export type StorageRemover = (bucket: string, target: { path: string } | { prefix: string }) => Promise<void>;

export interface WorkerDeps {
  db: () => Db;
  social: SocialStore;
  push: PushSender;
  receipts: ReceiptReader;
  storage: StorageRemover;
  log: FastifyBaseLogger;
}

/** How often the worker looks for due jobs, how many it takes at once, and how often it purges. */
export const JOBS = { pollMs: 2_000, batch: 20, purgeEveryMs: 60 * 60_000, purgeBatch: 1_000 } as const;

export async function runJob(job: Job, d: WorkerDeps): Promise<void> {
  const p = job.payload;
  switch (job.kind) {
    case 'friend_record':
      // Tells tagged friends and friends who asked about records; each notification queues its own push job.
      await d.social.call<string[]>('social_after_workout', { owner: job.owner_id!, workout: String(p.workoutId) });
      return;
    case 'push':
      // One to send, or what became of ones sent.
      if (Array.isArray(p.tickets)) return readReceipts(d.social, d.receipts, p.tickets as string[], Number(p.look));
      await deliverPushes(d.social, d.push, (p.notificationIds as string[] | undefined) ?? []);
      return;
    case 'notify':
      // One notification to create: { recipient, kind, actor, itemOwner?, shareId?, workoutId?, companionId? }. Its push is a job of its own.
      await d.social.call<string>('social_notify', {
        recipient: p.recipient,
        p_kind: p.kind,
        actor: p.actor,
        p_item_owner: p.itemOwner ?? null,
        p_share: p.shareId ?? null,
        p_workout: p.workoutId ?? null,
        p_companion: p.companionId ?? null,
      });
      return;
    case 'delete_storage':
      await d.storage(String(p.bucket), typeof p.path === 'string' ? { path: p.path } : { prefix: String(p.prefix) });
      return;
    case 'catalog_report':
      // Food reports arrive with the diet features (phase 2): kept for the catalogue team, nothing to send yet.
      d.log.info({ job: job.id, payload: p }, 'catalogue report');
      return;
  }
}

/** One pass: claim due jobs and run them. Returns how many ran. */
export async function drain(d: WorkerDeps): Promise<number> {
  const jobs = await d.db()<Job[]>`select id, owner_id, kind, payload, attempts from private.claim_jobs(${JOBS.batch})`;
  for (const job of jobs) {
    let error: string | null = null;
    try {
      await runJob(job, d);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      d.log.warn({ err: e, job: job.id, kind: job.kind }, 'job failed');
    }
    const [r] = await d.db()<{ dead: boolean }[]>`select private.finish_job(${job.id}::uuid, ${error}) as dead`;
    if (r?.dead) d.log.error({ job: job.id, kind: job.kind, attempts: job.attempts, error }, 'job failed its last attempt; it is kept as dead');
  }
  return jobs.length;
}

/** Drops every expired change set, a batch at a time, while a batch comes back full. Returns how many went. */
export async function purge(d: Pick<WorkerDeps, 'db'>, batch: number = JOBS.purgeBatch, stopped: () => boolean = () => false): Promise<number> {
  let total = 0;
  for (;;) {
    const [r] = await d.db()<{ n: number }[]>`select sync.purge_expired(${batch}) as n`;
    const n = r!.n;
    total += n;
    if (n < batch || stopped()) return total;
  }
}

/** Starts the loop; the returned function stops it. */
export function startWorker(d: WorkerDeps): () => void {
  let stopped = false;
  let lastPurge = 0;
  const tick = async () => {
    if (stopped) return;
    try {
      while ((await drain(d)) === JOBS.batch && !stopped);
      if (Date.now() - lastPurge > JOBS.purgeEveryMs) {
        lastPurge = Date.now();
        await purge(d, JOBS.purgeBatch, () => stopped);
        await d.db()`select app.forget_left_swolegpt()`;
      }
    } catch (e) {
      d.log.error({ err: e }, 'jobs worker');
    }
    if (!stopped) timer = setTimeout(tick, JOBS.pollMs);
  };
  let timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
