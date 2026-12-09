<template>
  <div id="works-container">
    <div id="works">
      <div class="works-bottom-left-container">
        <TriangleIcon v-if="!isMobile" class="left" />
        <TriangleIcon v-if="!isMobile" class="right" />
        <TriangleIcon v-if="isMobile" class="top" />
        <TriangleIcon v-if="isMobile" class="bottom" />
        <h2 v-if="!isMobile" class="bold works-instruction">Nxt / Prev.</h2>
        <h2 v-if="isMobile" class="bold works-instruction">Swipe Up / Dwn.</h2>
        <div v-if="isInfosPage && !isMobile" class="escape-container">
          <div class="square-container">
            <h1 class="esc bold"> ESC </h1>
          </div>
        </div>
        <h2 v-if="isInfosPage && !isMobile" class="esc-tex bold"> Close </h2>
      </div>
      <div ref="bottomContainer" class="works-bottom-container">
        <div
          class="bar-container"
          :class="{ 'small-screen': isSmallScreen, 'mobile-screen': isMobile }"
        >
          <div
            v-for="item in visibleItems"
            :key="`${item.originalIndex}-${isMobile ? 'mobile' : isSmallScreen ? 'small' : 'desktop'}`"
            class="bar-wrapper"
            :class="{
              selected: item.originalIndex === currentIndex,
              'mobile-no-interaction': isMobile,
            }"
            @mouseover="!isMobile && onMouseOver()"
            @click="!isMobile && onClick($event, item.originalIndex)"
          >
            <div class="bar-content">
              <h3>
                <span class="regular">{{ item.originalIndex + 1 }}. </span>
                {{ item.short }}
              </h3>
            </div>
          </div>
        </div>
      </div>
    </div>
    <WorkInfosModal v-if="isInfosPage" :item="items[currentIndex]" />
  </div>
</template>

<script>
import worksData from '../data/works.json';
import { completeQuest, QuestId } from '../data/quests.js';
import { IS_MOBILE } from '../config/env.js';
import { eventBus, Events } from '../config/events.js';
import { engineBridge } from '../engine/EngineBridge.js';
import TriangleIcon from '../components/TriangleIcon.vue';
import WorkInfosModal from '../components/WorkInfosModal.vue';

const visitedWorks = {};

function checkAllWorksVisited() {
  let visitedCount = 0;
  for (let i = 0; i < worksData.length; i++) {
    if (visitedWorks[worksData[i].short] === true) {
      visitedCount++;
    }
  }
  if (visitedCount === worksData.length) {
    completeQuest(QuestId.VISIT_ALL_WORKS);
  }
}

export default {
  name: 'WorksView',
  components: {
    TriangleIcon,
    WorkInfosModal,
  },
  data() {
    return {
      items: worksData,
      currentIndex: this.$store.state.workCurrentIndex || 0,
      visibleRange: 2,
      isMobile: IS_MOBILE,
    };
  },
  computed: {
    isSmallScreen() {
      return this.$store.state.isSmallScreen;
    },
    isInfosPage() {
      return this.$route.name === 'infos';
    },
    visibleItems() {
      if (this.isMobile) {
        const current = this.items[this.currentIndex];
        return current ? [{ ...current, originalIndex: this.currentIndex }] : [];
      }
      if (this.isSmallScreen) {
        const start = Math.max(0, this.currentIndex - this.visibleRange);
        const end = Math.min(this.items.length, this.currentIndex + this.visibleRange + 1);
        return this.items.slice(start, end).map((item, idx) => ({
          ...item,
          originalIndex: start + idx,
        }));
      }
      return this.items.map((item, originalIndex) => ({
        ...item,
        originalIndex,
      }));
    },
  },
  watch: {
    '$store.state.isSmallScreen'() {
      this.$nextTick(() => this.syncBarSelection());
    },
    currentIndex() {
      if (this.isSmallScreen && !this.isMobile) {
        this.$nextTick(() => this.syncBarSelection());
      }
    },
  },
  mounted() {
    this.syncBarSelection();
    if (worksData[0]) {
      visitedWorks[worksData[0].short] = true;
    }

    this.videoTransitionEvent = (work) => {
      if (!work) return;
      const idx = this.items.findIndex((item) => item.short === work.short);
      if (idx === -1) return;
      visitedWorks[worksData[idx].short] = true;
      this.$store.commit('setWorkCurrentIndex', idx);
      eventBus.emit(Events.HOVER);
      checkAllWorksVisited();
      this.currentIndex = idx;
      this.$nextTick(() => this.syncBarSelection());
    };

    this.videoInfosEvent = () => {
      this.$router.push(`/works/infos${window.location.search}`);
    };

    engineBridge.on('videoTransition', this.videoTransitionEvent);
    engineBridge.on('videoInfos', this.videoInfosEvent);
  },
  unmounted() {
    engineBridge.off('videoTransition', this.videoTransitionEvent);
    engineBridge.off('videoInfos', this.videoInfosEvent);
  },
  methods: {
    onMouseOver() {
      if (!this.isMobile) {
        eventBus.emit(Events.HOVER);
      }
    },
    syncBarSelection() {
      const container = this.$refs.bottomContainer;
      if (!container) return;
      this.bars = container.querySelectorAll('.bar-wrapper');
      if (!this.bars || this.bars.length === 0) return;
      this.bars.forEach((bar) => bar.classList.remove('selected'));
      const visibleIdx = this.visibleItems.findIndex(
        (item) => item.originalIndex === this.currentIndex
      );
      if (visibleIdx !== -1 && this.bars[visibleIdx]) {
        this.bars[visibleIdx].classList.add('selected');
      }
    },
    onClick(_event, originalIndex) {
      if (this.isMobile) return;
      this.currentIndex = originalIndex;
      this.$store.commit('setWorkCurrentIndex', originalIndex);
      engineBridge.setCurrentWork(worksData[originalIndex]);
      visitedWorks[worksData[originalIndex].short] = true;
      checkAllWorksVisited();
      this.$nextTick(() => this.syncBarSelection());
    },
  },
};
</script>

<style scoped>
#works-container {
  width: 100%;
  height: 100%;
  position: absolute;
  left: 0%;
  top: 0%;
  pointer-events: none;
}

#works {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 30px;
  width: 100%;
  margin-bottom: 25px;
  display: flex;
  align-items: center;
  pointer-events: initial;
}

.left-tutorial {
  margin-top: 50px;
  display: block;
  width: 100%;
  pointer-events: none;
}

.square-container {
  background-color: #f03;
  width: 70px;
  border-radius: 5px;
}

.escape-container {
  display: inline-block;
  vertical-align: bottom;
  margin-left: 20px;
}

.esc {
  font-size: 10px;
  font-weight: 700;
  line-height: 10px;
  letter-spacing: 0.2px;
  word-wrap: break-word;
  color: #000;
  padding: 5px;
  display: inline-block;
}

.esc-tex {
  margin-left: 10px;
  display: inline-block;
  vertical-align: middle;
}

.top {
  margin-left: 0;
  margin-bottom: 0;
}

.bottom {
  margin-left: 5px;
  margin-top: 0;
}

.works-bottom-left-container {
  margin-left: 50px;
  z-index: 50;
}

.mobile .works-bottom-left-container {
  margin-left: 20px;
}

.mobile #works {
  margin-bottom: 20px;
}

.works-bottom-container {
  left: 50%;
  translate: -50% 0;
  position: absolute;
  z-index: 30;
}

.mobile .works-instruction {
  font-size: 8px;
}

h2 {
  margin-left: 10px;
  display: inline-block;
  font-size: 12px;
  font-weight: 400;
  word-wrap: break-word;
}

.bar-container {
  vertical-align: bottom;
  display: inline-block;
  height: 30px;
}

.bar-container.small-screen {
  transition: all 0.3s ease;
}

.bar-container.small-screen::before,
.bar-container.small-screen::after {
  content: '';
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 10px;
  height: 2px;
  background-color: #f03;
  opacity: 0.3;
}

.bar-container.small-screen::before {
  left: -15px;
}

.bar-container.small-screen::after {
  right: -15px;
}

.bar-container.mobile-screen .bar-wrapper {
  display: block;
  margin: 0 auto;
  text-align: center;
  padding: 0;
}

.bar-container.mobile-screen .bar-wrapper .bar-content {
  width: 150px;
  opacity: 1 !important;
}

.bar-container.mobile-screen .bar-wrapper h3 {
  text-align: center;
  margin-left: 0;
}

.bar-container.mobile-screen .bar-wrapper:hover .bar-content {
  width: 150px !important;
  background-color: #f03 !important;
}

.bar-container.mobile-screen::before,
.bar-container.mobile-screen::after {
  display: none !important;
}

.bar-wrapper {
  display: inline-block;
  padding: 0 7px;
  height: 30px;
  cursor: pointer;
  margin-left: 1px;
  margin-right: 1px;
}

.bar-wrapper.mobile-no-interaction {
  cursor: default;
  pointer-events: none;
}

.bar-wrapper .bar-content {
  overflow: hidden;
  opacity: 0.6;
  height: 100%;
  width: 5px;
  background-color: #f03;
  border-radius: 5px;
  transition: width 0.2s;
  margin: 0 auto;
  pointer-events: none;
}

.bar-wrapper:hover:not(.selected):not(.mobile-no-interaction) .bar-content {
  background-color: #ff003380;
  opacity: 1;
  width: 130px;
}

.bar-wrapper.selected .bar-content {
  width: 130px;
  opacity: 1;
}

h3 {
  color: #000;
  margin-left: 10px;
  line-height: 26px;
  pointer-events: none;
}

h3 span {
  color: #000;
  font-weight: 400;
}

.bar-content.mobile {
  width: 70px;
}

@media (max-width: 512px) {
  .bar-container.small-screen .bar-wrapper {
    padding: 0 4px;
    margin-left: 0;
    margin-right: 0;
  }

  .bar-container.small-screen .bar-wrapper .bar-content {
    width: 3px;
  }

  .bar-container.small-screen .bar-wrapper:hover .bar-content,
  .bar-container.small-screen .bar-wrapper.selected .bar-content {
    width: 100px;
  }

  .bar-container.small-screen h3 {
    font-size: 11px;
    margin-left: 6px;
  }
}
</style>
