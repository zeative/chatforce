import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, memo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Steps } from '@/components/steps';
import { Avatar, Icon, Logo, Press, T, tap, thud } from '@/components/ui';
import { Work } from '@/components/work';
import type { Msg, Piece, Src, World } from '@/data';
import { android } from '@/platform';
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
        if (p.startsWith('**')) return <Text key={i} style={{ fontFamily: F.semibold, color: C.text }}>{p.slice(2, -2)}</Text>;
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
              {ch.name.replace(/ /g, '\u00a0').replace(/-/g, '\u2011')}
            </Text>
          );
        }
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

// Paragraphs, with ``` blocks drawn apart in a box, # headings in bold and > quotes behind a bar.
export function Rich({ text, size = 15, color = C.sub, lines, tail }: { text: string; size?: number; color?: string; lines?: number; tail?: ReactNode }) {
  const world = useWorld();
  const base = { fontFamily: F.regular, fontSize: size, lineHeight: Math.round(size * 1.47), color };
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
            <Text key={i} style={{ fontFamily: F.semibold, color: C.text }}>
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
  const card = light ? C.text : '#2a2b31';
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

// `head` is the first of what someone says in a row: it has their face and name. `aim` is who it's for, when that's new.
type Props = { m: Msg; thread: string; head: boolean; aim: string[] | null; replyOf?: Msg };
export const MessageRow = memo(function MessageRow({ m, thread, head, aim, replyOf }: Props) {
  const { react } = useActions();
  const p = usePerson(m.author);
  const [open, setOpen] = useState(false);
  const own = !!p.owner;
  const profile = () => !m.name && router.push(`/profile/${m.author}`);
  const longPress = () => {
    if (m.thinking || m.pending) return;
    thud();
    router.push({ pathname: '/message', params: { thread, id: m.id } });
  };
  if (m.system) return <T size={13} lh={18} color={C.muted} style={st.sys}>{m.text}</T>;
  if (m.thinking) return <Work who={m.author} what="Thinking…" live alone={thread.startsWith('dm:') || thread === 'commands'} />;

  const folded = !open && m.text.length > FOLD;
  const text = folded ? `${m.text.slice(0, FOLD).replace(/\s+\S*$/, '')}…` : m.text;
  const quote = replyOf ? { author: replyOf.author, name: replyOf.name, text: replyOf.text } : m.quote;
  const where = m.where && head ? <Where id={m.where} /> : null;
  const more = folded ? (
    <Press onPress={() => (tap(), setOpen(true))} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start', marginTop: 4 }}>
      <T w="medium" size={14} lh={20} color={C.muted}>Show more</T>
    </Press>
  ) : null;
  const extras = (
    <>
      {m.images ? <Images thread={thread} m={m} /> : null}
      {m.photos ? <Photos thread={thread} m={m} /> : null}
      {m.piece ? <PieceCard thread={thread} id={m.id} piece={m.piece} /> : null}
      {m.files ? <Files files={m.files} /> : null}
      {m.reactions?.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: own ? 'flex-end' : 'flex-start', gap: 6, marginTop: 6 }}>
          {m.reactions.map((r) => (
            <Press key={r.emoji} onPress={() => (tap(), react(thread, m.id, r.emoji))} accessibilityRole="button" accessibilityLabel={`${r.emoji} ${r.count}`} style={[st.pill, r.mine && st.pillMine]}>
              <Text maxFontSizeMultiplier={1.4} style={{ fontSize: 14 }}>{r.emoji}</Text>
              {r.count > 1 ? <T w="medium" size={13} lh={18} color={r.mine ? C.accentText : C.muted}>{String(r.count)}</T> : null}
            </Press>
          ))}
        </View>
      ) : null}
    </>
  );

  // What you say is a bubble on the right, without a name.
  if (own)
    return (
      <Press onLongPress={longPress} delayLongPress={android ? 400 : 320} style={[st.own, { opacity: m.pending ? 0.55 : 1 }]} down={0.8}>
        {aim || where || m.via ? (
          <View style={st.meta}>
            {aim ? <Aim ids={aim} /> : null}
            {where}
            {m.via && !m.pending ? <View accessible accessibilityLabel={`From ${m.via}`}><Logo name={m.via.toLowerCase()} size={13} /></View> : null}
          </View>
        ) : null}
        {quote ? <Quote q={quote} /> : null}
        {text ? <View style={st.bubble}><Rich text={text} color={C.text} />{more}</View> : null}
        {m.spot ? (
          <View style={st.spot}>
            <T w="medium" size={12} lh={16} color={C.sub} numberOfLines={1} style={{ flexShrink: 0 }}>{m.spot.title}</T>
            {m.spot.what ? <T size={12} lh={16} color={C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{m.spot.what}</T> : null}
          </View>
        ) : null}
        {extras}
      </Press>
    );

  return (
    <View>
      {m.tool ? <Did m={m} /> : null}
      {text || m.photos || m.images || m.files || m.piece ? (
        <Press onLongPress={longPress} delayLongPress={android ? 400 : 320} style={[st.row, head ? st.head : aim ? st.turn : null]} down="rgba(255,255,255,0.03)">
          <View style={{ width: 24 }}>
            {head ? (
              <Press onPress={profile} hitSlop={6} accessibilityRole="button" accessibilityLabel={m.name ?? p.name}>
                <Avatar id={m.author} size={24} />
              </Press>
            ) : null}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            {head || aim ? (
              <View style={st.meta}>
                {head ? <T w="semibold" size={15} lh={22} color={C.text} onPress={profile}>{m.name ?? p.name}</T> : null}
                {aim ? <Aim ids={aim} /> : null}
                {where}
              </View>
            ) : null}
            {quote ? <Quote q={quote} /> : null}
            {text ? <Rich text={text} tail={m.live ? <T size={15} lh={22} color={C.accent}> ●</T> : null} /> : null}
            {more}
            {extras}
          </View>
        </Press>
      ) : null}
    </View>
  );
});

// "→ Designer", when a message is meant for someone.
function Aim({ ids }: { ids: string[] }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      <Icon name="to" size={android ? 14 : 11} color={C.muted} />
      <T w="medium" size={14} lh={22} color={C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{ids.map((k) => personOf(k).name).join(', ')}</T>
    </View>
  );
}
function Where({ id }: { id: string }) {
  const { channels } = useWorld();
  return <T w="medium" size={13} lh={22} color={C.muted} numberOfLines={1} onPress={() => router.push(`/channel/${id}`)} accessibilityRole="link">{channels[id]?.name ?? id}</T>;
}

// What this answers, on a line of its own.
function Quote({ q }: { q: { author: string; name?: string; text: string } }) {
  return (
    <View style={st.reply}>
      <Icon name="replied" size={android ? 14 : 10} color={C.muted} />
      <T w="medium" size={13} lh={18} color={C.muted}>{q.name ?? personOf(q.author).name}</T>
      <T size={13} lh={18} color={C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{q.text.replace(/\s+/g, ' ')}</T>
    </View>
  );
}

// The steps taken before an answer in a direct message: one line, which opens in place.
function Did({ m }: { m: Msg }) {
  const [open, setOpen] = useState(false);
  const { summary, list, ms, bad, log } = m.tool!;
  const press = log ? () => router.push(`/worklog/${log}`) : list?.length ? () => setOpen(!open) : undefined;
  return (
    <>
      <Work who={m.author} what={summary} ms={ms} bad={bad} alone open={open} onPress={press} />
      {open && list ? <View style={{ marginLeft: 52, marginRight: 16 }}><Steps list={list} /></View> : null}
    </>
  );
}

// Something the team made: its picture and its name. The page itself runs in the web app; here the picture opens.
export const KIND: Record<Piece['kind'], string> = { design: 'Design', page: 'Page', document: 'Document', slides: 'Slides', model: '3D model' };
function PieceCard({ thread, id, piece }: { thread: string; id: string; piece: Piece }) {
  const [bare, setBare] = useState(!piece.src);
  return (
    <Press disabled={bare} onPress={() => router.push({ pathname: '/viewer', params: { thread, id, i: '0' } })} accessibilityRole="imagebutton" accessibilityLabel={`${piece.title}, ${KIND[piece.kind]}, version ${piece.version}`} style={st.piece} down={0.85}>
      {bare ? null : <Image source={piece.src} style={{ width: '100%', aspectRatio: 1.6, backgroundColor: C.raised }} contentFit="cover" contentPosition="top" onError={() => setBare(true)} />}
      <View style={st.pieceName}>
        <T w="semibold" size={14} lh={20} color={C.text} numberOfLines={1} style={{ flexShrink: 1 }}>{piece.title}</T>
        <T size={13} lh={18} color={C.muted}>{`${KIND[piece.kind]} · v${piece.version}`}</T>
      </View>
    </Press>
  );
}

function Images({ thread, m }: { thread: string; m: Msg }) {
  const imgs = m.images!;
  const open = (i: number) => router.push({ pathname: '/viewer', params: { thread, id: m.id, i: String(i) } });
  if (imgs.length === 1) {
    return (
      <Press onPress={() => open(0)} style={{ marginTop: 6, alignSelf: 'flex-start' }}>
        <Shot kind={imgs[0]} w={150} h={210} />
      </Press>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, alignSelf: 'flex-start' }}>
      {imgs.map((k, i) => (
        <Press key={i} onPress={() => open(i)}>
          <Shot kind={k} w={134} h={112} />
        </Press>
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
        <Press key={keyOf(u)} onPress={() => open(i)}>
          <Image source={src(u)} style={{ width: w, height: n === 1 ? 260 : 128, borderRadius: 12, backgroundColor: C.surface }} contentFit="cover" />
        </Press>
      ))}
    </View>
  );
}

function Files({ files }: { files: { name: string; size: string }[] }) {
  return (
    <View style={{ gap: 6, marginTop: 6 }}>
      {files.map((f, i) => (
        <View key={`${f.name}${i}`} style={st.file}>
          <Icon name="file" size={20} color={C.muted} />
          <View style={{ flex: 1 }}>
            <T w="medium" size={14} lh={20} color={C.text} numberOfLines={1}>{f.name}</T>
            {f.size ? <T size={12} lh={16} color={C.muted}>{f.size}</T> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 4 },
  head: { paddingTop: 16 },
  turn: { paddingTop: 10 },
  own: { alignItems: 'flex-end', paddingLeft: 64, paddingRight: 16, paddingTop: 16 },
  bubble: { maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderCurve: 'continuous', backgroundColor: C.raised },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', minHeight: 22 },
  sys: { paddingHorizontal: 16, paddingTop: 14, textAlign: 'center' },
  mention: { color: C.text, fontFamily: F.medium },
  code: { fontFamily: F.mono, fontSize: 13, color: C.text, backgroundColor: C.surface },
  pre: { borderRadius: 8, backgroundColor: C.surface, paddingHorizontal: 12, paddingVertical: 8, marginVertical: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  pillMine: { backgroundColor: 'rgba(255,122,43,0.12)', borderColor: 'rgba(255,122,43,0.45)' },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', marginBottom: 2 },
  spot: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', minHeight: 26, marginTop: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: C.sel },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, maxWidth: 300 },
  piece: { width: '100%', maxWidth: 420, marginTop: 8, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, overflow: 'hidden' },
  pieceName: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42, paddingHorizontal: 14 },
});
