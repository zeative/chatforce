import { Share } from 'react-native';

import type { Src } from '@/data';

// A photo on the server needs the session to load, so a share hands over the words instead.
export async function sharePhoto(src: Src | null, text: string) {
  await Share.share(typeof src === 'string' ? { url: src } : { message: text || 'Photo' });
}
