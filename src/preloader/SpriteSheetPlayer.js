const DEFAULT_FPS = 30;
const RETINA_DIVISOR = 1.75;

// TexturePacker 精灵图 Canvas 序列帧播放器
export class SpriteSheetPlayer {
  constructor(images, atlases, options = {}) {
    if (!images) throw new Error('SpriteSheetPlayer: 缺少图像资源');
    if (!atlases) throw new Error('SpriteSheetPlayer: 缺少图集配置');

    const {
      autoplay = true,
      fillColor = null,
      fps = DEFAULT_FPS,
      from = 0,
      loop = true,
      onComplete = null,
      onRepeat = null,
      onRepeatComplete = null,
      repeat = 0,
      retina = false,
      canvasTarget = null,
      to = null,
    } = options;

    this._images = Array.isArray(images) ? images : [images];
    this._atlases = Array.isArray(atlases) ? atlases : [atlases];
    this._multipackSize = this._images.length;
    this._current = from;
    this._currentPack = 0;
    this._currentRepeat = 0;
    this._from = from;
    this._to = to ?? this._countTotalFrames() - 1;
    this._side = from > this._to ? -1 : 1;
    this._interval = 1000 / fps;
    this._isPlaying = autoplay;
    this._repeat = loop ? -1 : repeat;
    this._fillColor = fillColor;
    this._onComplete = onComplete;
    this._onRepeat = onRepeat;
    this._onRepeatComplete = onRepeatComplete;
    this._lastTick = 0;
    this._rafId = null;

    this._canvasTarget = canvasTarget || document.createElement('canvas');
    if (!canvasTarget) {
      const firstSource = this._atlases[0].frames[0].sourceSize;
      const scaleDiv = retina ? RETINA_DIVISOR : 1;
      this._canvasTarget.width = firstSource.w;
      this._canvasTarget.height = firstSource.h;
      this._canvasTarget.style.width = `${firstSource.w / scaleDiv}px`;
      this._canvasTarget.style.height = `${firstSource.h / scaleDiv}px`;
    }

    this._ctxTarget = this._canvasTarget.getContext('2d');
    if (fillColor) {
      this._ctxTarget.fillStyle = fillColor;
    }

    this._cacheCanvases = this._buildCaches();
    this.update = this.update.bind(this);
    this.draw();
    if (this._isPlaying) {
      this.update();
    }
  }

  _countTotalFrames() {
    return this._atlases.reduce((sum, atlas) => sum + atlas.frames.length, 0);
  }

  _buildCaches() {
    return this._atlases.map((atlas, index) => {
      const offscreen = document.createElement('canvas');
      offscreen.width = atlas.meta.size.w;
      offscreen.height = atlas.meta.size.h;
      const ctx = offscreen.getContext('2d');
      ctx.drawImage(this._images[index], 0, 0);
      return offscreen;
    });
  }

  _getFrameIndexInPack() {
    let offset = 0;
    for (let i = 0; i < this._currentPack; i++) {
      offset += this._atlases[i].frames.length;
    }
    return this._current - offset;
  }

  _syncPackIndex() {
    const packLen = this._atlases[this._currentPack].frames.length;
    if (this._getFrameIndexInPack() >= packLen) {
      this._currentPack = this._currentPack < this._multipackSize - 1 ? this._currentPack + 1 : 0;
    }
  }

  draw() {
    this._syncPackIndex();
    const frameData = this._atlases[this._currentPack].frames[this._getFrameIndexInPack()];
    if (!frameData) return;

    const target = this._canvasTarget;
    const ctx = this._ctxTarget;
    const srcW = frameData.rotated ? frameData.frame.h : frameData.frame.w;
    const srcH = frameData.rotated ? frameData.frame.w : frameData.frame.h;
    let drawX = 0;
    let drawY = 0;

    ctx.clearRect(0, 0, target.width, target.height);
    if (this._fillColor) {
      ctx.fillRect(0, 0, target.width, target.height);
    }

    if (frameData.rotated) {
      ctx.save();
      ctx.translate(target.width / 2, target.height / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.translate(-target.height / 2, -target.width / 2);
    }

    if (frameData.trimmed) {
      drawX = frameData.rotated
        ? target.height - frameData.spriteSourceSize.h - frameData.spriteSourceSize.y
        : frameData.spriteSourceSize.x;
      drawY = frameData.rotated ? frameData.spriteSourceSize.x : frameData.spriteSourceSize.y;
    }

    ctx.drawImage(
      this._cacheCanvases[this._currentPack],
      frameData.frame.x,
      frameData.frame.y,
      srcW,
      srcH,
      drawX,
      drawY,
      srcW,
      srcH
    );

    if (frameData.rotated) {
      ctx.restore();
    }
  }

  update() {
    if (!this._isPlaying) return;
    this._rafId = requestAnimationFrame(this.update);

    const now = performance.now();
    const elapsed = now - this._lastTick;
    if (elapsed < this._interval) return;

    this._lastTick = now - (elapsed % this._interval);
    this.draw();
    this._advanceFrame();
  }

  _advanceFrame() {
    if (this._current !== this._to) {
      this._current += this._side;
      return;
    }

    this._currentRepeat++;
    if (this._repeat > 0 && this._currentRepeat >= this._repeat) {
      if (this._onRepeatComplete) this._onRepeatComplete();
      this._isPlaying = false;
    } else if (this._repeat === 0) {
      this._isPlaying = false;
    }

    if (this._repeat !== 0) {
      this._current = this._from;
      this._currentPack = 0;
    }

    if (this._repeat === 0 && this._onComplete) {
      this._onComplete();
    } else if (this._repeat !== 0 && this._onRepeat) {
      this._onRepeat();
    }
  }

  play() {
    if (this._isPlaying) return;
    this._isPlaying = true;
    this.update();
  }

  pause() {
    this._isPlaying = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  stop() {
    this.pause();
    this._current = this._from;
  }

  get canvasTarget() {
    return this._canvasTarget;
  }
}
