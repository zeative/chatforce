import { router } from 'expo-router';

// Home, with nothing left behind to go back to.
export function land() {
  if (router.canDismiss()) router.dismissAll();
  router.replace('/');
}
