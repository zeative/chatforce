import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';

import { tell } from '@/ask';
import type { Src } from '@/data';

// Android shares files, not addresses: a photo on the server is fetched with the session first, then handed over.
export async function sharePhoto(src: Src | null, text: string) {
  if (!src) return void Share.share({ message: text || 'Photo' });
  try {
    if (typeof src === 'string') return await Sharing.shareAsync(src);
    const file = new File(Paths.cache, 'photo.jpg');
    if (file.exists) file.delete();
    const got = await File.downloadFileAsync(src.uri, file, { headers: src.headers });
    await Sharing.shareAsync(got.uri, { mimeType: 'image/jpeg' });
  } catch (e) {
    tell("The photo can't be shared", e instanceof Error ? e.message : undefined);
  }
}
