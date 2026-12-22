import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, memo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar, Divider, Icon, Logo, Shimmer, T, tap, thud } from '@/components/ui';
import type { Msg, Src, World } from '@/data';
import { personOf, useActions, usePerson, useWorld } from '@/store';
import { C, F } from '@/theme';

// @Name or @key, #channel, #98, `code`, **bold** and links, drawn like the web draws them.
const TOKEN = /(\*\*[^*\n]+\*\*|`[^`\n]+`|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|@[A-Za-z][\w-]*(?: Dev)?|#[a-z][a-z0-9-]+|#\d+)/g;
const src = (s: Src) => (typeof s === 'string' ? { uri: s } : s);
const keyOf = (s: Src) => (typeof s === 'string' ? s : s.uri);

// Who "@x" means: a member's key (how the agents write) or their name (how the demo and the composer write).
function who(world: World, word: string) {
  const w = word.toLowerCase();
  const people = Object.values(world.people);
  return world.people[w] ?? people.find((p) => p.name.toLowerCase() === w) ?? people.find((p) => p.name.toLowerCase().startsWith(`${w} `) && w.length > 2);
}

function Inline({ text, world }: { text: string; world: World }) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null;
        if (i % 2 === 0) return <Fragment key={i}>{p}</Fragment>;
        if (p.startsWith('**')) return <Text key={i} style={{ fontFamily: F.bold, color: C.text }}>{p.slice(2, -2)}</Text>;
        if (p.startsWith('`')) return <Text key={i} style={st.code}>{p.slice(1, -1)}</Text>;
        if (p.startsWith('http')) {
          return (
            <Text key={i} style={{ color: C.link }} onPress={() => WebBrowser.openBrowserAsync(p)}>
              {p}
            </Text>
          );
        }
        if (p.startsWith('@')) {
          // "@Frontend Dev" may have swallowed a word that isn't part of a name.
          const full = who(world, p.slice(1));
          const one = full ? null : who(world, p.slice(1).split(' ')[0]);
          const m = full ?? one;
          if (!m) return <Fragment key={i}>{p}</Fragment>;
          const rest = one ? p.slice(1 + p.slice(1).split(' ')[0].length) : '';
          return (
            <Fragment key={i}>
              <Text style={st.mention} onPress={() => router.push(`/profile/${m.id}`)}>
                {`@${m.name}`.replace(/ /g, '\u00a0')}
              </Text>
              {rest}
            </Fragment>
          );
        }
        if (/^#\d+$/.test(p)) return <Text key={i} style={{ color: C.link, fontFamily: F.medium }}>{p}</Text>;
        const ch = world.channels[p.slice(1)];
        if (ch) {
          return (
            <Text key={i} style={st.mention} onPress={() => router.push(`/channel/${ch.id}`)}>
              {'#\u00a0' + ch.name.replace(/-/g, '\u2011')}
            </Text>
          );
        }
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

// Paragraphs, with ``` blocks drawn apart in a box, # headings in bold and > quotes behind a bar.
export function Rich({ text, size = 16, color = C.sub, lines, tail }: { text: string; size?: number; color?: string; lines?: number; tail?: ReactNode }) {
  const world = useWorld();
  const base = { fontFamily: F.regular, fontSize: size, lineHeight: Math.round(size * 1.375), color };
  if (lines || !text.includes('```')) {
    const flat = lines ? text.replace(/```[a-z]*\n?/g, '') : text;
    return (
      <Text numberOfLines={lines} style={base}>
        <Lines text={flat} world={world} />
        {tail}
      </Text>
    );
  }
  const blocks = text.split(/```/);
  return (
    <View style={{ gap: 4 }}>
      {blocks.map((b, i) => {
        if (i % 2 === 1) {
          const code = b.replace(/^[a-z0-9+-]*\n/i, '').replace(/\n$/, '');
          return (
            <View key={i} style={st.pre}>
              <Text style={{ fontFamily: F.mono, fontSize: 13, lineHeight: 18, color: C.text }}>{code}</Text>
            </View>
          );
        }
        const t = b.replace(/^\n+|\n+$/g, '');
        if (!t) return null;
        return (
          <Text key={i} style={base}>
            <Lines text={t} world={world} />
            {i === blocks.length - 1 ? tail : null}
          </Text>
        );
      })}
    </View>
  );
}

function Lines({ text, world }: { text: string; world: World }) {
  const ls = text.split('\n');
  return (
    <>
      {ls.map((l, i) => {
        const nl = i < ls.length - 1 ? '\n' : '';
        const h = /^#{1,3} (.+)$/.exec(l);
        if (h) {
          return (
            <Text key={i} style={{ fontFamily: F.bold, color: C.text }}>
              <Inline text={h[1]} world={world} />
              {nl}
            </Text>
          );
        }
        const q = /^> ?(.*)$/.exec(l);
        if (q) {
          return (
            <Text key={i} style={{ color: C.muted }}>
              {'▎ '}
              <Inline text={q[1]} world={world} />
              {nl}
            </Text>
          );
        }
        return (
          <Fragment key={i}>
            <Inline text={l.replace(/^(\s*)[-*] /, '$1• ')} world={world} />
            {nl}
          </Fragment>
        );
      })}
    </>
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

// Agents write long messages to each other; past this many characters a message folds until tapped open.
const FOLD = 700;

type Props = { m: Msg; thread: string; compact?: boolean; replyOf?: Msg };
export const MessageRow = memo(function MessageRow({ m, thread, compact, replyOf }: Props) {
  const { react } = useActions();
  const p = usePerson(m.author);
  const [open, setOpen] = useState(false);
  const name = m.name ?? p.name;
  const stranger = !!m.name || m.author === 'system';
  const profile = () => !stranger && router.push(`/profile/${m.author}`);
  const longPress = () => {
    if (m.thinking || m.pending) return;
    thud();
    router.push({ pathname: '/message', params: { thread, id: m.id } });
  };
  if (m.system) {
    return (
      <View>
        {m.day ? <Divider label={m.day} /> : null}
        <View style={st.sys}>
          <Icon name="info.circle" size={14} color={C.muted} />
          <T size={14} lh={19} color={C.muted} style={{ flex: 1 }}>{m.text}</T>
          <T size={12} lh={16} color={C.dim}>{m.time}</T>
        </View>
      </View>
    );
  }
  const folded = !open && m.text.length > FOLD;
  const text = folded ? `${m.text.slice(0, FOLD).replace(/\s+\S*$/, '')}…` : m.text;
  const quote = replyOf ? { author: replyOf.author, name: replyOf.name, text: replyOf.text } : m.quote;
  return (
    <View>
      {m.day ? <Divider label={m.day} /> : null}
      {m.isNew ? <Divider label="NEW" red /> : null}
      <Pressable onLongPress={longPress} delayLongPress={320} style={({ pressed }) => [st.row, compact && st.compact, pressed && { backgroundColor: 'rgba(0,0,0,0.12)' }]}>
        {quote ? <Quote q={quote} /> : null}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ width: 40 }}>
            {compact ? null : (
              <Pressable onPress={profile}>
                <Avatar id={m.author} size={40} />
              </Pressable>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0, opacity: m.pending ? 0.55 : 1 }}>
            {compact ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <Pressable onPress={profile} hitSlop={4}>
                  <T w="semibold" size={16} lh={21} color={p.owner ? C.accent : C.text}>{name}</T>
                </Pressable>
                <T size={12} lh={16} color={C.muted}>{m.pending ? 'Sending…' : m.time}</T>
                {m.via && !m.pending ? (
                  <View accessible accessibilityLabel={`From ${m.via}`} style={{ alignSelf: 'center' }}>
                    <Logo name={m.via.toLowerCase()} size={13} />
                  </View>
                ) : null}
                {m.where ? (
                  <Pressable onPress={() => router.push(`/channel/${m.where}`)} hitSlop={4}>
                    <T w="medium" size={12} lh={16} color={C.link}>{`#${m.where}`}</T>
                  </Pressable>
                ) : null}
              </View>
            )}
            {m.thinking ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <Icon name="apple.terminal" size={14} color={C.green} />
                <Shimmer size={15}>Thinking…</Shimmer>
              </View>
            ) : null}
            {m.tool ? <ToolRow summary={m.tool.summary} steps={m.tool.steps} log={m.tool.log} /> : null}
            {m.wake?.length ? <Wake ids={m.wake} woke={m.woke} /> : null}
            {text ? <Rich text={text} tail={m.live ? <T size={16} lh={22} color={C.accent}> ●</T> : null} /> : null}
            {folded ? (
              <Pressable onPress={() => { tap(); setOpen(true); }} hitSlop={6} style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                <T w="semibold" size={14} lh={19} color={C.link}>Show more</T>
              </Pressable>
            ) : null}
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

// The curve from the avatar to what this answers, as in Discord.
function Quote({ q }: { q: { author: string; name?: string; text: string } }) {
  const p = personOf(q.author);
  return (
    <View style={st.reply}>
      <View style={st.replyHook} />
      <Avatar id={q.author} size={16} />
      <T w="semibold" size={13} lh={17} color={C.text}>{q.name ?? p.name}</T>
      <T size={13} lh={17} color={C.muted} numberOfLines={1} style={{ flex: 1 }}>{q.text.replace(/\s+/g, ' ')}</T>
    </View>
  );
}

// Who an agent's message went to leads it, with a bolt when it woke them up.
function Wake({ ids, woke }: { ids: string[]; woke?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2, marginBottom: 2 }}>
      {ids.map((k) => (
        <Pressable key={k} onPress={() => router.push(`/profile/${k}`)} style={st.wake}>
          {woke ? <Icon name="bolt.fill" size={11} color={C.accentText} /> : null}
          <T w="medium" size={14} lh={19} color={C.accentText}>{`@${personOf(k).name}`}</T>
        </Pressable>
      ))}
    </View>
  );
}

function ToolRow({ summary, steps, log }: { summary: string; steps: number; log?: string }) {
  return (
    <Pressable onPress={() => { tap(); if (log) router.push(`/worklog/${log}`); }} style={st.tool}>
      <Icon name="checkmark" size={13} color={C.green} weight="bold" />
      <T w="medium" size={14} lh={18} color={C.sub} style={{ flex: 1 }} numberOfLines={1}>{summary}</T>
      <T size={13} lh={18} color={C.muted}>{`${steps} ${steps === 1 ? 'step' : 'steps'}`}</T>
      {log ? <Icon name="chevron.right" size={11} color={C.muted} weight="semibold" /> : null}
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
  // A photo still on its way can't open in the viewer yet.
  const open = (i: number) => !m.pending && router.push({ pathname: '/viewer', params: { thread, id: m.id, i: String(i) } });
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6, maxWidth: 264 }}>
      {m.photos!.map((u, i) => (
        <Pressable key={keyOf(u)} onPress={() => open(i)}>
          <Image source={src(u)} style={{ width: w, height: n === 1 ? 260 : 128, borderRadius: 8, backgroundColor: C.deep }} contentFit="cover" />
        </Pressable>
      ))}
    </View>
  );
}

function Files({ files }: { files: { name: string; size: string }[] }) {
  return (
    <View style={{ gap: 6, marginTop: 6 }}>
      {files.map((f, i) => (
        <View key={`${f.name}${i}`} style={st.file}>
          <Icon name="doc.text" size={22} color={C.link} />
          <View style={{ flex: 1 }}>
            <T w="semibold" size={15} lh={19} color={C.link} numberOfLines={1}>{f.name}</T>
            {f.size ? <T size={12} lh={16} color={C.muted}>{f.size}</T> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  compact: { paddingTop: 0 },
  sys: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 20, paddingVertical: 8 },
  mention: { color: C.accentText, backgroundColor: C.mention, fontFamily: F.medium },
  code: { fontFamily: F.mono, fontSize: 14, color: C.text, backgroundColor: C.deep },
  pre: { borderRadius: 8, backgroundColor: C.deep, paddingHorizontal: 10, paddingVertical: 8, marginVertical: 2 },
  wake: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 4, borderRadius: 4, backgroundColor: C.mention },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 8, borderRadius: 8, backgroundColor: C.raised, borderWidth: 1, borderColor: 'transparent' },
  pillMine: { backgroundColor: 'rgba(255,122,43,0.12)', borderColor: 'rgba(255,122,43,0.55)' },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 26, marginBottom: 4 },
  replyHook: { width: 30, height: 10, marginTop: 8, borderLeftWidth: 2, borderTopWidth: 2, borderColor: '#4e5058', borderTopLeftRadius: 6, marginRight: 2 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 10, marginTop: 4, marginBottom: 6, borderRadius: 8, backgroundColor: C.deep },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, backgroundColor: C.deep, maxWidth: 300 },
});
