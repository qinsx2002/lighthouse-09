import { createStore } from 'vuex';
import { AppState } from '../config/states.js';
import { isQuestCompleted, QuestId } from '../data/quests.js';

const INITIAL_SMALL_SCREEN_BREAKPOINT = 768;
const RUNTIME_SMALL_SCREEN_BREAKPOINT = 1440;

function readInitialTutorialState() {
  try {
    return isQuestCompleted(QuestId.TUTORIAL) || false;
  } catch {
    return false;
  }
}

// 全局 Vuex 4 状态仓库
export const store = createStore({
  state() {
    return {
      tutorialCompleted: readInitialTutorialState(),
      currentState: AppState.VOID,
      isLoadingDone: false,
      isFirstClick: false,
      graphicsLoaded: false,
      isSmallScreen: window.innerWidth < INITIAL_SMALL_SCREEN_BREAKPOINT,
      isLandscape: window.innerWidth > window.innerHeight,
      workCurrentIndex: 0,
    };
  },

  getters: {
    currentState: (state) => state.currentState,
    isSmallScreen: (state) => state.isSmallScreen,
    isLandscape: (state) => state.isLandscape,
  },

  mutations: {
    setCurrentState(state, value) {
      state.currentState = value === null ? null : value;
    },
    setWorkCurrentIndex(state, value) {
      state.workCurrentIndex = value === null ? 0 : value;
    },
    setTutorialCompleted(state, value) {
      state.tutorialCompleted = Boolean(value);
    },
    setIsLoadingDone(state, value) {
      state.isLoadingDone = Boolean(value);
    },
    setIsFirstClick(state, value) {
      state.isFirstClick = Boolean(value);
    },
    setGraphicsLoaded(state, value) {
      state.graphicsLoaded = Boolean(value);
    },
    setIsSmallScreen(state, value) {
      state.isSmallScreen = Boolean(value);
    },
    setIsLandscape(state, value) {
      state.isLandscape = Boolean(value);
    },
  },

  actions: {
    initScreenSizeTracking({ commit }) {
      const updateLayoutFlags = () => {
        commit('setIsSmallScreen', window.innerWidth < RUNTIME_SMALL_SCREEN_BREAKPOINT);
        commit('setIsLandscape', window.innerWidth > window.innerHeight);
      };
      updateLayoutFlags();
      window.addEventListener('resize', updateLayoutFlags);
      return () => {
        window.removeEventListener('resize', updateLayoutFlags);
      };
    },
  },
});
