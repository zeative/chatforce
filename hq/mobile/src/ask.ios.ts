import { ActionSheetIOS, Alert } from 'react-native';

import type { Anchor, Choice, Question } from '@/ask';
import { C } from '@/theme';

// iOS brings its own alerts and action sheets.
export const tell = (title: string, text?: string) => Alert.alert(title, text);

export function confirm({ title, text, ok, cancel = 'Cancel', danger }: Question): Promise<boolean> {
  return new Promise((res) =>
    Alert.alert(title, text, [
      { text: cancel, style: 'cancel', onPress: () => res(false) },
      { text: ok, style: danger ? 'destructive' : 'default', onPress: () => res(true) },
    ]),
  );
}

export function choose(title: string, items: Choice[], _from?: Anchor): Promise<number | null> {
  const danger = items.findIndex((a) => a.danger);
  return new Promise((res) =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: [...items.map((a) => a.label), 'Cancel'], cancelButtonIndex: items.length, destructiveButtonIndex: danger >= 0 ? danger : undefined, userInterfaceStyle: 'dark', tintColor: C.text },
      (i) => res(i < items.length ? i : null),
    ),
  );
}

export const toast = (text: string) => Alert.alert(text);
