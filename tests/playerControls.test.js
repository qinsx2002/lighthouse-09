import { describe, expect, it, vi } from 'vitest';
import { Line3, Object3D, Vector3 } from 'three/webgpu';

vi.mock('../src/config/env.js', () => ({
  IS_MOBILE: false,
}));

vi.mock('../src/engine/CameraManager.js', () => ({
  cameraManager: {
    current: {
      position: new Vector3(0, 5, 10),
      controls: {
        maxDistance: 10,
        target: new Vector3(0, 1.8, 0),
        getAzimuthalAngle: () => 0,
      },
    },
  },
}));

vi.mock('../src/engine/CollisionManager.js', () => ({
  collisionManager: {
    collider: null,
  },
}));

import { PlayerControls } from '../src/player/PlayerControls.js';

function createControls() {
  const avatar = { position: new Vector3(), rotationY: 0 };
  const capsule = new Object3D();
  capsule.position.set(0, 2, 0);
  capsule.capsuleInfo = {
    radius: 0.5,
    segment: new Line3(new Vector3(), new Vector3(-0.5, 0, 0)),
  };
  return new PlayerControls(avatar, capsule);
}

describe('PlayerControls', () => {
  it('默认非冲刺，按下 Shift 开启冲刺，松开 Shift 或解绑事件后关闭冲刺', () => {
    const controls = createControls();
    expect(controls.isSprinting).toBe(false);

    controls.keyDown({ code: 'ShiftLeft', timeStamp: 10 });
    expect(controls.isSprinting).toBe(true);

    controls.keyUp({ code: 'ShiftLeft' });
    expect(controls.isSprinting).toBe(false);

    controls.keyDown({ code: 'ShiftRight', timeStamp: 20 });
    expect(controls.isSprinting).toBe(true);
    controls.removeEvents();
    expect(controls.isSprinting).toBe(false);
  });

  it('在土狼时间（Coyote Time）内离地起跳仍算第一段跳，超时后只剩二段跳', () => {
    const controls = createControls();
    controls.isGrounded = true;
    controls.applyJump(0.016, 1.0);
    expect(controls.lastGroundLeave).toBe(1.0);
    expect(controls.jumpNumber).toBe(0);

    // 离地 0.05s（小于 0.1s coyoteTime）按跳跃，应消耗第 1 跳而非第 2 跳
    controls.isGrounded = false;
    controls.beginJump(1050);
    controls.applyJump(0.016, 1.05);
    expect(controls.jumpNumber).toBe(1);
    expect(controls.playerVelocity.y).toBeGreaterThan(0);

    // 重置测试超出 coyoteTime 的情形：离地 0.15s 后直接进入 jumpNumber = 1
    const controls2 = createControls();
    controls2.isGrounded = true;
    controls2.applyJump(0.016, 2.0);
    controls2.isGrounded = false;
    controls2.beginJump(2150);
    controls2.applyJump(0.016, 2.15);
    expect(controls2.jumpNumber).toBe(2);

    // 达到最大跳跃次数（2）后不能三段跳
    controls2.playerVelocity.y = 0;
    controls2.beginJump(2200);
    controls2.applyJump(0.016, 2.2);
    expect(controls2.jumpNumber).toBe(2);
    expect(controls2.playerVelocity.y).toBe(0);
  });
});
