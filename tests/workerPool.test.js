import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkerPool } from '../src/avatar/WorkerPool.js';

class MockWorker {
  constructor(handler) {
    this.handler = handler;
    this.listeners = new Map();
    this.terminated = false;
    this.messages = [];
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type, event) {
    for (const fn of [...(this.listeners.get(type) || [])]) {
      fn(event);
    }
  }

  postMessage(msg) {
    this.messages.push(msg);
    if (msg?.init) return;
    this.handler?.(this, msg);
  }

  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('WorkerPool', () => {
  it('能正常调度任务并在空闲后自动销毁所有 Worker', async () => {
    const created = [];
    const pool = new WorkerPool(
      () => {
        const w = new MockWorker((worker, msg) => {
          setTimeout(() => {
            worker.dispatch('message', { data: { done: true, value: msg.val * 2 } });
          }, 5);
        });
        created.push(w);
        return w;
      },
      2,
      false,
      { jobTimeoutMs: 500, idleTerminateMs: 50 }
    );

    const run = (val) =>
      new Promise((resolve) => {
        pool.queueJob('mock', { val }, (ev) => resolve(ev.data));
      });

    const results = await Promise.all([run(2), run(3), run(4)]);
    expect(results.map((r) => r.value)).toEqual([4, 6, 8]);
    expect(created.length).toBeLessThanOrEqual(2);

    await new Promise((r) => setTimeout(r, 120));
    expect(pool.pool.length).toBe(0);
    expect(created.every((w) => w.terminated)).toBe(true);
  });

  it('Worker 崩溃触发 error 时立即失败回调并销毁损坏实例，后续任务仍可恢复', async () => {
    let seq = 0;
    const pool = new WorkerPool(
      () => {
        const id = ++seq;
        return new MockWorker((worker, msg) => {
          setTimeout(() => {
            if (id === 1 && msg.crash) {
              worker.dispatch('error', { message: 'OOM crash' });
            } else {
              worker.dispatch('message', { data: { done: true, ok: msg.ok } });
            }
          }, 5);
        });
      },
      1,
      false,
      { jobTimeoutMs: 500 }
    );

    const p1 = new Promise((resolve) => {
      pool.queueJob('mock', { crash: true }, (ev) => resolve(ev.data));
    });
    const p2 = new Promise((resolve) => {
      pool.queueJob('mock', { ok: 42 }, (ev) => resolve(ev.data));
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.error).toBe(true);
    expect(r1.message).toContain('OOM crash');
    expect(r2).toEqual({ done: true, ok: 42 });
    pool.terminateAll();
  });

  it('支持任务超时与 AbortSignal 取消', async () => {
    const pool = new WorkerPool(() => new MockWorker(() => {}), 1, false, {
      jobTimeoutMs: 40,
    });

    const controller = new AbortController();
    const abortedPromise = new Promise((resolve) => {
      pool.queueJob('mock', { id: 1 }, (ev) => resolve(ev.data), null, controller.signal);
    });
    controller.abort();
    const aborted = await abortedPromise;
    expect(aborted).toEqual({ error: true, cancel: true });

    const timedOut = await new Promise((resolve) => {
      pool.queueJob('mock', { id: 2 }, (ev) => resolve(ev.data));
    });
    expect(timedOut.error).toBe(true);
    expect(timedOut.timeout).toBe(true);
    pool.terminateAll();
  });
});
