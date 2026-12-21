import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import type { SFSymbol } from 'expo-symbols';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { Icon, T, tap } from '@/components/ui';
import { speakCloud } from '@/hq/settings';
import { failed, useStore } from '@/store';
import { C } from '@/theme';

// The same message on the web: its conversation's address plus its id.
function linkOf(server: string, thread: string, id: string) {
  const conv = thread === 'commands' ? '#/commands' : thread === 'team-activity' ? '#/hq/activity' : thread.startsWith('dm:') ? `#/dm/${thread.slice(3)}` : `#/p/${thread}/chat`;
  return `https://${server}/${conv}/${id}`;
}

// The web's message menu as a bottom sheet, like Discord on iPhone: quick reactions, then actions.
export default function MessageSheet() {
  const { thread, id } = useLocalSearchParams<{ thread: string; id: string }>();
  const { messages, react, pin, pins, unpin, setReply, markUnread, world } = useStore();
  const m = (messages[thread] ?? []).find((x) => x.id === id);
  if (!m) return null;
  const pinned = (pins[thread] ?? []).some((p) => p.id === m.id);
  const link = linkOf(world.server, thread, m.id);
  const closed = world.live && world.channels[thread]?.kind === 'project' && world.channels[thread].status !== 'active';
  const done = () => router.back();
  // With ElevenLabs or OpenAI picked in HQ Settings → Voice, the author speaks in their own voice.
  const speakIt = () => {
    if (!world.live || world.voice.speak === 'device') return Speech.speak(m.text);
    speakCloud(m.text, m.author, `${thread}:${m.id}`).catch((e) => {
      failed(e);
      Speech.speak(m.text);
    });
  };

  const items: { icon: SFSymbol; label: string; run: () => void; red?: boolean }[] = [
    ...(closed ? [] : [{ icon: 'arrowshape.turn.up.left' as const, label: 'Reply', run: () => { setReply(thread, m.id); done(); } }]),
    { icon: 'arrowshape.turn.up.right', label: 'Forward', run: () => { done(); Share.share({ message: m.text }); } },
    { icon: 'doc.on.doc', label: 'Copy Text', run: () => { Clipboard.setStringAsync(m.text); done(); } },
    { icon: pinned ? 'pin.slash' : 'pin', label: pinned ? 'Unpin Message' : 'Pin Message', run: () => { if (pinned) unpin(thread, m.id); else pin(thread, m); done(); } },
    { icon: 'envelope.badge', label: 'Mark Unread', run: () => { markUnread(thread); done(); } },
    { icon: 'link', label: 'Copy Message Link', run: () => { Clipboard.setStringAsync(link); done(); } },
    { icon: 'speaker.wave.2', label: 'Speak Message', run: () => { speakIt(); done(); } },
    { icon: 'number', label: 'Copy Message ID', run: () => { Clipboard.setStringAsync(m.id); done(); } },
  ];
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 28, paddingBottom: 40 }}>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
        {['👍', '✅', '🔥', '👀'].map((e) => (
          <Pressable key={e} style={st.quick} onPress={() => { tap(); react(thread, m.id, e); done(); }}>
            <Text style={{ fontSize: 26 }}>{e}</Text>
          </Pressable>
        ))}
        <Pressable style={st.quick} onPress={done} accessibilityLabel="More reactions">
          <Icon name="face.smiling" size={24} color={C.icon} />
        </Pressable>
      </View>
      <View style={st.group}>
        {items.map((it, i) => (
          <Pressable
            key={it.label}
            onPress={() => { tap(); it.run(); }}
            style={({ pressed }) => [st.item, i > 0 && st.rule, pressed && { backgroundColor: C.sel }]}>
            <T w="medium" size={16} lh={21} color={it.red ? C.redText : C.text} style={{ flex: 1 }}>{it.label}</T>
            <Icon name={it.icon} size={19} color={C.icon} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  quick: { flex: 1, height: 54, borderRadius: 27, backgroundColor: C.base, alignItems: 'center', justifyContent: 'center' },
  group: { borderRadius: 14, backgroundColor: C.base, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 16 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
});
