import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Platform, ScrollView, StyleSheet, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputInstance } from 'react-native';
import { useKeyboardHandler, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeOut, interpolate, LinearTransition, useAnimatedStyle, useSharedValue, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { confirm } from '@/ask';
import { MessageRow } from '@/components/message';
import { Avatar, Icon, Press, Shimmer, T, tap } from '@/components/ui';
import type { Msg, PersonId } from '@/data';
import { ms } from '@/hq/map';
import { android } from '@/platform';
import { personOf, useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

type Props = {
  thread: string;
  list: Msg[];
  placeholder: string;
  onSend: (text: string, photos: string[], replyTo?: string) => void;
  needsMention?: boolean;
  mentions?: boolean;
  intro?: ReactNode;
  // Who is at work here: what they're doing and since when (ms), or how long ago it started (secs).
  working?: { who: PersonId; step: string; secs?: number; at?: number }[];
  // Why nobody can write here (a closed project, a member who can't chat), in place of the box.
  readOnly?: string;
  // A word above the box: the server can't be reached, or messages wait for the chat bridge.
  note?: string | null;
};

// Rows from the same person within this long read as one block, like the web (and Discord).
const GROUP_MS = 7 * 60_000;

export function Chat({ thread, list, placeholder, onSend, needsMention, mentions = true, intro, working, readOnly, note }: Props) {
  const ref = useRef<FlatList<Msg>>(null);
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const count = useRef(list.length);
  const atEnd = useRef(true);

  // Newest first, drawn upside down: the list opens on the latest message and stays pinned to it,
  // the way every chat app on iOS does it.
  const data = useMemo(() => [...list].reverse(), [list]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const { setReply } = useActions();
  const loading = useSel((s) => s.mode === 'live' && !s.messages[thread]);
  const re = useSel((s) => s.replyTo[thread]);
  const reMsg = re ? byId.get(re) : undefined;

  useEffect(() => {
    if (list.length > count.current && !atEnd.current) setUnseen((n) => n + list.length - count.current);
    count.current = list.length;
  }, [list.length]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    atEnd.current = y < 80;
    setAway(y > 320);
    if (y < 80) setUnseen(0);
  };
  const toEnd = () => ref.current?.scrollToOffset({ offset: 0, animated: true });

  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <AboveKeyboard>
        <FlatList
          ref={ref}
          data={data}
          inverted
          keyExtractor={(m) => m.id}
          renderItem={({ item: m, index }) => {
            const prev = data[index + 1];
            const near = !m.at || !prev?.at || ms(m.at) - ms(prev.at) < GROUP_MS;
            const compact = !!prev && prev.author === m.author && near && !m.day && !m.isNew && !m.replyTo && !m.quote && !m.system && !prev.system && !prev.thinking && !m.thinking && prev.where === m.where && prev.name === m.name;
            return <MessageRow m={m} thread={thread} compact={compact} replyOf={m.replyTo ? byId.get(m.replyTo) : undefined} />;
          }}
          ListFooterComponent={loading ? <ActivityIndicator color={C.muted} style={{ marginVertical: 24 }} /> : <>{intro}</>}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          scrollEventThrottle={32}
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          contentContainerStyle={{ paddingTop: 10 }}
        />
        {away ? (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}>
            <Press
              onPress={() => {
                tap();
                setUnseen(0);
                toEnd();
              }}
              style={st.jump}>
              <T w="medium" size={14} lh={18} color={unseen ? C.accentText : C.sub}>
                {unseen ? `${unseen} new message${unseen > 1 ? 's' : ''}` : "You're viewing older messages"}
              </T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <T w="semibold" size={14} lh={18} color={C.text}>Jump to present</T>
                <Icon name="toEnd" size={android ? 18 : 13} color={C.text} weight="semibold" />
              </View>
            </Press>
          </Animated.View>
        ) : null}
        {working?.length && !reMsg ? <Working list={working} /> : null}
        {note ? (
          <View style={st.note}>
            <Icon name="warning" size={android ? 16 : 12} color={C.amber} />
            <T size={13} lh={android ? 18 : 17} color={C.muted} style={{ flex: 1 }}>{note}</T>
          </View>
        ) : null}
        {reMsg ? (
          <Animated.View entering={FadeIn.duration(140)} style={st.replyBar}>
            <Icon name="replied" size={android ? 18 : 12} color={C.muted} />
            <T size={14} lh={18} color={C.muted} style={{ flex: 1 }} numberOfLines={1}>
              {'Replying to '}
              <T w="semibold" size={14} lh={18} color={C.text}>{reMsg.name ?? personOf(reMsg.author).name}</T>
            </T>
            <Press round hitSlop={10} onPress={() => { tap(); setReply(thread, undefined); }} accessibilityRole="button" accessibilityLabel="Cancel reply">
              <Icon name={android ? 'close' : 'clear'} size={android ? 20 : 18} color={C.muted} />
            </Press>
          </Animated.View>
        ) : null}
        {readOnly ? (
          <ReadOnly text={readOnly} />
        ) : (
        <Composer
          focusKey={re}
          placeholder={placeholder}
          mentions={mentions}
          onSend={(text, photos, clear) => {
            const send = () => {
              clear();
              atEnd.current = true;
              setUnseen(0);
              onSend(text, photos, re);
              requestAnimationFrame(toEnd);
            };
            if (needsMention && !/@\w/.test(text)) {
              confirm({ title: 'Nobody will get this', text: 'In a project channel an agent only picks up a message that @mentions them.', ok: 'Send anyway', cancel: 'Add a mention' }).then((yes) => yes && send());
              return;
            }
            send();
          }}
        />
        )}
      </AboveKeyboard>
    </View>
  );
}

// Chat always ends at the bottom of the screen, so making room for the keyboard is just its height. The library's
// KeyboardAvoidingView measures where it sits instead, and under our own top bar it got that wrong by the bar's height,
// which left the box behind the keys.
function AboveKeyboard({ children }: { children: ReactNode }) {
  const height = useSharedValue(0);
  useKeyboardHandler(
    {
      onMove: (e) => {
        'worklet';
        height.set(e.height);
      },
      onInteractive: (e) => {
        'worklet';
        height.set(e.height);
      },
      onEnd: (e) => {
        'worklet';
        height.set(e.height);
      },
    },
    [],
  );
  const room = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, height.get()) }));
  return <Animated.View style={[{ flex: 1 }, room]}>{children}</Animated.View>;
}

function ReadOnly({ text }: { text: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.readOnly, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <Icon name="lock" size={android ? 18 : 13} color={C.muted} />
      <T size={14} lh={19} color={C.muted} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

// "Backend Dev · Editing limit.ts  2m 32s" above the box, like the web's activity strip.
function Working({ list }: { list: { who: PersonId; step: string; secs?: number; at?: number }[] }) {
  const [n, tick] = useState(0);
  const [opened] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const w = list[0];
  const secs = Math.max(0, w.at ? Math.floor((opened - w.at) / 1000) + n : (w.secs ?? 0) + n);
  return (
    <View style={st.working}>
      <View style={{ flexDirection: 'row' }}>
        {list.map((x, i) => (
          <View key={x.who} style={{ marginLeft: i ? -5 : 0, borderRadius: 12, borderWidth: 2, borderColor: C.base }}>
            <Avatar id={x.who} size={18} />
          </View>
        ))}
      </View>
      <T w="semibold" size={13} lh={17} color={C.sub}>{list.length > 1 ? `${personOf(w.who).name} +${list.length - 1}` : personOf(w.who).name}</T>
      <Shimmer size={13} style={{ flex: 1 }}>{`· ${w.step}`}</Shimmer>
      <T size={12} lh={16} color={C.muted} style={{ fontVariant: ['tabular-nums'] }}>{clock(secs)}</T>
    </View>
  );
}

function Composer({ placeholder, mentions, onSend, focusKey }: { placeholder: string; mentions: boolean; onSend: (text: string, photos: string[], clear: () => void) => void; focusKey?: string }) {
  const input = useRef<TextInputInstance>(null);
  useEffect(() => {
    if (focusKey) input.current?.focus();
  }, [focusKey]);
  const insets = useSafeAreaInsets();
  const { progress } = useReanimatedKeyboardAnimation();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const pad = useAnimatedStyle(() => ({ paddingBottom: interpolate(progress.value, [0, 1], [android ? insets.bottom + 8 : Math.max(insets.bottom, 10), android ? 8 : 10]) }));

  const { agents, people } = useWorld();
  const q = mentions ? /(?:^|\s)@(\w*)$/.exec(text)?.[1] : undefined;
  const matches = q === undefined ? [] : agents.filter((id) => people[id] && (people[id].name.toLowerCase().startsWith(q.toLowerCase()) || people[id].handle.startsWith(q.toLowerCase())));

  const pick = async () => {
    tap();
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.8 });
    if (!r.canceled) setPhotos((p) => [...p, ...r.assets.map((a) => a.uri)].slice(0, 10));
  };
  const send = () => {
    const t = text.trim();
    if (!t && !photos.length) return;
    onSend(t, photos, () => {
      tap();
      setText('');
      setPhotos([]);
    });
  };
  const ready = text.trim().length > 0 || photos.length > 0;

  return (
    <Animated.View style={[st.bar, pad]} layout={LinearTransition.duration(180)}>
      {matches.length ? (
        <View style={st.pop}>
          {android ? null : <T w="bold" size={12} lh={16} color={C.muted} style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4, letterSpacing: 0.3 }}>AGENTS</T>}
          <ScrollView scrollEnabled={android && matches.length > 4} keyboardShouldPersistTaps="handled" style={android && { maxHeight: 4 * 48 }}>
          {matches.slice(0, android ? 40 : 5).map((id) => (
            <Press
              key={id}
              onPress={() => {
                tap();
                setText((t) => t.replace(/@(\w*)$/, `@${people[id].name} `));
              }}
              style={st.popRow} down={C.sel}>
              <Avatar id={id} size={android ? 32 : 28} />
              <T w="semibold" size={16} lh={20} color={C.text} style={{ flex: 1 }}>{people[id].name}</T>
              <T size={14} lh={18} color={android ? '#b3b5bc' : C.muted}>{`@${people[id].handle}`}</T>
            </Press>
          ))}
          </ScrollView>
        </View>
      ) : null}
      {photos.length ? (
        <View style={st.tray}>
          {photos.map((u) => (
            <View key={u}>
              <Image source={{ uri: u }} style={st.thumb} contentFit="cover" />
              <Press hitSlop={android ? 14 : 8} onPress={() => setPhotos((p) => p.filter((x) => x !== u))} accessibilityRole="button" accessibilityLabel="Remove photo" style={st.thumbX}>
                <Icon name="close" size={android ? 14 : 10} color="#fff" weight="bold" />
              </Press>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: android ? 4 : 8 }}>
        <Press round={android} onPress={pick} style={[st.round, android && { backgroundColor: 'transparent' }]} accessibilityRole="button" accessibilityLabel="Add photos">
          <Icon name="plus" size={android ? 24 : 20} color={android ? C.sub : C.icon} weight={android ? 'medium' : 'semibold'} />
        </Press>
        <View style={st.field}>
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder={placeholder}
            placeholderTextColor={android ? '#b3b5bc' : C.muted}
            multiline
            // A browser starts a text area at two lines.
            {...(Platform.OS === 'web' ? { rows: 1 } : {})}
            style={st.input}
            keyboardAppearance="dark"
            selectionColor={android ? 'rgba(255,122,43,0.4)' : C.accent}
            cursorColor={C.accent}
            accessibilityLabel={placeholder}
          />
        </View>
        {ready ? (
          <Animated.View entering={android ? ZoomIn.duration(150).withInitialValues({ transform: [{ scale: 0.8 }] }) : FadeIn.duration(120)} style={android && { marginLeft: 4 }}>
            <Press onPress={send} onAccent style={[st.round, { backgroundColor: C.accent }]} accessibilityRole="button" accessibilityLabel="Send">
              <Icon name="send" size={android ? 24 : 18} color={C.ink} weight={android ? 'medium' : 'bold'} />
            </Press>
          </Animated.View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  bar: { paddingHorizontal: 12, paddingTop: 8, backgroundColor: C.base, ...(android ? { paddingLeft: 4, paddingTop: 4 } : {}) },
  field: { flex: 1, minHeight: 40, maxHeight: 140, borderRadius: 20, backgroundColor: C.deep, flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 14, paddingRight: 10, ...(android ? { minHeight: 48, maxHeight: 158, borderRadius: 24, backgroundColor: C.raised, paddingLeft: 18, paddingRight: 16 } : {}) },
  input: { flex: 1, color: C.text, fontSize: 16, lineHeight: android ? 22 : 21, paddingTop: android ? 13 : 9, paddingBottom: android ? 13 : 9, paddingHorizontal: 0, fontFamily: 'DMSans_400Regular' },
  round: { width: android ? 48 : 40, height: android ? 48 : 40, borderRadius: 24, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  jump: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginHorizontal: 12, marginBottom: 6, minHeight: android ? 48 : 38, paddingHorizontal: android ? 16 : 14, borderRadius: android ? 16 : 12, backgroundColor: C.raised },
  working: { flexDirection: 'row', alignItems: 'center', gap: android ? 8 : 6, paddingHorizontal: 16, minHeight: android ? 32 : 26 },
  note: { flexDirection: 'row', alignItems: 'center', gap: android ? 8 : 6, paddingHorizontal: 16, paddingBottom: 4 },
  readOnly: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)', backgroundColor: C.base },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, paddingHorizontal: android ? 16 : 12, minHeight: android ? 40 : 34, borderTopLeftRadius: android ? 16 : 12, borderTopRightRadius: android ? 16 : 12, backgroundColor: C.deep },
  pop: { marginBottom: 8, borderRadius: 14, backgroundColor: C.raised, paddingBottom: 6, overflow: 'hidden', ...(android ? { marginBottom: 4, marginLeft: 8, borderRadius: 16, backgroundColor: C.sel, paddingVertical: 8 } : {}) },
  popRow: { flexDirection: 'row', alignItems: 'center', gap: android ? 12 : 10, minHeight: android ? 48 : 44, paddingHorizontal: android ? 16 : 14 },
  tray: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8, ...(android ? { paddingLeft: 12, paddingTop: 6 } : {}) },
  thumb: { width: 64, height: 64, borderRadius: android ? 12 : 10, backgroundColor: C.deep },
  thumbX: { position: 'absolute', top: -5, right: -5, width: android ? 24 : 20, height: android ? 24 : 20, borderRadius: 12, backgroundColor: C.sel, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.base },
});

const clock = (secs: number) => (secs >= 3600 ? `${Math.floor(secs / 3600)}h ${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}m` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`);
