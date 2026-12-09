<template>
  <router-view v-if="isLoadingDone" v-slot="{ Component }">
    <transition
      :css="false"
      appear
      mode="out-in"
      @enter="onEnter"
      @leave="onLeave"
    >
      <component :is="Component" />
    </transition>
  </router-view>
  <NotificationToast ref="notificationComponent" />
  <GlobalHud />
  <TopLeftEncart v-if="isTopLeftEncartVisible" />
  <TopMenuView v-if="isTutorialCompleted" />
</template>

<script>
import { IS_MOBILE } from './config/env.js';
import { AppState } from './config/states.js';
import { eventBus, Events } from './config/events.js';
import { engineBridge } from './engine/EngineBridge.js';
import GlobalHud from './components/GlobalHud.vue';
import TopMenuView from './components/TopMenuView.vue';
import TopLeftEncart from './components/TopLeftEncart.vue';
import NotificationToast from './components/NotificationToast.vue';

const ROUTE_STATE_MAP = {
  home: AppState.IDLE,
  about: AppState.ABOUT,
  works: AppState.WORKS,
  infos: AppState.INFO,
};

export default {
  name: 'App',
  components: {
    GlobalHud,
    TopMenuView,
    TopLeftEncart,
    NotificationToast,
  },
  computed: {
    currentRoute() {
      return this.$route.name;
    },
    isFirstClick() {
      return this.$store.state.isFirstClick;
    },
    isTopLeftEncartVisible() {
      const state = this.$store.state.currentState;
      return (
        this.$store.state.tutorialCompleted &&
        this.$store.state.isLoadingDone &&
        (state === AppState.IDLE ||
          state === AppState.WORKS ||
          (state === AppState.INFO && IS_MOBILE !== true))
      );
    },
    isTutorialCompleted() {
      return this.$store.state.tutorialCompleted && this.$store.state.isLoadingDone;
    },
    isLoadingDone() {
      return this.$store.state.isLoadingDone;
    },
  },
  watch: {
    currentRoute(nextRoute) {
      const nextState = ROUTE_STATE_MAP[nextRoute];
      if (!nextState) return;
      this.$store.commit('setCurrentState', nextState);
      engineBridge.setState(nextState);
    },
  },
  async mounted() {
    this._stopScreenTracking = await this.$store.dispatch('initScreenSizeTracking');
    this._onNotification = (payload) => {
      if (this.$refs.notificationComponent) {
        this.$refs.notificationComponent.show(payload);
      }
    };
    eventBus.on(Events.NOTIFICATION, this._onNotification);
  },
  unmounted() {
    if (typeof this._stopScreenTracking === 'function') {
      this._stopScreenTracking();
    }
    eventBus.off(Events.NOTIFICATION, this._onNotification);
  },
  methods: {
    onEnter(_el, done) {
      setTimeout(done, 10);
    },
    onLeave(_el, done) {
      setTimeout(done, 10);
    },
  },
};
</script>

<style scoped>
.overlay {
  position: fixed;
  bottom: 0;
  left: 0;
  top: 0;
  width: 100vw;
  height: 0;
  z-index: 20;
}
</style>
