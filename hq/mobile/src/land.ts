import { router } from 'expo-router';

// Into the app, or out to the sign-in page, with nothing left behind to go back to.
export function land(at: '/' | '/signin') {
  if (router.canDismiss()) router.dismissAll();
  router.replace(at);
}
