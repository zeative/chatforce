// Draws HQ's settings sections (see hq/settings.ts) the way Discord's phone settings look: a small heading over a rounded
// card, white icons, and lines that start under the text. Every row has one shape, its name on the left and its value, switch
// or button on the right, and no explanations; anything that needs choosing or typing opens its own page (app/settings/edit.tsx).
import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as Speech from 'expo-speech';
import type { SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Toggle } from '@/components/toggle';
import { Avatar, hasLogo, Icon, Logo, T, tap } from '@/components/ui';
import { apply, loadVoices, say, speakCloud, useSettings, type Action, type Card, type Meter, type Settings, type SRow } from '@/hq/settings';
import { failed } from '@/store';
import { C, F } from '@/theme';

// The sheet's own greys, lighter than the app behind it so it reads as a layer on top.
export const S = {
  sheet: '#393a41',
  card: '#404148',
  field: '#34353c',
  edge: '#494a51',
  lift: '#51525b',
  press: 'rgba(255,255,255,0.05)',
  head: '#c6c8ce',
  muted: '#b3b5bc',
  dim: '#92949c',
  accent: '#ff9455',
} as const;

// The web's Lucide names → SF Symbols, filled so they carry a row on their own.
export const SYMBOL: Record<string, SFSymbol> = {
  gear: 'gearshape.fill',
  paint: 'paintpalette.fill',
  chat: 'bubble.left.fill',
  bell: 'bell.fill',
  keyboard: 'keyboard.fill',
  mic: 'mic.fill',
  cpu: 'cpu.fill',
  sparkle: 'sparkles',
  play: 'play.fill',
  wrench: 'wrench.adjustable.fill',
  clock: 'clock.fill',
  folder: 'folder.fill',
  branch: 'arrow.triangle.branch',
  server: 'server.rack',
  lock: 'lock.fill',
  key: 'key.fill',
  tool: 'hammer.fill',
  info: 'info.circle.fill',
  archive: 'archivebox.fill',
  user: 'person.fill',
  plug: 'powerplug.fill',
  book: 'book.fill',
  phone: 'iphone',
  monitor: 'desktopcomputer',
  hash: 'number',
  check: 'checkmark',
  x: 'xmark',
};
export const TONE = { ok: '#5fd08d', warn: '#f0c25e', bad: C.redText, off: '#7d7f87' } as const;

// ---------- asking ----------
const ios = Platform.OS === 'ios';
function ask(title: string, message: string, secret?: boolean, value = ''): Promise<string | null> {
  if (!ios) return Promise.resolve(globalThis.prompt?.(`${title}${message ? `\n${message}` : ''}`, value) ?? null);
  return new Promise((res) =>
    Alert.prompt(title, message || undefined, [{ text: 'Cancel', style: 'cancel', onPress: () => res(null) }, { text: 'Save', isPreferred: true, onPress: (v?: string) => res(v ?? '') }], secret ? 'secure-text' : 'plain-text', value, secret ? 'default' : undefined),
  );
}
function confirm(text: string, label: string, danger?: boolean): Promise<boolean> {
  if (!ios) return Promise.resolve(!!globalThis.confirm?.(text));
  return new Promise((res) => Alert.alert(text, undefined, [{ text: 'Cancel', style: 'cancel', onPress: () => res(false) }, { text: label, style: danger ? 'destructive' : 'default', onPress: () => res(true) }]));
}
function sheet(title: string, acts: Action[]): Promise<number | null> {
  if (!ios) return Promise.resolve(acts.length === 1 ? 0 : (() => {
    const n = Number(globalThis.prompt?.(`${title}\n${acts.map((a, i) => `${i + 1}. ${a.label}`).join('\n')}`, '1'));
    return n >= 1 && n <= acts.length ? n - 1 : null;
  })());
  const danger = acts.findIndex((a) => a.danger);
  return new Promise((res) =>
    ActionSheetIOS.showActionSheetWithOptions({ title, options: [...acts.map((a) => a.label || ''), 'Cancel'], cancelButtonIndex: acts.length, destructiveButtonIndex: danger >= 0 ? danger : undefined, userInterfaceStyle: 'dark', tintColor: C.text }, (i) => res(i < acts.length ? i : null)),
  );
}

export async function runAction(a: Action, rowId: string, speak: string) {
  if (a.client === 'speak-sample') {
    const text = 'Hi, this is the CEO. The release is ready, and the team checked it twice.';
    if (speak === 'device') return Speech.speak(text);
    return speakCloud(text, 'ceo', 'sample').catch((e) => (failed(e), say(e instanceof Error ? e.message : String(e), 'bad')));
  }
  if (a.to) return goTo(a.to);
  const extra: Record<string, string> = {};
  if (a.inputs?.length) {
    for (const f of a.inputs) {
      const v = await ask(f.label, '', f.secret, f.value ?? '');
      if (v == null) return;
      const t = f.secret ? v.replace(/[\r\n]+$/, '') : v.trim();
      if (!t && f.key !== 'label') return say(`${f.label} is empty.`, 'bad');
      if (f.pattern && !new RegExp(f.pattern).test(t)) return say(f.hint || `${f.label} doesn't fit.`, 'bad');
      extra[f.key] = t;
    }
  } else if (a.confirm && !(await confirm(a.confirm, a.danger ? a.label || 'OK' : 'Continue', a.danger))) return;
  return apply(a, extra, rowId);
}
// Another settings page; a project ("p/<slug>") lives on Home, not here.
const goTo = (to: string) => (/^[a-z-]+$/.test(to) ? router.push(`/settings/${to}`) : undefined);

// ---------- cards ----------
export const rowText = (r: SRow) => [r.label, r.detail, typeof r.value === 'string' ? r.value : '', r.sub].filter(Boolean).join(' ').toLowerCase();

// A row's id is its place in the unfiltered section, so a search doesn't move it and the edit page can find it again.
const rowId = (sid: string, c: Card, r: SRow, i: number) => `${sid}:${c.title}:${r.id || r.label}:${i}`;
export function findRow(data: Settings | null, sid: string, id: string) {
  for (const c of data?.sections[sid] || []) {
    const row = (c.rows || []).find((r, i) => rowId(sid, c, r, i) === id);
    if (row) return row;
  }
  return null;
}

export function Cards({ cards, sid, q }: { cards: Card[]; sid: string; q?: string }) {
  const { data } = useSettings();
  const speak = data?.hq.speak || 'device';
  const query = (q || '').trim().toLowerCase();
  return (
    <>
      {cards.map((c, ci) => {
        if (c.kind === 'note') return query ? null : <Note key={ci} text={c.text || ''} warn={c.tone === 'warn'} />;
        const rows = (c.rows || []).map((r, i) => ({ r, id: rowId(sid, c, r, i) })).filter(({ r }) => r.kind !== 'keys' && r.kind !== 'swatches' && (!query || rowText(r).includes(query) || (c.title || '').toLowerCase().includes(query)));
        if (query && !rows.length) return null;
        return (
          <View key={ci} style={{ marginTop: ci ? 24 : 0 }}>
            {c.button && !c.title && !rows.length ? (
              <View style={st.group}>
                <ActionRow a={c.button} id={`${sid}:${c.title}:btn`} speak={speak} />
              </View>
            ) : c.title || c.button ? (
              <View style={st.head}>
                <Heading>
                  {c.title || ''}
                  {c.count ? <T size={14} lh={19} color={S.dim}>{`  ${c.count}`}</T> : null}
                </Heading>
                {c.button ? <TextButton a={c.button} id={`${sid}:${c.title}:btn`} speak={speak} /> : null}
              </View>
            ) : null}
            {rows.length ? (
              <View style={st.group}>
                {rows.map(({ r, id }, i) => (
                  <RowView key={id} r={r} id={id} sid={sid} first={i === 0} speak={speak} />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <T w="medium" size={14} lh={19} color={S.head} style={{ flex: 1 }} accessibilityRole="header">
      {children}
    </T>
  );
}

// The line between two rows; it starts where the text does and runs to the card's edge.
export const Rule = ({ left = 16 }: { left?: number }) => <View style={[st.rule, { left }]} pointerEvents="none" />;

// The top of a sheet (Settings, the avatar editor): ✕ closes the sheet, ← goes back to the list. The badge is your unread activity.
export function Header({ title, back, badge, right }: { title: string; back?: boolean; badge?: number; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    // An iOS sheet starts below the status bar; everywhere else the screen starts under it.
    <View style={[st.header, { paddingTop: ios ? 14 : insets.top + 6 }]}>
      <Pressable hitSlop={8} onPress={() => (tap(), router.back())} style={({ pressed }) => [st.headBtn, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={back ? 'Back' : 'Close'}>
        <Icon name={back ? 'arrow.left' : 'xmark'} size={back ? 20 : 17} color={S.head} weight="medium" />
        {badge ? (
          <View style={st.unread}>
            <T w="bold" size={11} lh={16} color="#fff">{badge > 99 ? '99' : String(badge)}</T>
          </View>
        ) : null}
      </Pressable>
      <T w="bold" size={17} lh={23} color="#fff" numberOfLines={1} style={{ flex: 1 }} accessibilityRole="header">
        {title}
      </T>
      {right}
    </View>
  );
}

export function Search({ value, onChange, placeholder = 'Search', style }: { value: string; onChange: (v: string) => void; placeholder?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[st.search, style]}>
      <Icon name="magnifyingglass" size={16} color={S.head} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={S.muted}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        selectionColor={C.accent}
        keyboardAppearance="dark"
        style={st.searchInput}
        accessibilityLabel={placeholder}
      />
      {value ? (
        <Pressable hitSlop={12} onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel="Clear search">
          <Icon name="xmark.circle.fill" size={16} color={S.dim} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Note({ text, warn }: { text: string; warn?: boolean }) {
  return (
    <View style={[st.note, warn && { backgroundColor: 'rgba(240,178,50,0.1)' }]}>
      {warn ? <Icon name="exclamationmark.triangle" size={15} color={TONE.warn} style={{ marginTop: 2 }} /> : null}
      <T size={14} lh={19} color={warn ? TONE.warn : S.muted} style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

// The answer to the last change, floating over the bottom of the page.
export function Toast() {
  const { notice } = useSettings();
  if (!notice) return null;
  return (
    <Animated.View key={notice.id} entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)} style={st.toast} pointerEvents="none">
      <Icon name={notice.tone === 'ok' ? 'checkmark.circle.fill' : 'xmark.circle.fill'} size={16} color={notice.tone === 'ok' ? TONE.ok : C.redText} />
      <T w="semibold" size={14} lh={19} color={C.text} style={{ flexShrink: 1 }}>
        {notice.text}
      </T>
    </Animated.View>
  );
}

function TextButton({ a, id, speak }: { a: Action; id: string; speak: string }) {
  const { busy } = useSettings();
  const on = busy.has(id);
  return (
    <Pressable hitSlop={8} disabled={on || a.off} onPress={() => (tap(), runAction(a, id, speak))} style={({ pressed }) => [st.tbtn, pressed && { opacity: 0.6 }]}>
      {on ? <ActivityIndicator size="small" color={S.muted} /> : null}
      <T w="semibold" size={15} lh={20} color={a.off ? S.dim : a.danger ? C.redText : S.accent}>
        {a.label || a.button}
      </T>
    </Pressable>
  );
}

// A card that is only a button ("Add secret"): the whole row is the button.
function ActionRow({ a, id, speak }: { a: Action; id: string; speak: string }) {
  const on = useSettings().busy.has(id);
  return (
    <Pressable disabled={on || a.off} onPress={() => (tap(), runAction(a, id, speak))} accessibilityRole="button" style={({ pressed }) => [st.row, pressed && { backgroundColor: S.press }]}>
      <T w="semibold" size={15} lh={20} color={a.off ? S.dim : a.danger ? C.redText : S.accent} style={{ flex: 1 }}>
        {a.label || a.button}
      </T>
      {on ? <ActivityIndicator size="small" color={S.muted} /> : null}
    </Pressable>
  );
}

// ---------- rows ----------
function Lead({ r }: { r: SRow }) {
  if (r.avatar) return <Avatar id={r.avatar} size={28} />;
  if (hasLogo(r.logo)) return (
    <View style={st.lead}>
      <Logo name={r.logo} size={22} faint={r.status === 'off'} />
    </View>
  );
  if (r.icon) return (
    <View style={st.lead}>
      <Icon name={SYMBOL[r.icon] ?? 'circle.fill'} size={20} color={r.status ? TONE[r.status] : '#fff'} />
    </View>
  );
  if (r.kind === 'item') return <View style={[st.dot, { backgroundColor: TONE[r.status || 'off'] }]} />;
  return null;
}

// Where a row's text starts, so its line can start there too.
const inset = (r: SRow) => 16 + (r.avatar ? 28 + 14 : r.icon || hasLogo(r.logo) ? 24 + 14 : r.kind === 'item' ? 8 + 14 : 0);

function Texts({ r, detail }: { r: SRow; detail?: string | null }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <T w="medium" size={15} lh={20} color="#fff" style={r.mono ? { fontFamily: F.mono, fontSize: 14 } : undefined}>
          {r.label}
        </T>
        {r.badge ? (
          <View style={[st.badge, (r.badge === 'In use' || r.badge === 'This device') && { backgroundColor: C.accent }]}>
            <T w="bold" size={10.5} lh={16} color={r.badge === 'In use' || r.badge === 'This device' ? C.ink : S.muted}>
              {r.badge}
            </T>
          </View>
        ) : null}
      </View>
      {detail ? (
        <T size={13} lh={18} color={S.muted} numberOfLines={2}>
          {detail}
        </T>
      ) : null}
      {r.meters?.map((m) => <Bar key={m.label} m={m} />)}
    </View>
  );
}

const resetText = (iso: string) => {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(undefined, today ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
};
function Bar({ m, text, strong }: { m: Meter; text?: string; strong?: boolean }) {
  const v = Math.max(0, Math.min(100, m.value));
  const color = v >= 95 ? C.red : v >= 80 ? C.amber : TONE.ok;
  return (
    <View style={strong ? { gap: 8 } : { marginTop: 6, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <T w={strong ? 'medium' : 'regular'} size={strong ? 15 : 13} lh={strong ? 20 : 17} color={strong ? '#fff' : S.muted}>{m.label}</T>
        <T size={13} lh={17} color={C.sub} style={{ fontVariant: ['tabular-nums'] }}>
          {`${v}%`}
          {text ? ` · ${text}` : m.resets ? ` · resets ${resetText(m.resets)}` : ''}
        </T>
      </View>
      <View style={st.track}>
        <View style={{ width: `${Math.max(2, v)}%`, height: '100%', borderRadius: 3, backgroundColor: color }} />
      </View>
    </View>
  );
}

// What a row that opens an edit page shows for its value.
export function valueText(r: SRow, voices: { value: string; label: string }[] | null): string {
  const v = (r.value as string) ?? '';
  switch (r.kind) {
    case 'select':
      return (r.options || []).find((o) => o.value === v)?.label || v || 'Default';
    case 'voice':
      if (!v) return 'None';
      return ((r.options || voices || []).find((o) => o.value === v)?.label || r.hint || 'Custom').replace(/\s*\(.*\)$/, '');
    case 'number':
      return `${r.value ?? ''}${withUnit(r.unit)}`;
    case 'order': {
      const on = (r.items || []).filter((x) => x.on);
      return on.length > 1 ? `${on[0].label} +${on.length - 1}` : on[0]?.label || 'None';
    }
    case 'text': {
      const t = v.trim();
      if (r.list) return `${t ? t.split(/[,\n]/).filter((x) => x.trim()).length : 0} entries`;
      return t.replace(/\s+/g, ' ') || r.placeholder || 'Not set';
    }
    default:
      return v;
  }
}
export const withUnit = (unit?: string) => (!unit ? '' : unit === '×' ? '×' : ` ${unit}`);

const Chevron = () => <Icon name="chevron.right" size={14} color={S.head} weight="semibold" />;

function Pill({ a, busy, onPress }: { a: Action; busy: boolean; onPress: () => void }) {
  const label = a.button || a.label;
  return (
    <Pressable hitSlop={8} disabled={busy || a.off} onPress={() => (tap(), onPress())} accessibilityRole="button" style={({ pressed }) => [st.pill, a.off && { opacity: 0.5 }, pressed && { opacity: 0.6 }]}>
      {busy ? <ActivityIndicator size="small" color={S.head} /> : null}
      <T w="semibold" size={14} lh={19} color={a.danger ? C.redText : '#fff'}>
        {label}
      </T>
    </Pressable>
  );
}

function RowView({ r, id, sid, first, speak }: { r: SRow; id: string; sid: string; first: boolean; speak: string }) {
  const { busy, voices } = useSettings();
  const on = busy.has(id);
  const line = (control: ReactNode, opts: { press?: () => void; detail?: string; chevron?: boolean; spin?: boolean } = {}) => (
    <Pressable
      disabled={!opts.press || on}
      onPress={opts.press && (() => (tap(), opts.press?.()))}
      accessibilityRole={opts.press ? 'button' : undefined}
      style={({ pressed }) => [st.row, r.off && { opacity: 0.5 }, pressed && opts.press && { backgroundColor: S.press }]}>
      {first ? null : <Rule left={inset(r)} />}
      <Lead r={r} />
      <Texts r={r} detail={opts.detail ?? r.detail} />
      {on && opts.spin !== false ? <ActivityIndicator size="small" color={S.muted} /> : null}
      {control}
      {opts.chevron ? <Chevron /> : null}
    </Pressable>
  );
  const value = (text: string, style?: StyleProp<TextStyle>, color: string = S.muted) => (
    <T size={15} lh={20} color={color} numberOfLines={1} style={[{ flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }, style]}>
      {text}
    </T>
  );

  switch (r.kind) {
    case 'info':
    case 'client': {
      const text = r.kind === 'client' ? `iPhone · ${Constants.expoConfig?.version ?? ''}`.trim() : r.value != null ? String(r.value) : '';
      if (!text) return line(null);
      // Too long for the right side: it sits under the name instead.
      if (text.length > 24) return line(null, { detail: text });
      const tone = r.tone && TONE[r.tone];
      return line(
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          {tone ? <View style={[st.dot, { backgroundColor: tone }]} /> : null}
          {value(text, r.mono ? { fontFamily: F.mono, fontSize: 13 } : undefined, tone || S.muted)}
        </View>,
      );
    }
    case 'toggle':
      return line(<Toggle value={!!r.value} label={r.label} onChange={(v) => (r.off || on ? null : apply(r, { value: v }, id))} />);
    case 'select':
    case 'voice':
    case 'number':
    case 'text':
    case 'order': {
      if (r.kind === 'voice' && !r.options) loadVoices();
      const mark = r.kind === 'select' ? r.options?.find((o) => o.value === ((r.value as string) ?? ''))?.logo : r.kind === 'order' ? r.items?.find((x) => x.on)?.logo : undefined;
      return line(<View style={st.value}>{hasLogo(mark) ? <Logo name={mark} size={17} /> : null}{value(valueText(r, voices))}</View>, {
        chevron: true,
        press: r.off ? undefined : () => router.push({ pathname: '/settings/edit', params: { sid, rid: id } }),
      });
    }
    case 'button':
      return line(<Pill a={r} busy={on} onPress={() => runAction({ ...r, label: r.button }, id, speak)} />, { spin: false });
    case 'link':
      return /^[a-z-]+$/.test(r.to || '') ? line(null, { press: () => goTo(r.to!), chevron: true }) : null;
    case 'meter':
      return (
        <View style={[st.row, { flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: 0 }]}>
          {first ? null : <Rule />}
          <Bar m={{ label: r.label, value: (r.value as number) ?? 0 }} text={r.text} strong />
        </View>
      );
    case 'item': {
      const acts = r.actions || [];
      const run = (a: Action, k: number) => runAction(a, `${id}:a${k}`, speak);
      const actBusy = acts.some((_, k) => busy.has(`${id}:a${k}`));
      const press = r.href ? () => Linking.openURL(r.href!) : acts.length > 1 ? async () => {
        const i = await sheet(r.label, acts);
        if (i != null) run(acts[i], i);
      } : undefined;
      return line(
        acts.length === 1 ? (
          <Pill a={acts[0]} busy={actBusy} onPress={() => run(acts[0], 0)} />
        ) : actBusy ? (
          <ActivityIndicator size="small" color={S.muted} />
        ) : acts.length > 1 ? (
          <Icon name="ellipsis" size={18} color={S.head} weight="semibold" />
        ) : r.href ? (
          <Icon name="arrow.up.right" size={14} color={S.head} weight="semibold" />
        ) : null,
        { press },
      );
    }
    default:
      return line(null);
  }
}

export const st = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingBottom: 6 },
  headBtn: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center' },
  unread: { position: 'absolute', left: 23, top: 31, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 42, marginHorizontal: 16, marginBottom: 24, paddingHorizontal: 13, borderRadius: 11, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field },
  searchInput: { flex: 1, height: 40, padding: 0, color: '#fff', fontFamily: F.regular, fontSize: 15 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  group: { marginHorizontal: 16, borderRadius: 14, borderCurve: 'continuous', backgroundColor: S.card, overflow: 'hidden' },
  foot: { paddingHorizontal: 16, paddingTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 16, paddingVertical: 11 },
  rule: { position: 'absolute', top: 0, right: 0, height: 1, backgroundColor: S.edge },
  lead: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badge: { height: 17, paddingHorizontal: 6, borderRadius: 9, backgroundColor: S.lift, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: S.lift, overflow: 'hidden' },
  note: { flexDirection: 'row', gap: 8, marginHorizontal: 16, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: S.field },
  tbtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  value: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1, maxWidth: '55%' },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: S.lift },
  toast: { position: 'absolute', left: 24, right: 24, bottom: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'center', paddingVertical: 11, paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#202125', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
});
