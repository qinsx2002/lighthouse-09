import { WEB_WORKER_DELAY } from '../config/env.js';

const DEFAULT_JOB_TIMEOUT_MS = 30000;

export class WorkerPool {
  constructor(workerFactory, size = 12, _debug = false, opts = null) {
    this.jobs = [];
    this.source = workerFactory;
    this.opts = opts;
    this.size = size;
    this.jobID = 0;
    this.activeJobs = 0;
    this.pool = [];
    this.availableResolves = [];
    this.jobTimeoutMs = opts?.jobTimeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
    this.idleTerminateMs = opts?.idleTerminateMs ?? 0;
    this._idleTimer = null;
  }

  createWorker() {
    const worker = this.source();
    if (this.opts != null && (this.opts.wasmBinary != null || this.opts.animation != null)) {
      worker.postMessage({
        init: true,
        animation: this.opts.animation,
        wasmBinary: this.opts.wasmBinary,
        fps: this.opts.fps,
      });
    }
    worker.busy = false;
    worker.activated = 0;
    worker.terminated = false;

    const handleFailure = (reason) => {
      const failedJob = worker.job;
      this._clearJobHandlers(worker);
      this._destroyWorker(worker);

      if (failedJob && !failedJob.end) {
        failedJob.end = true;
        this.activeJobs = Math.max(0, this.activeJobs - 1);
        failedJob.cb?.call(failedJob.ctx, {
          data: { error: true, message: reason || 'Worker crashed' },
        });
        failedJob.cb = null;
      }

      this._dispatchNextWaiter();
    };

    worker._onError = (err) => {
      const msg = err?.message || err?.error?.message || 'Worker runtime error';
      console.error('[WorkerPool] Worker error:', msg, err);
      handleFailure(msg);
    };

    worker._onMessageError = (err) => {
      console.error('[WorkerPool] Worker messageerror:', err);
      handleFailure('Worker message deserialization error');
    };

    worker.addEventListener?.('error', worker._onError, false);
    worker.addEventListener?.('messageerror', worker._onMessageError, false);

    this.pool.push(worker);
    return worker;
  }

  _clearJobHandlers(worker) {
    if (worker.func) {
      worker.removeEventListener?.('message', worker.func);
      worker.func = null;
    }
    if (worker.timeoutId != null) {
      clearTimeout(worker.timeoutId);
      worker.timeoutId = null;
    }
    if (worker.job?.abortController && worker.job?.abortFunc) {
      worker.job.abortController.removeEventListener('abort', worker.job.abortFunc);
    }
  }

  _destroyWorker(worker) {
    if (worker.terminated) return;
    worker.terminated = true;
    this._clearJobHandlers(worker);
    if (worker._onError) {
      worker.removeEventListener?.('error', worker._onError);
      worker._onError = null;
    }
    if (worker._onMessageError) {
      worker.removeEventListener?.('messageerror', worker._onMessageError);
      worker._onMessageError = null;
    }
    worker.job = null;
    worker.datUrl = null;
    worker.busy = false;
    const idx = this.pool.indexOf(worker);
    if (idx !== -1) {
      this.pool.splice(idx, 1);
    }
    try {
      worker.terminate?.();
    } catch (err) {
      console.warn('[WorkerPool] Failed to terminate worker:', err);
    }
  }

  _dispatchNextWaiter() {
    const nextResolve = this.availableResolves.shift();
    if (nextResolve) {
      const replacement = this.pool.find((w) => !w.busy && !w.terminated) || this.createWorker();
      replacement.busy = true;
      nextResolve(replacement);
      return;
    }
    this._scheduleIdleTerminate();
  }

  _scheduleIdleTerminate() {
    if (this.idleTerminateMs <= 0) return;
    if (this._idleTimer != null) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
    if (this.activeJobs === 0 && this.availableResolves.length === 0 && this.pool.length > 0) {
      this._idleTimer = setTimeout(() => {
        this._idleTimer = null;
        if (this.activeJobs === 0 && this.availableResolves.length === 0) {
          this.terminateAll();
        }
      }, this.idleTerminateMs);
    }
  }

  terminateAll() {
    if (this._idleTimer != null) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
    const snapshot = this.pool.slice();
    for (let i = 0; i < snapshot.length; i++) {
      this._destroyWorker(snapshot[i]);
    }
  }

  async queueJob(_url, msg, cb, ctx, abortController, transferables) {
    if (this._idleTimer != null) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }

    const job = {
      msg,
      cb,
      ctx,
      end: false,
      id: this.jobID++,
      abortController,
    };

    if (job.abortController != null) {
      job.abortFunc = () => {
        job.abortController?.removeEventListener('abort', job.abortFunc);
        if (job.end) return;
        job.end = true;
        job.cancelled = true;
        if (job.worker != null) {
          if (job === job.worker.job) {
            job.worker.postMessage({ abort: true });
            const callback = job.cb;
            job.cb = null;
            callback?.call(job.ctx, { data: { error: true, cancel: true } });
            this.triggerNext(job.worker);
          }
        } else {
          this.activeJobs = Math.max(0, this.activeJobs - 1);
          const callback = job.cb;
          job.cb = null;
          callback?.call(job.ctx, { data: { error: true, cancel: true } });
        }
      };
      job.abortController.addEventListener('abort', job.abortFunc);
    }

    this.activeJobs++;
    this.jobs.push(job);
    const worker = await this.waitForAnAvailableWorker();
    if (job.end) {
      if (!worker.terminated) {
        worker.busy = false;
        this._dispatchNextWaiter();
      }
      return;
    }
    this.nextJob(job, worker, transferables);
  }

  async nextJob(job, worker, transferables) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (job.end || worker.terminated) {
      if (!worker.terminated) {
        worker.busy = false;
        this._dispatchNextWaiter();
      }
      return;
    }

    worker.activated++;
    worker.datUrl = job.msg?.url ?? null;

    const onMessage = (event) => {
      if (job.end) return;
      job.done = true;
      job.end = true;
      const callback = job.cb;
      job.cb = null;
      this._clearJobHandlers(worker);
      if (callback) {
        callback.call(job.ctx, event);
      }
      this.triggerNext(worker);
    };

    worker.job = job;
    job.worker = worker;
    worker.func = onMessage;
    worker.addEventListener('message', onMessage, false);

    if (this.jobTimeoutMs > 0) {
      worker.timeoutId = setTimeout(() => {
        if (job.end) return;
        console.error(`[WorkerPool] Job ${job.id} (${worker.datUrl || 'unknown'}) timed out after ${this.jobTimeoutMs}ms`);
        job.end = true;
        this.activeJobs = Math.max(0, this.activeJobs - 1);
        const callback = job.cb;
        job.cb = null;
        this._destroyWorker(worker);
        callback?.call(job.ctx, {
          data: { error: true, timeout: true, message: `Worker job timed out after ${this.jobTimeoutMs}ms` },
        });
        this._dispatchNextWaiter();
      }, this.jobTimeoutMs);
    }

    try {
      worker.postMessage(job.msg, transferables);
    } catch (err) {
      console.error('[WorkerPool] postMessage failed:', err);
      job.end = true;
      this.activeJobs = Math.max(0, this.activeJobs - 1);
      const callback = job.cb;
      job.cb = null;
      this._destroyWorker(worker);
      callback?.call(job.ctx, {
        data: { error: true, message: err?.message || 'Worker postMessage failed' },
      });
      this._dispatchNextWaiter();
    }
  }

  triggerNext(worker) {
    const finishedJob = worker.job;
    this._clearJobHandlers(worker);
    const delay = WEB_WORKER_DELAY || 16;
    setTimeout(() => {
      if (worker.job && worker.job !== finishedJob) {
        return;
      }
      if (finishedJob && worker.job === finishedJob) {
        this.activeJobs = Math.max(0, this.activeJobs - 1);
        finishedJob.cb = null;
        finishedJob.end = true;
        worker.job = null;
      }
      worker.datUrl = null;
      worker.busy = false;
      if (worker.terminated) {
        this._dispatchNextWaiter();
        return;
      }
      const nextResolve = this.availableResolves.shift();
      if (nextResolve) {
        worker.busy = true;
        nextResolve(worker);
      } else {
        this._scheduleIdleTerminate();
      }
    }, delay);
  }

  newlyAvailableWorker() {
    return new Promise((resolve) => {
      this.availableResolves.push(resolve);
    });
  }

  async waitForAnAvailableWorker() {
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].busy && !this.pool[i].terminated) {
        this.pool[i].busy = true;
        return this.pool[i];
      }
    }
    const worker =
      this.pool.length < this.size ? this.createWorker() : await this.newlyAvailableWorker();
    worker.busy = true;
    return worker;
  }
}
