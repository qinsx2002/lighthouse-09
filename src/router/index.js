import { createRouter, createWebHistory } from 'vue-router';
import { IS_EDITOR_MODE } from '../config/env.js';
import { eventBus, Events } from '../config/events.js';
import { completeQuest, QuestId } from '../data/quests.js';
import { store } from '../store/index.js';
import HomeView from '../views/HomeView.vue';

const WorksView = () => import('../views/WorksView.vue');
const AboutView = () => import('../views/AboutView.vue');
const TutorialView = () => import('../views/TutorialView.vue');

const visitedSections = {
  works: false,
  about: false,
  home: false,
};

function checkAllSectionsVisited() {
  if (visitedSections.home && visitedSections.works && visitedSections.about) {
    completeQuest(QuestId.VISIT_ALL_SECTIONS);
  }
}

let tutorialListenerBound = false;

const routes = [
  {
    path: '/:catchAll(.*)',
    redirect: '/',
  },
  {
    name: 'home',
    path: '/',
    component: HomeView,
    beforeEnter(to, from) {
      if (to.fullPath === from.fullPath && from.name) return true;
      if (IS_EDITOR_MODE === false && store.state.tutorialCompleted !== true) {
        return { path: '/tutorial', query: to.query };
      }
      visitedSections.home = true;
      checkAllSectionsVisited();
      return true;
    },
  },
  {
    name: 'works',
    path: '/works/',
    component: WorksView,
    beforeEnter(to, from) {
      if (to.fullPath === from.fullPath && from.name) return true;
      if (from.name == null) {
        return { path: '/', query: to.query };
      }
      visitedSections.works = true;
      checkAllSectionsVisited();
      return true;
    },
  },
  {
    name: 'infos',
    path: '/works/:mode?',
    component: WorksView,
    beforeEnter(to, from) {
      if (from.name == null) {
        return { path: '/', query: to.query };
      }
      return true;
    },
  },
  {
    name: 'about',
    path: '/about/',
    component: AboutView,
    beforeEnter(to, from) {
      if (to.fullPath === from.fullPath && from.name) return true;
      if (from.name == null) {
        return { path: '/', query: to.query };
      }
      visitedSections.about = true;
      checkAllSectionsVisited();
      return true;
    },
  },
  {
    name: 'tutorial',
    path: '/tutorial/',
    component: TutorialView,
    beforeEnter(to, from) {
      if (to.fullPath === from.fullPath && from.name) return true;
      if (store.state.tutorialCompleted === true) {
        return { path: '/', query: to.query };
      }
      if (!tutorialListenerBound) {
        tutorialListenerBound = true;
        eventBus.once(Events.TUTORIAL_COMPLETED, (completed) => {
          tutorialListenerBound = false;
          store.commit('setTutorialCompleted', completed);
          router.push(`/${window.location.search}`);
        });
      }
      return true;
    },
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});
