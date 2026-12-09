import { eventBus, Events } from '../config/events.js';
import { IS_DEBUG } from '../config/env.js';
import { NOTIFICATION_TYPE } from '../config/constants.js';

export const QuestId = Object.freeze({
  TUTORIAL: 'TUTORIAL',
  VISIT_ALL_SECTIONS: 'VISIT_ALL_SECTIONS',
  VISIT_ALL_WORKS: 'VISIT_ALL_WORKS',
  ALL_COLORS: 'ALL_COLORS',
  ALL_TRACKS: 'ALL_TRACKS',
  ALL_NPCS: 'ALL_NPCS',
});

export const QUEST_LABELS = {
  [QuestId.TUTORIAL]: 'Tutorial completed!',
  [QuestId.VISIT_ALL_SECTIONS]: 'Visit all sections!',
  [QuestId.VISIT_ALL_WORKS]: 'Visit all works!',
  [QuestId.ALL_COLORS]: 'All colors collected!',
  [QuestId.ALL_TRACKS]: 'All tracks requested!',
  [QuestId.ALL_NPCS]: 'All NPCs talked to!',
};

const STORAGE_KEY = 'smsy_quests';
const TOTAL_QUESTS = Object.keys(QuestId).length;

let completedCount = 0;

export function resetQuests() {
  localStorage.removeItem(STORAGE_KEY);
  completedCount = 0;
}

if (IS_DEBUG && typeof localStorage !== 'undefined') {
  resetQuests();
}

function syncCompletedCount() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  if (!saved) {
    completedCount = 0;
    return 0;
  }
  let count = 0;
  for (const key of Object.keys(saved)) {
    if (saved[key] === true) count++;
  }
  completedCount = count;
  return count;
}

export function completeQuest(questId) {
  let saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  if (!saved) saved = {};

  if (saved[questId] !== true) {
    saved[questId] = true;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    syncCompletedCount();

    eventBus.emit(Events.NOTIFICATION, {
      type: NOTIFICATION_TYPE.QUEST,
      text: QUEST_LABELS[questId],
    });
    eventBus.emit(Events.QUEST_COMPLETED, {
      quest: questId,
      completed: completedCount,
      total: TOTAL_QUESTS,
    });

    if (completedCount >= TOTAL_QUESTS) {
      eventBus.emit(Events.NOTIFICATION, {
        type: NOTIFICATION_TYPE.QUEST,
        text: 'All quests completed!',
      });
    }
  }
}

export function isQuestCompleted(questId) {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  return Boolean(saved && saved[questId] === true);
}

export function getCompletedQuests() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  if (!saved) return [];
  return Object.keys(saved).filter((key) => saved[key] === true);
}

export function getRemainingQuestCount() {
  syncCompletedCount();
  return TOTAL_QUESTS - completedCount;
}

export const TOTAL_QUEST_COUNT = TOTAL_QUESTS;
