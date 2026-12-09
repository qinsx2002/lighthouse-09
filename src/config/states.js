export const AppState = Object.freeze({
  VOID: 'VOID',
  IDLE: 'IDLE',
  WORKS: 'WORKS',
  INFO: 'INFO',
  ABOUT: 'ABOUT',
});

export const appState = {
  previous: null,
  current: AppState.VOID,
};

export function setAppState(nextState) {
  appState.previous = appState.current;
  appState.current = nextState;
}
