import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Handle } from '@/components/handle';
import { SheetRow } from '@/components/sheet';
import { Icon, Press, T, tap } from '@/components/ui';
import { current } from '@/hq/client';
import { dayOf } from '@/hq/map';
import { speakCloud } from '@/hq/settings';
import type { IconName } from '@/icons';
import { android } from '@/platform';
import { failed, personOf, useStore } from '@/store';
import { C } from '@/theme';

// The same message on the web: its conversation's address plus its id.
function linkOf(server: string, thread: string, id: string) {
  const conv = thread === 'commands' ? '#/commands' : thread === 'team-activity' ? '#/home/activity' : thread.startsWith('dm:') ? `#/dm/${thread.slice(3)}` : `#/p/${thread}/chat`;
  return `${current()?.base ?? `https://${server}`}/${conv}/${id}`;
}

const FACES = ['❤️', '😂', '🎉', '🙏', '💯', '🚀', '🤔', '😮', '👎', '❌'];
// iOS writes its menus in Title Case, Android in plain sentences.
const sentence = (s: string) => s.replace(/ ([A-Z])(?=[a-z])/g, (x) => x.toLowerCase());

// The web's message menu as a bottom sheet: whose message and when, quick reactions, then actions.
export default function MessageSheet() {
  const { thread, id } = useLocalSearchParams<{ thread: string; id: string }>();
  const insets = useSafeAreaInsets();
  const [more, setMore] = useState(false);
  const { messages, react, pin, pins, unpin, setReply, markUnread, world } = useStore();
  const m = (messages[thread] ?? []).find((x) => x.id === id);
  if (!m) return null;
  const pinned = (pins[thread] ?? []).some((p) => p.id === m.id);
  const link = linkOf(world.server, thread, m.id);
  const closed = world.live && world.channels[thread]?.kind === 'project' && world.channels[thread].status !== 'active';
  const done = () => router.back();
  // With ElevenLabs or OpenAI picked in Settings → Voice, the author speaks in their own voice.
  const speakIt = () => {
    if (!world.live || world.voice.speak === 'device') return Speech.speak(m.text);
    speakCloud(m.text, m.author, `${thread}:${m.id}`).catch((e) => {
      failed(e);
      Speech.speak(m.text);
    });
  };

  const items: { icon: IconName; label: string; run: () => void; red?: boolean }[] = [
    ...(closed ? [] : [{ icon: 'reply' as const, label: 'Reply', run: () => { setReply(thread, m.id); done(); } }]),
    { icon: 'forward', label: 'Forward', run: () => { done(); Share.share({ message: m.text }); } },
    { icon: 'copy', label: 'Copy Text', run: () => { Clipboard.setStringAsync(m.text); done(); } },
    { icon: pinned ? 'unpin' : 'pin', label: pinned ? 'Unpin Message' : 'Pin Message', run: () => { if (pinned) unpin(thread, m.id); else pin(thread, m); done(); } },
    { icon: 'markUnread', label: 'Mark Unread', run: () => { markUnread(thread); done(); } },
    { icon: 'link', label: 'Copy Message Link', run: () => { Clipboard.setStringAsync(link); done(); } },
    { icon: 'speak', label: 'Speak Message', run: () => { speakIt(); done(); } },
    { icon: 'hash', label: 'Copy Message ID', run: () => { Clipboard.setStringAsync(m.id); done(); } },
    // Only on what an agent wrote: Google Play asks for a way to report an AI's answer from inside the app.
    ...(world.people[m.author] && !world.people[m.author].owner && !m.system ? [{ icon: 'report' as const, label: 'Report Message', red: true, run: () => router.replace({ pathname: '/report', params: { thread, id: m.id } }) }] : []),
  ];
  const quick = ['👍', '✅', '🔥', '👀'];
  // Times stay out of the conversation; this is where to look them up.
  const about = <T size={13} lh={18} color={C.muted} style={{ textAlign: 'center' }}>{[m.name ?? personOf(m.author).name, m.at ? `${dayOf(m.at)} at ${m.time}` : m.time].join(' · ')}</T>;
  if (android)
    return (
      <ScrollView nestedScrollEnabled style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: insets.bottom + 8 }}>
        <Handle />
        <View style={{ paddingBottom: 14 }}>{about}</View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 }}>
          {quick.map((e) => (
            <Press key={e} style={st.face} onPress={() => { react(thread, m.id, e); done(); }} accessibilityRole="button" accessibilityLabel={`React with ${e}`}>
              <Text allowFontScaling={false} style={{ fontSize: 25 }}>{e}</Text>
            </Press>
          ))}
          <Press style={st.face} onPress={() => setMore(!more)} accessibilityRole="button" accessibilityLabel="More reactions" accessibilityState={{ expanded: more }}>
            <Icon name="smile" size={24} color={more ? C.accent : C.sub} />
          </Press>
        </View>
        {more ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
            {FACES.map((e) => (
              <Press key={e} style={st.face} onPress={() => { react(thread, m.id, e); done(); }} accessibilityRole="button" accessibilityLabel={`React with ${e}`}>
                <Text allowFontScaling={false} style={{ fontSize: 25 }}>{e}</Text>
              </Press>
            ))}
          </View>
        ) : null}
        {items.map((it) => (
          <SheetRow key={it.label} icon={it.icon} label={sentence(it.label)} danger={it.red} onPress={it.run} />
        ))}
      </ScrollView>
    );
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 28, paddingBottom: 40 }}>
      {about}
      <View style={{ flexDirection: 'row', gap: 10, marginVertical: 14 }}>
        {quick.map((e) => (
          <Press key={e} style={st.quick} onPress={() => { tap(); react(thread, m.id, e); done(); }}>
            <Text style={{ fontSize: 26 }}>{e}</Text>
          </Press>
        ))}
        <Press style={st.quick} onPress={done} accessibilityLabel="More reactions">
          <Icon name="smile" size={24} color={C.icon} />
        </Press>
      </View>
      <View style={st.group}>
        {items.map((it, i) => (
          <Press
            key={it.label}
            onPress={() => { tap(); it.run(); }}
            style={[st.item, i > 0 && st.rule]} down={C.sel}>
            <T w="medium" size={16} lh={21} color={it.red ? C.red : C.text} style={{ flex: 1 }}>{it.label}</T>
            <Icon name={it.icon} size={19} color={C.icon} />
          </Press>
        ))}
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  face: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.sel, alignItems: 'center', justifyContent: 'center' },
  quick: { flex: 1, height: 54, borderRadius: 27, backgroundColor: C.base, alignItems: 'center', justifyContent: 'center' },
  group: { borderRadius: 14, backgroundColor: C.base, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 16 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
});
