import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Page, S } from '@/components/settings';
import { Press, tap } from '@/components/ui';
import { choiceOf } from '@/hq/forms';
import { C } from '@/theme';

const FACES = [
  '🎨', '🖥️', '⚙️', '🚀', '🧪', '🧭', '🎯', '📊', '📈', '💬', '📝', '📚', '🔎', '🔐', '🛡️', '🧰', '🔧', '🔨', '🧱', '🏗️', '🌐', '☁️', '📦', '📣', '🎧', '📷', '🎬', '🎵',
  '💡', '🧠', '🤖', '👾', '🦊', '🐝', '🦉', '🐙', '🐢', '🦄', '🌱', '🌿', '🌻', '🔥', '⚡', '⭐', '🌙', '🌈', '🏁', '🏆', '💼', '💰', '🧾', '📅', '⏰', '🗂️', '🎮', '🧩',
  '🔬', '🩺', '⚖️', '🌍', '✈️', '🍀', '☕', '🍕', '🙂', '😎', '🤓', '🧐', '🥷', '🧑‍🚀', '🧑‍🍳', '🧑‍🔧', '🧑‍🎨', '🧑‍💻', '🧑‍🔬', '🧑‍⚖️', '🧑‍🏫', '🧑‍🌾', '🕵️', '🧙',
];

export default function SettingsEmoji() {
  const { k } = useLocalSearchParams<{ k: string }>();
  const c = choiceOf(k);
  const faces = c?.value && !FACES.includes(c.value) ? [c.value, ...FACES] : FACES;
  return (
    <Page title={c?.title ?? 'Emoji'} toast={false} bottom={40}>
      <View style={s.grid}>
        {faces.map((e) => (
          <Press
            key={e}
            onPress={() => {
              tap();
              c?.pick(e);
              router.back();
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: e === c?.value }}
            accessibilityLabel={e}
            style={[s.cell, e === c?.value && { borderColor: C.accent }]}
            down={S.press}>
            <Text allowFontScaling={false} style={{ fontSize: 26, lineHeight: 34 }}>{e}</Text>
          </Press>
        ))}
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingTop: 4 },
  cell: { width: 52, height: 52, borderRadius: 16, borderCurve: 'continuous', borderWidth: 2, borderColor: 'transparent', backgroundColor: S.card, alignItems: 'center', justifyContent: 'center' },
});
