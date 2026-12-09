import { WEB_WORKER_DELAY } from '../config/env.js';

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
    this.pool.push(worker);
    return worker;
  }

  async queueJob(_url, msg, cb, ctx, abortController, transferables) {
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
        job.end = true;
        job.cancelled = true;
        if (job.worker != null) {
          if (job === job.worker.job) {
            job.worker.postMessage({ abort: true });
            this.triggerNext(job.worker);
          }
        } else {
          job.cb?.call(job.ctx, { data: { error: true, cancel: true } });
        }
      };
      job.abortController.addEventListener('abort', job.abortFunc);
    }

    this.activeJobs++;
    this.jobs.push(job);
    const worker = await this.waitForAnAvailableWorker();
    if (job.end) {
      this.activeJobs--;
      worker.busy = false;
      this.triggerNext(worker);
      return;
    }
    this.nextJob(job, worker, transferables);
  }

  async nextJob(job, worker, transferables) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    worker.activated++;
    worker.datUrl = job.msg.url;

    const onMessage = (event) => {
      job.done = true;
      if (job.cb) {
        job.cb.call(job.ctx, event);
        this.triggerNext(worker);
      }
    };

    worker.job = job;
    job.worker = worker;
    worker.func = onMessage;
    worker.addEventListener('message', onMessage, false);
    worker.postMessage(job.msg, transferables);
  }

  triggerNext(worker) {
    if (worker.func) {
      worker.removeEventListener('message', worker.func);
    }
    setTimeout(() => {
      if (worker.job) {
        this.activeJobs--;
        worker.job.cb = null;
        worker.job.end = true;
        worker.job = null;
      }
      worker.datUrl = null;
      worker.busy = false;
      const nextResolve = this.availableResolves.shift();
      if (nextResolve) nextResolve(worker);
    }, WEB_WORKER_DELAY || 16);
  }

  newlyAvailableWorker() {
    return new Promise((resolve) => {
      this.availableResolves.push(resolve);
    });
  }

  async waitForAnAvailableWorker() {
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].busy) {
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
