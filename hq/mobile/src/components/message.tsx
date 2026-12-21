import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Fragment, memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar, Divider, Icon, Shimmer, T, tap, thud } from '@/components/ui';
import { byName, channels, isChannel, people, type Msg } from '@/data';
import { useStore } from '@/store';
import { C, F } from '@/theme';

// @Name, #channel, #98 and `code`, drawn like the web draws them.
const TOKEN = /(@(?:Frontend Dev|Backend Dev|[A-Za-z]+)|#[a-z][a-z-]+|#\d+|`[^`]+`)/g;
export function Rich({ text, size = 16, color = C.sub, lines }: { text: string; size?: number; color?: string; lines?: number }) {
  const parts = text.split(TOKEN);
  return (
    <Text numberOfLines={lines} style={{ fontFamily: F.regular, fontSize: size, lineHeight: Math.round(size * 1.375), color }}>
      {parts.map((p, i) => {
        if (!p) return null;
        if (p.startsWith('@') && byName(p.slice(1))) {
          return (
            <Text key={i} style={st.mention} onPress={() => router.push(`/profile/${byName(p.slice(1))!.id}`)}>
              {p.replace(/ /g, '\u00a0')}
            </Text>
          );
        }
        if (p.startsWith('#') && isChannel(p.slice(1))) {
          return (
            <Text key={i} style={st.mention} onPress={() => router.push(`/channel/${p.slice(1)}`)}>
              {'#\u00a0' + channels[p.slice(1) as keyof typeof channels].name.replace(/-/g, '\u2011')}
            </Text>
          );
        }
        if (/^#\d+$/.test(p)) return <Text key={i} style={{ color: C.link, fontFamily: F.medium }}>{p}</Text>;
        if (p.startsWith('`')) return <Text key={i} style={st.code}>{p.slice(1, -1)}</Text>;
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </Text>
  );
}

// The two dark pricing takes and the light reference: drawn, not photos, like the board.
export function Shot({ kind, w, h, picked }: { kind: 'dark-a' | 'dark-b' | 'light'; w: number; h: number; picked?: boolean }) {
  const light = kind === 'light';
  const bg = light ? '#f4f4f6' : '#1d1e22';
  const bar = light ? '#dcdde2' : '#34353b';
  const card = light ? '#ffffff' : '#2a2b31';
  const hi = kind === 'dark-a' ? '#5b7cf0' : kind === 'dark-b' ? '#7a8cff' : '#5b7cf0';
  return (
    <View style={{ width: w, height: h, backgroundColor: bg, borderRadius: 8, padding: 8, gap: 6, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <View style={{ width: w * 0.22, height: 5, borderRadius: 3, backgroundColor: bar }} />
        <View style={{ flex: 1 }} />
        <View style={{ width: w * 0.12, height: 5, borderRadius: 3, backgroundColor: bar }} />
      </View>
      <View style={{ width: w * 0.45, height: 6, borderRadius: 3, backgroundColor: bar, alignSelf: 'center', marginTop: 4 }} />
      <View style={{ flex: 1, flexDirection: kind === 'dark-b' ? 'column' : 'row', gap: 5, marginTop: 4 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flex: 1, borderRadius: 5, backgroundColor: card, borderWidth: i === 1 ? 1.5 : 0, borderColor: hi }} />
        ))}
      </View>
      {picked ? <View style={[StyleSheet.absoluteFill, { borderRadius: 8, borderWidth: 2, borderColor: C.accent }]} /> : null}
    </View>
  );
}

type Props = { m: Msg; thread: string; compact?: boolean; replyOf?: Msg };
export const MessageRow = memo(function MessageRow({ m, thread, compact, replyOf }: Props) {
  const { react } = useStore();
  const p = people[m.author];
  const name = (
    <Pressable onPress={() => router.push(`/profile/${m.author}`)} hitSlop={4}>
      <T w="semibold" size={16} lh={21} color={p.owner ? C.accent : C.text}>{p.name}</T>
    </Pressable>
  );
  const longPress = () => {
    if (m.thinking) return;
    thud();
    router.push({ pathname: '/message', params: { thread, id: m.id } });
  };
  return (
    <View>
      {m.day ? <Divider label={m.day} /> : null}
      {m.isNew ? <Divider label="NEW" red /> : null}
      <Pressable onLongPress={longPress} delayLongPress={320} style={({ pressed }) => [st.row, compact && st.compact, pressed && { backgroundColor: 'rgba(0,0,0,0.12)' }]}>
        {replyOf ? (
          <View style={st.reply}>
            <View style={st.replyHook} />
            <Avatar id={replyOf.author} size={16} />
            <T w="semibold" size={13} lh={17} color={C.text}>{people[replyOf.author].name}</T>
            <T size={13} lh={17} color={C.muted} numberOfLines={1} style={{ flex: 1 }}>{replyOf.text}</T>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ width: 40 }}>
            {compact ? null : (
              <Pressable onPress={() => router.push(`/profile/${m.author}`)}>
                <Avatar id={m.author} size={40} />
              </Pressable>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            {compact ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                {name}
                <T size={12} lh={16} color={C.muted}>{m.time}</T>
              </View>
            )}
            {m.thinking ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <Icon name="apple.terminal" size={14} color={C.green} />
                <Shimmer size={15}>Thinking…</Shimmer>
              </View>
            ) : null}
            {m.tool ? <ToolRow summary={m.tool.summary} steps={m.tool.steps} /> : null}
            {m.text ? <Rich text={m.text} /> : null}
            {m.images ? <Images thread={thread} m={m} /> : null}
            {m.photos ? <Photos thread={thread} m={m} /> : null}
            {m.files ? <Files files={m.files} /> : null}
            {m.reactions?.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {m.reactions.map((r) => (
                  <Pressable
                    key={r.emoji}
                    onPress={() => {
                      tap();
                      react(thread, m.id, r.emoji);
                    }}
                    style={[st.pill, r.mine && st.pillMine]}>
                    <Text style={{ fontSize: 15 }}>{r.emoji}</Text>
                    <T w="semibold" size={14} lh={18} color={r.mine ? C.accentText : C.sub}>{String(r.count)}</T>
                  </Pressable>
                ))}
                <Pressable onPress={longPress} style={[st.pill, { paddingHorizontal: 9 }]}>
                  <Icon name="face.smiling" size={17} color={C.icon} />
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
    </View>
  );
});

function ToolRow({ summary, steps }: { summary: string; steps: number }) {
  return (
    <Pressable onPress={tap} style={st.tool}>
      <Icon name="checkmark" size={13} color={C.green} weight="bold" />
      <T w="medium" size={14} lh={18} color={C.sub} style={{ flex: 1 }} numberOfLines={1}>{summary}</T>
      <T size={13} lh={18} color={C.muted}>{`${steps} steps`}</T>
      <Icon name="chevron.right" size={11} color={C.muted} weight="semibold" />
    </Pressable>
  );
}

function Images({ thread, m }: { thread: string; m: Msg }) {
  const imgs = m.images!;
  const open = (i: number) => router.push({ pathname: '/viewer', params: { thread, id: m.id, i: String(i) } });
  if (imgs.length === 1) {
    return (
      <Pressable onPress={() => open(0)} style={{ marginTop: 6, alignSelf: 'flex-start' }}>
        <Shot kind={imgs[0]} w={150} h={210} />
      </Pressable>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, backgroundColor: C.deep, borderRadius: 10, padding: 4, alignSelf: 'flex-start' }}>
      {imgs.map((k, i) => (
        <Pressable key={i} onPress={() => open(i)}>
          <Shot kind={k} w={134} h={112} />
        </Pressable>
      ))}
    </View>
  );
}

function Photos({ thread, m }: { thread: string; m: Msg }) {
  const n = m.photos!.length;
  const w = n === 1 ? 220 : 128;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6, maxWidth: 264 }}>
      {m.photos!.map((u, i) => (
        <Pressable key={u} onPress={() => router.push({ pathname: '/viewer', params: { thread, id: m.id, i: String(i) } })}>
          <Image source={{ uri: u }} style={{ width: w, height: n === 1 ? 260 : 128, borderRadius: 8, backgroundColor: C.deep }} contentFit="cover" />
        </Pressable>
      ))}
    </View>
  );
}

function Files({ files }: { files: { name: string; size: string }[] }) {
  return (
    <View style={{ gap: 6, marginTop: 6 }}>
      {files.map((f) => (
        <View key={f.name} style={st.file}>
          <Icon name="doc.text" size={22} color={C.link} />
          <View style={{ flex: 1 }}>
            <T w="semibold" size={15} lh={19} color={C.link}>{f.name}</T>
            <T size={12} lh={16} color={C.muted}>{f.size}</T>
          </View>
          <Icon name="arrow.down.circle" size={20} color={C.icon} />
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  compact: { paddingTop: 0 },
  mention: { color: C.accentText, backgroundColor: C.mention, fontFamily: F.medium },
  code: { fontFamily: F.mono, fontSize: 14, color: C.text, backgroundColor: C.deep },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 8, borderRadius: 8, backgroundColor: C.raised, borderWidth: 1, borderColor: 'transparent' },
  pillMine: { backgroundColor: 'rgba(255,122,43,0.12)', borderColor: 'rgba(255,122,43,0.55)' },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 26, marginBottom: 4 },
  replyHook: { width: 30, height: 10, marginTop: 8, borderLeftWidth: 2, borderTopWidth: 2, borderColor: '#4e5058', borderTopLeftRadius: 6, marginRight: 2 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 10, marginTop: 4, marginBottom: 6, borderRadius: 8, backgroundColor: C.deep },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, backgroundColor: C.deep, maxWidth: 300 },
});
