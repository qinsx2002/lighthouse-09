<template>
  <div
    v-show="isVisible"
    ref="notificationEl"
    class="notification-wrapper"
    :class="{ mobile: isMobile, landscape: isLandscape }"
    style="opacity: 0"
  >
    <div class="notification">
      <div class="image-container">
        <img v-if="isQuest" class="imgquest" :src="questIconSrc" alt="" />
        <img v-if="isMusic" :src="audioIconSrc" alt="" />
      </div>
      <div class="content-container">
        <div class="title-notification-container">
          <h1 ref="titleEl" class="bold notification">{{ currentNotification.title }}</h1>
        </div>
        <h3 ref="notificationJapanese" class="regular"> ノティフィケーション </h3>
        <h2 ref="textEl" class="medium anime">{{ currentNotification.text }}</h2>
      </div>
    </div>
  </div>
</template>

<script>
import gsap from 'gsap';
import { IS_MOBILE } from '../config/env.js';
import { NOTIFICATION_TYPE } from '../config/constants.js';
import { getCompletedQuests, TOTAL_QUEST_COUNT } from '../data/quests.js';
import { audioManager } from '../audio/AudioEngine.js';
import { TextGlitch2D } from '../ui/TextGlitch2D.js';
import { animateLinesIn } from '../ui/SplitTextAnimator.js';

const HOLD_DURATION_SECONDS = 3.3;
const QUEST_ICON_PATH = `${import.meta.env.BASE_URL}front/quest4.svg`;
const AUDIO_ICON_PATH = `${import.meta.env.BASE_URL}front/audio.svg`;

export default {
  name: 'NotificationToast',
  emits: ['done', 'destroy'],
  data() {
    return {
      isMobile: IS_MOBILE,
      questIconSrc: QUEST_ICON_PATH,
      audioIconSrc: AUDIO_ICON_PATH,
      notificationQueue: [],
      isProcessing: false,
      transitionning: false,
      isVisible: false,
      currentNotification: {
        title: '',
        text: '',
        type: NOTIFICATION_TYPE.QUEST,
      },
      textGlitch: null,
      textGlitch2: null,
      animateDestroy: null,
    };
  },
  computed: {
    isShowing() {
      return this.transitionning || this.isProcessing;
    },
    isQuest() {
      return this.currentNotification.type === NOTIFICATION_TYPE.QUEST;
    },
    isMusic() {
      return this.currentNotification.type === NOTIFICATION_TYPE.MUSIC;
    },
    isLandscape() {
      return this.$store.state.isLandscape && IS_MOBILE;
    },
  },
  mounted() {
    window.notif = (payload) => {
      this.show({
        title: payload.title,
        text: payload.text,
        type: payload.type,
      });
    };
  },
  beforeUnmount() {
    this.destroy();
  },
  methods: {
    async show(opts = { title: 'now playing', text: 'Slugabed' }) {
      return new Promise((resolve) => {
        this.notificationQueue.push({ opts, resolve });
        if (!this.isProcessing) {
          this.processQueue();
        }
      });
    },
    async processQueue() {
      if (this.notificationQueue.length === 0) {
        this.isProcessing = false;
        return;
      }
      this.isProcessing = true;
      const { opts, resolve } = this.notificationQueue.shift();
      try {
        await this.displayNotification(opts);
        resolve();
      } catch {
        resolve();
      }
      this.processQueue();
    },
    displayNotification(payload) {
      return new Promise((resolve) => {
        if (this.animateDestroy) {
          this.animateDestroy._force();
          this.animateDestroy = null;
        }
        if (this.textGlitch) {
          this.textGlitch.destroy();
          this.textGlitch = null;
        }
        if (this.textGlitch2) {
          this.textGlitch2.destroy();
          this.textGlitch2 = null;
        }

        audioManager.sound.play('notification', { volume: 0.4 }).catch(() => {});
        this.transitionning = true;

        let defaultTitle = '';
        if (payload.type === NOTIFICATION_TYPE.MUSIC) {
          defaultTitle = 'Now playing...';
        } else if (payload.type === NOTIFICATION_TYPE.QUEST) {
          const completed = getCompletedQuests().length;
          defaultTitle = `Quest completed ${completed}/${TOTAL_QUEST_COUNT}`;
        }

        this.currentNotification = {
          title: payload.title || defaultTitle,
          text: payload.text || 'No text provided',
          type: payload.type || NOTIFICATION_TYPE.QUEST,
        };
        this.isVisible = true;

        this.$nextTick(() => {
          const el = this.$refs.notificationEl;
          if (!el) {
            this.transitionning = false;
            resolve();
            return;
          }

          gsap.set(el, { y: -10, opacity: 0 });
          if (this.$refs.titleEl) {
            this.textGlitch = new TextGlitch2D(this.$refs.titleEl, {
              speed: 0.1,
              glitchAmount: 0.2,
              glitchDuration: 0.5,
            });
            this.textGlitch.start(0.5);
          }
          if (this.$refs.notificationJapanese) {
            this.textGlitch2 = new TextGlitch2D(this.$refs.notificationJapanese, {
              speed: 0.1,
              glitchAmount: 0.2,
              glitchDuration: 0.5,
            });
            this.textGlitch2.start(0.5);
          }

          this.$nextTick(async () => {
            const animeEls = this.$el.querySelectorAll('.anime');
            this.animateDestroy = await animateLinesIn(animeEls, 1, 0.5);
          });

          gsap.to(el, {
            duration: 1,
            opacity: 1,
            ease: 'power2.inOut',
            y: 0,
            onUpdate: () => {
              el.style.opacity = String(Math.random() * parseFloat(el.style.opacity || '1'));
            },
            onComplete: () => {
              el.style.opacity = '1';
              gsap.delayedCall(HOLD_DURATION_SECONDS, () => {
                gsap.to(el, {
                  duration: 1,
                  opacity: 0,
                  ease: 'power2.inOut',
                  y: 10,
                  onComplete: () => {
                    this.isVisible = false;
                    this.$emit('done');
                    this.transitionning = false;
                    resolve();
                  },
                });
              });
            },
          });
        });
      });
    },
    destroy() {
      this.notificationQueue = [];
      this.isProcessing = false;
      if (this.textGlitch) {
        this.textGlitch.destroy();
        this.textGlitch = null;
      }
      if (this.textGlitch2) {
        this.textGlitch2.destroy();
        this.textGlitch2 = null;
      }
      if (this.animateDestroy) {
        this.animateDestroy._force();
        this.animateDestroy = null;
      }
      const el = this.$refs.notificationEl;
      if (el) {
        gsap.killTweensOf(el);
        this.isVisible = false;
        this.$emit('destroy');
      }
    },
  },
};
</script>

<style scoped>
.notification-wrapper {
  border-radius: 5px;
  position: fixed;
  top: 50px;
  right: 50px;
  width: 250px;
  height: 70px;
  background-color: #ff00001a;
  border: 1px solid #ff0033;
  padding: 4px;
  z-index: 1002;
}

.mobile.notification-wrapper {
  top: 20px;
  right: 20px;
  margin-top: 50px;
  transform: scale(0.6);
  transform-origin: top right;
}

.mobile.landscape.notification-wrapper {
  top: 20px;
  right: 20px;
  margin-top: 0;
}

.image-container {
  height: 70px;
  width: 70px;
  background-color: #f03;
  border-radius: 5px;
  display: inline-block;
  vertical-align: middle;
  position: relative;
}

.image-container img {
  width: 50%;
  height: 50%;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  border-radius: 5px;
}

.image-container .imgquest {
  width: 100% !important;
  height: 100% !important;
}

.content-container {
  display: inline-block;
  vertical-align: middle;
  margin-left: 10px;
  width: 170px;
  height: 100%;
}

.notification {
  width: 100%;
}

.title-notification-container {
  margin-bottom: 2px;
  background-color: #f03;
  vertical-align: top;
  padding: 3px;
  border-radius: 5px;
  width: 140px;
  overflow: hidden;
}

h1 {
  font-size: 12px;
  line-height: 14px;
  margin-left: 4px;
  text-transform: uppercase;
  color: #000;
}

h2 {
  text-transform: uppercase;
  font-size: 14px;
  line-height: 14px;
}

h3 {
  margin-top: 3px;
  margin-bottom: 5px;
  font-size: 8px;
  line-height: 8px;
}
</style>
