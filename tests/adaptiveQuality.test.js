import { describe, expect, it, vi } from 'vitest';
import { AdaptiveQualityController } from '../src/engine/AdaptiveQuality.js';

describe('AdaptiveQualityController', () => {
  it('低帧率持续超过阈值自动降档，恢复高帧率后按滞回平滑升档', () => {
    const controller = new AdaptiveQualityController({ isMobile: false, lowPowerMode: false });
    const changes = [];
    controller.onChange((tier) => changes.push(tier.name));

    expect(controller.currentTier.name).toBe('high');

    // 模拟持续低帧率（25 FPS），推进 2.5 秒触发降档
    for (let i = 0; i < 50; i++) {
      controller.update(0.05, 25);
    }
    expect(controller.currentTier.name).toBe('medium');
    expect(changes).toContain('medium');

    // 模拟恢复高帧率（60 FPS），推进 5 秒平滑回升
    for (let i = 0; i < 100; i++) {
      controller.update(0.05, 60);
    }
    expect(controller.currentTier.name).toBe('high');
  });

  it('显式锁定画质或禁用 DRS 时不会自动切换档位', () => {
    const locked = new AdaptiveQualityController({ forcedQuality: 'low' });
    const listener = vi.fn();
    locked.onChange(listener);

    expect(locked.currentTier.name).toBe('low');
    for (let i = 0; i < 60; i++) {
      locked.update(0.05, 15);
    }
    expect(locked.currentTier.name).toBe('low');
    expect(listener).not.toHaveBeenCalled();
  });
});
