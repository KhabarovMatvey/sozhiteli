import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

function subscribe(listener: () => void) {
  const subscription = AppState.addEventListener('change', listener);
  return () => subscription.remove();
}

export function useAppActive() {
  return useSyncExternalStore(
    subscribe,
    () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
    () => false,
  );
}
