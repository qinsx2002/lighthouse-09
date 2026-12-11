import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from '../src/config/events.js';

describe('EventEmitter', () => {
  it('支持 on / off / once / on_prior 顺序派发', () => {
    const bus = new EventEmitter();
    const order = [];

    const fnA = (v) => order.push(`A:${v}`);
    const fnB = (v) => order.push(`B:${v}`);
    const fnPrior = (v) => order.push(`P:${v}`);
    const fnOnce = (v) => order.push(`O:${v}`);

    bus.on('tick', fnA);
    bus.on('tick', fnB);
    bus.on_prior('tick', fnPrior);
    bus.once('tick', fnOnce);

    bus.emit('tick', 1);
    bus.off('tick', fnA);
    bus.emit('tick', 2);

    expect(order).toEqual(['P:1', 'A:1', 'B:1', 'O:1', 'P:2', 'B:2']);
  });

  it('在 emit 回调中动态移除或新增监听器时不会跳过当前轮回调', () => {
    const bus = new EventEmitter();
    const calls = [];

    const lateFn = vi.fn(() => calls.push('late'));
    const first = () => {
      calls.push('first');
      bus.off('update', first);
      bus.on('update', lateFn);
    };
    const second = () => {
      calls.push('second');
    };

    bus.on('update', first);
    bus.on('update', second);

    bus.emit('update');
    expect(calls).toEqual(['first', 'second']);
    expect(lateFn).not.toHaveBeenCalled();

    bus.emit('update');
    expect(calls).toEqual(['first', 'second', 'second', 'late']);
  });

  it('removeAllListeners 与 getEventCount 统计准确', () => {
    const bus = new EventEmitter();
    bus.on('a', () => {});
    bus.on('a', () => {});
    bus.on('b', () => {});

    expect(bus.getEventCount()).toEqual({ events: 2, listeners: 3 });
    bus.removeAllListeners('a');
    expect(bus.getEventCount()).toEqual({ events: 1, listeners: 1 });
    bus.removeAllListeners();
    expect(bus.getEventCount()).toEqual({ events: 0, listeners: 0 });
  });
});
