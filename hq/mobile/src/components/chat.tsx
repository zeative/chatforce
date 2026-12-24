import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Platform, ScrollView, StyleSheet, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputInstance } from 'react-native';
import { useKeyboardHandler, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeOut, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { confirm } from '@/ask';
import { AskCard } from '@/components/askcard';
import { MessageRow } from '@/components/message';
import { Avatar, Icon, Press, T, tap } from '@/components/ui';
import { Day, More, New, Round, Work } from '@/components/work';
import type { Ask, Msg, PersonId, Run } from '@/data';
import { layOut, roundsOf, type Done, type Fold } from '@/hq/lines';
import { dayOf, ms } from '@/hq/map';
import { android } from '@/platform';
import { personOf, useActions, useDraft, useSel, useWorld, type Draft } from '@/store';
import { C, F } from '@/theme';

type Props = {
  thread: string;
  list: Msg[];
  placeholder: string;
  onSend: (text: string, photos: string[], replyTo?: string, to?: PersonId) => void;
  // A project's chat: whom a message goes to can be picked, and the lead gets it when nobody is.
  lead?: PersonId | null;
  mentions?: boolean;
  // Who is at work here, and what was done: undefined until it's known.
  working?: Run[];
  done?: Done[];
  // One person's conversation: work goes without a name.
  alone?: boolean;
  // What someone waits for you to say.
  asks?: Ask[];
  // Why nobody can write here (a closed project, a member who can't chat), in place of the box.
  readOnly?: string;
  // A word above the box: it can't be reached, or messages wait for the chat bridge.
  note?: string | null;
};

const NONE: Done[] = [];
export function Chat({ thread, list, placeholder, onSend, lead, mentions = true, working, done = NONE, alone, asks, readOnly, note }: Props) {
  const ref = useRef<FlatList>(null);
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const count = useRef(list.length);
  const atEnd = useRef(true);
  const { setReply } = useActions();
  // The list of names above the box is open; what is asked makes room for it.
  const [naming, setNaming] = useState(false);
  const loading = useSel((s) => s.mode === 'live' && !s.messages[thread]);
  const re = useSel((s) => s.replyTo[thread]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setOpen((o) => new Set(o.has(id) ? [...o].filter((x) => x !== id) : [...o, id]));

  // Rounds that are over fold when the conversation is opened, never while it is being read.
  const [folds, setFolds] = useState<Fold[] | null>(null);
  if (!folds && !loading && list.length && done !== NONE) setFolds(alone ? [] : roundsOf(list.filter((m) => !m.pending && !m.thinking).map((m) => ({ at: ms(m.at), from: m.author, id: m.id })), done.map((r) => r.start), !!working?.length));

  // Newest first, drawn upside down: the list opens on the latest message and stays pinned to it,
  // the way every chat app on iOS does it.
  const data = useMemo(() => layOut(list, done, folds ?? [], open, dayOf).reverse(), [list, done, folds, open]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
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
  const log = (id?: string) => (id ? () => router.push(`/worklog/${id}`) : undefined);
  const live = working ?? [];
  const shown = live.length > 4 && !open.has('live') ? live.slice(0, 3) : live;

  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <AboveKeyboard>
        <FlatList
          ref={ref}
          // What is left, however much is in it; so what's under it only gives way when nothing is left.
          style={{ flex: 1 }}
          data={data}
          inverted
          keyExtractor={(l) => l.id}
          renderItem={({ item: l }) => {
            switch (l.t) {
              case 'msg':
                return <MessageRow m={l.m} thread={thread} head={l.head} aim={l.aim} replyOf={l.m.replyTo ? byId.get(l.m.replyTo) : undefined} />;
              case 'run':
                return <Work who={l.run.agent} what={l.run.what} ms={l.run.ms} bad={l.run.bad} alone={alone} onPress={log(`${l.run.agent}~${l.run.file}`)} />;
              case 'fold':
                return <Round who={l.who} ms={l.ms} said={l.said} open={l.open} onPress={() => flip(l.id)} />;
              case 'more':
                return <More n={l.n} open={l.open} onPress={() => flip(l.id)} />;
              case 'day':
                return <Day label={l.label} />;
              case 'new':
                return <New />;
            }
          }}
          // The end of the conversation: everyone at work right now, a line each.
          ListHeaderComponent={
            live.length ? (
              <View style={{ marginTop: 12 }}>
                {shown.map((w) => (
                  <Work key={`${w.who}${w.log}`} who={w.who} what={w.step} live at={w.at} alone={alone} onPress={log(w.log)} />
                ))}
                {live.length > 4 ? <More n={live.length - 3} open={open.has('live')} onPress={() => flip('live')} /> : null}
              </View>
            ) : undefined
          }
          ListFooterComponent={loading ? <ActivityIndicator color={C.muted} style={{ marginVertical: 24 }} /> : <View style={{ height: 16 }} />}
          ListEmptyComponent={loading || live.length ? undefined : <T size={14} lh={20} color={C.muted} style={{ textAlign: 'center', marginVertical: 24 }}>No messages yet</T>}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          scrollEventThrottle={32}
          maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
          contentContainerStyle={{ paddingTop: 14 }}
        />
        {/* With the keys up there may be little room: what is asked gives way, the box never does. */}
        <View style={{ flexShrink: 1 }}>
          {away ? (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={st.jump} pointerEvents="box-none">
              <Press onPress={() => (tap(), setUnseen(0), toEnd())} accessibilityRole="button" style={st.latest} down={0.8}>
                <Icon name="toEnd" size={android ? 16 : 12} color={unseen ? C.accentText : C.sub} weight="semibold" />
                <T w="medium" size={13} lh={18} color={unseen ? C.accentText : C.sub}>{unseen ? `${unseen} new message${unseen > 1 ? 's' : ''}` : 'Latest'}</T>
              </Press>
            </Animated.View>
          ) : null}
          {note ? (
            <View style={st.note}>
              <T size={13} lh={18} color={C.amber}>{note}</T>
            </View>
          ) : null}
          {asks?.length ? <AskCard key={asks[0].id} ask={asks[0]} of={asks.length} aside={naming} /> : null}
          {readOnly ? (
            <ReadOnly text={readOnly} />
          ) : (
            <Composer
              thread={thread}
              reply={reMsg}
              onCancelReply={() => setReply(thread, undefined)}
              lead={lead}
              placeholder={placeholder}
              mentions={mentions}
              onNaming={setNaming}
              onSend={(text, photos, to, clear) => {
                const send = () => {
                  clear();
                  atEnd.current = true;
                  setUnseen(0);
                  onSend(text, photos, re, to);
                  requestAnimationFrame(toEnd);
                };
                if (lead !== null || to || reMsg || /@\w/.test(text)) return send();
                // No lead to give it to, and nobody named: nobody would ever read it.
                confirm({ title: 'Nobody will get this', ok: 'Send anyway', cancel: 'Go back' }).then((yes) => yes && send());
              }}
            />
          )}
        </View>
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
      <T size={14} lh={20} color={C.muted} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

type ComposerProps = { thread: string; placeholder: string; mentions: boolean; lead?: PersonId | null; reply?: Msg; onCancelReply: () => void; onNaming: (open: boolean) => void; onSend: (text: string, photos: string[], to: PersonId | undefined, clear: () => void) => void };

// One card: the text, and under it what goes with it. What is typed is kept until it's sent, wherever you go.
function Composer({ thread, placeholder, mentions, lead, reply, onCancelReply, onNaming, onSend }: ComposerProps) {
  const input = useRef<TextInputInstance>(null);
  const replying = reply?.id;
  // Android's sheet with a message's actions takes the focus along when it goes, so the box asks for it after that.
  useEffect(() => {
    if (!replying) return;
    const tries = (android ? [350, 900] : [0]).map((after) => setTimeout(() => input.current?.isFocused() || input.current?.focus(), after));
    return () => tries.forEach(clearTimeout);
  }, [replying]);
  const insets = useSafeAreaInsets();
  const { progress } = useReanimatedKeyboardAnimation();
  const { setDraft } = useActions();
  const { text, photos } = useDraft(thread);
  const write = (d: Partial<Draft>) => setDraft(thread, { text, photos, ...d });
  const [focus, setFocus] = useState(false);
  const pad = useAnimatedStyle(() => ({ paddingBottom: interpolate(progress.value, [0, 1], [Math.max(insets.bottom, 4) + 8, 8]) }));

  const { agents, people } = useWorld();
  const team = agents.filter((id) => people[id] && id !== 'manager');
  // Whom it goes to: the lead, whoever was picked here, or whoever wrote what it answers.
  const [picked, setPicked] = useState<PersonId>();
  const [picking, setPicking] = useState(false);
  const to = lead === undefined ? undefined : reply && !people[reply.author]?.owner ? reply.author : (picked ?? lead ?? undefined);
  const q = mentions ? /(?:^|\s)@(\w*)$/.exec(text)?.[1] : undefined;
  const matches = picking ? team : q === undefined ? [] : agents.filter((id) => people[id] && (people[id].name.toLowerCase().startsWith(q.toLowerCase()) || people[id].handle.startsWith(q.toLowerCase())));
  const naming = matches.length > 0;
  useEffect(() => onNaming(naming), [naming, onNaming]);

  const pick = async () => {
    tap();
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.8 });
    if (!r.canceled) write({ photos: [...photos, ...r.assets.map((a) => a.uri)].slice(0, 10) });
  };
  const send = () => {
    const t = text.trim();
    if (!t && !photos.length) return;
    onSend(t, photos, picked, () => {
      tap();
      setDraft(thread, { text: '', photos: [] });
    });
  };
  const ready = text.trim().length > 0 || photos.length > 0;

  return (
    <Animated.View style={[st.bar, naming && { flexShrink: 1 }, pad]}>
      {naming ? (
        <View style={st.pop}>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 5 * 44 }}>
            {matches.map((id) => (
              <Press
                key={id}
                onPress={() => {
                  tap();
                  if (picking) {
                    setPicked(id);
                    setPicking(false);
                  } else write({ text: text.replace(/@(\w*)$/, `@${people[id].name} `) });
                }}
                accessibilityRole="button" style={st.popRow} down={C.sel}>
                <Avatar id={id} size={24} />
                <T w="medium" size={15} lh={20} color={C.text} style={{ flex: 1 }} numberOfLines={1}>{people[id].name}</T>
                {picking && id === to ? <Icon name="check" size={android ? 20 : 14} color={C.text} /> : null}
              </Press>
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={[st.card, focus && { borderColor: 'rgba(255,255,255,0.24)' }]}>
        {reply ? (
          <View style={st.reply}>
            <Icon name="replied" size={android ? 16 : 11} color={C.muted} />
            <T w="medium" size={13} lh={18} color={C.sub}>{reply.name ?? personOf(reply.author).name}</T>
            <T size={13} lh={18} color={C.muted} numberOfLines={1} style={{ flex: 1 }}>{reply.text.replace(/\s+/g, ' ')}</T>
            <Press round hitSlop={12} onPress={() => (tap(), onCancelReply())} accessibilityRole="button" accessibilityLabel="Cancel reply">
              <Icon name="close" size={android ? 18 : 12} color={C.muted} />
            </Press>
          </View>
        ) : null}
        {photos.length ? (
          <View style={st.tray}>
            {photos.map((u) => (
              <View key={u}>
                <Image source={{ uri: u }} style={st.thumb} contentFit="cover" />
                <Press hitSlop={10} onPress={() => write({ photos: photos.filter((x) => x !== u) })} accessibilityRole="button" accessibilityLabel="Remove photo" style={st.thumbX}>
                  <Icon name="close" size={android ? 14 : 10} color={C.text} weight="bold" />
                </Press>
              </View>
            ))}
          </View>
        ) : null}
        <TextInput
          ref={input}
          value={text}
          onChangeText={(t) => write({ text: t })}
          onFocus={() => (setFocus(true), setPicking(false))}
          onBlur={() => setFocus(false)}
          placeholder={placeholder}
          placeholderTextColor={C.muted}
          multiline
          // A browser starts a text area at two lines.
          {...(Platform.OS === 'web' ? { rows: 1 } : {})}
          style={st.input}
          keyboardAppearance="dark"
          selectionColor={android ? 'rgba(255,122,43,0.4)' : C.accent}
          cursorColor={C.accent}
          accessibilityLabel={placeholder}
        />
        <View style={st.under}>
          <Press round onPress={pick} style={st.tool} accessibilityRole="button" accessibilityLabel="Add photos" down={0.6}>
            <Icon name="plus" size={android ? 24 : 18} color={C.muted} />
          </Press>
          {lead === undefined ? null : (
            <Press onPress={() => (tap(), setPicking(!picking))} disabled={!!reply} accessibilityRole="button" accessibilityLabel={to ? `To ${personOf(to).name}` : 'Choose who gets it'} accessibilityState={{ expanded: picking }} style={st.to} down={0.6}>
              {to ? <Avatar id={to} size={20} /> : null}
              <T w="medium" size={14} lh={20} color={C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{to ? personOf(to).name : 'Choose who'}</T>
              {reply ? null : <Icon name="down" size={android ? 16 : 10} color={C.muted} weight="semibold" />}
            </Press>
          )}
          <View style={{ flex: 1 }} />
          {/* Orange once there is something to send. */}
          <Press onPress={send} disabled={!ready} hitSlop={6} onAccent={ready} style={[st.send, ready && { backgroundColor: C.accent }]} accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !ready }} down={0.7}>
            <Icon name="send" size={android ? 20 : 15} color={ready ? C.ink : C.muted} weight="bold" />
          </Press>
        </View>
      </View>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  bar: { paddingHorizontal: 8, paddingTop: 8 },
  card: { borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: C.edge, backgroundColor: C.surface, paddingTop: 4 },
  input: { minHeight: 40, maxHeight: 168, color: C.text, fontSize: 16, lineHeight: 22, paddingTop: 9, paddingBottom: 7, paddingHorizontal: 14, fontFamily: F.regular },
  under: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: 2, paddingRight: 8, paddingBottom: 4 },
  tool: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  to: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, maxWidth: '60%', paddingHorizontal: 8, borderRadius: 8 },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: C.sel },
  jump: { position: 'absolute', left: 0, right: 0, bottom: '100%', alignItems: 'center', paddingBottom: 8 },
  latest: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingLeft: 12, paddingRight: 14, borderRadius: 17, borderWidth: 1, borderColor: C.edge, backgroundColor: C.surface },
  note: { marginHorizontal: 8, marginTop: 8, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: C.amberWash },
  readOnly: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, paddingHorizontal: 14 },
  pop: { flexShrink: 1, marginBottom: 6, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: C.line, backgroundColor: C.pop, paddingVertical: 4, overflow: 'hidden' },
  popRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 },
  tray: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: C.raised },
  thumbX: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(15,15,17,0.8)', alignItems: 'center', justifyContent: 'center' },
});
