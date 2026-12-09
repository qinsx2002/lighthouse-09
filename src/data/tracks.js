import { completeQuest, QuestId } from './quests.js';

export const MUSIC_TRACKS = [
  {
    name: 'slubaged',
    url: '/sound/slugabedsky.mp3',
    text: 'Slugabed - Mountain come out of the sky',
  },
  {
    name: 'ninjastarz',
    url: '/sound/ninjastarz.mp3',
    text: 'Dibiase - Ninja Starz',
  },
  {
    name: 'metroid',
    url: '/sound/metroid.mp3',
    text: 'Dibiase - Metroid Elaquent Remix',
  },
  {
    name: 'masteredsystem',
    url: '/sound/masteredsystem.mp3',
    text: 'Elaquent - Mastered System',
  },
];

export const SECRET_TRACK = {
  name: 'secret',
  url: '/sound/squarepusher.mp3',
  text: 'Squarepusher - Secret Track',
};

export const SFX_SOUNDS = {
  hi: '/sound/hi.mp3',
  hover: '/sound/hover.mp3',
  jump: '/sound/jump.mp3',
  notification: '/sound/notification.mp3',
  text: '/sound/text.mp3',
};

let currentIndex = 0;

export const playlist = {
  get currentTrack() {
    return MUSIC_TRACKS[currentIndex];
  },
  get index() {
    return currentIndex;
  },
  nextTrack() {
    currentIndex++;
    if (currentIndex >= MUSIC_TRACKS.length) {
      currentIndex = 0;
      completeQuest(QuestId.ALL_TRACKS);
    }
    return MUSIC_TRACKS[currentIndex];
  },
};
