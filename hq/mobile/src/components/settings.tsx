// Draws HQ's settings sections (see hq/settings.ts) as iOS grouped lists: a card is a group with an uppercase heading
// and a footnote, a row is a label and a hint on the left and its control on the right.
import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as Speech from 'expo-speech';
import type { SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { Picker } from '@/components/picker';
import { Toggle } from '@/components/toggle';
import { Avatar, Icon, T, tap } from '@/components/ui';
import { apply, loadVoices, say, speakCloud, useSettings, type Action, type Card, type Meter, type SRow } from '@/hq/settings';
import { failed } from '@/store';
import { C, F } from '@/theme';

// The web's Lucide names → SF Symbols.
export const SYMBOL: Record<string, SFSymbol> = {
  gear: 'gearshape',
  paint: 'paintpalette',
  chat: 'bubble.left',
  bell: 'bell',
  keyboard: 'keyboard',
  mic: 'mic',
  cpu: 'cpu',
  sparkle: 'sparkles',
  play: 'play',
  wrench: 'wrench.adjustable',
  clock: 'clock',
  folder: 'folder',
  branch: 'arrow.triangle.branch',
  server: 'server.rack',
  lock: 'lock',
  key: 'key',
  tool: 'hammer',
  info: 'info.circle',
  archive: 'archivebox',
  user: 'person',
  plug: 'powerplug',
  book: 'book',
  phone: 'iphone',
  monitor: 'desktopcomputer',
  hash: 'number',
  check: 'checkmark',
  x: 'xmark',
};
const TONE = { ok: '#5fd08d', warn: '#f0c25e', bad: C.redText, off: '#6b6d73' } as const;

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
      const v = await ask(f.label, f.hint || '', f.secret, f.value ?? '');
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
export const rowText = (r: SRow) => [r.label, r.hint, typeof r.value === 'string' ? r.value : '', r.sub].filter(Boolean).join(' ').toLowerCase();

export function Cards({ cards, sid, q }: { cards: Card[]; sid: string; q?: string }) {
  const { data } = useSettings();
  const speak = data?.hq.speak || 'device';
  const query = (q || '').trim().toLowerCase();
  return (
    <>
      {cards.map((c, ci) => {
        if (c.kind === 'note') return query ? null : <Note key={ci} text={c.text || ''} warn={c.tone === 'warn'} />;
        const rows = (c.rows || []).filter((r) => r.kind !== 'keys' && r.kind !== 'swatches' && (!query || rowText(r).includes(query) || (c.title || '').toLowerCase().includes(query)));
        if (query && !rows.length) return null;
        const key = `${sid}:${c.title}`;
        return (
          <View key={ci} style={{ marginTop: ci ? 26 : 8 }}>
            {c.title || c.button ? (
              <View style={st.head}>
                <T w="bold" size={12} lh={16} color={C.muted} style={{ flex: 1, letterSpacing: 0.3 }}>
                  {(c.title || '').toUpperCase()}
                  {c.count ? `  ${c.count}` : ''}
                </T>
                {c.button ? <TextButton a={c.button} id={`${key}:btn`} speak={speak} /> : null}
              </View>
            ) : null}
            {rows.length ? (
              <View style={st.group}>
                {rows.map((r, i) => (
                  <RowView key={`${r.id || r.label}:${i}`} r={r} id={`${key}:${r.id || r.label}:${i}`} first={i === 0} speak={speak} />
                ))}
              </View>
            ) : null}
            {c.note && !query ? (
              <T size={13} lh={18} color={C.muted} style={st.foot}>
                {c.note}
              </T>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

export function Note({ text, warn }: { text: string; warn?: boolean }) {
  return (
    <View style={[st.note, warn && { backgroundColor: 'rgba(240,178,50,0.1)' }]}>
      {warn ? <Icon name="exclamationmark.triangle" size={15} color={TONE.warn} style={{ marginTop: 2 }} /> : null}
      <T size={14} lh={19} color={warn ? TONE.warn : C.muted} style={{ flex: 1 }}>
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
      {on ? <ActivityIndicator size="small" color={C.muted} /> : null}
      <T w="semibold" size={15} lh={20} color={a.off ? C.dim : a.danger ? C.redText : C.accent}>
        {a.label || a.button}
      </T>
    </Pressable>
  );
}

// ---------- rows ----------
function Lead({ r }: { r: SRow }) {
  if (r.avatar) return <Avatar id={r.avatar} size={30} />;
  if (r.icon) return (
    <View style={st.tile}>
      <Icon name={SYMBOL[r.icon] ?? 'circle'} size={15} color={r.status ? TONE[r.status] : C.icon} />
    </View>
  );
  if (r.kind === 'item') return <View style={[st.dot, { backgroundColor: TONE[r.status || 'off'] }]} />;
  return null;
}

function Texts({ r, hint = r.hint }: { r: SRow; hint?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <T w="medium" size={16} lh={21} color={C.text} style={r.mono ? { fontFamily: F.mono, fontSize: 14 } : undefined}>
          {r.label}
        </T>
        {r.badge ? (
          <View style={[st.badge, (r.badge === 'In use' || r.badge === 'This device') && { backgroundColor: C.accent }]}>
            <T w="bold" size={10.5} lh={16} color={r.badge === 'In use' || r.badge === 'This device' ? C.ink : C.muted}>
              {r.badge}
            </T>
          </View>
        ) : null}
      </View>
      {hint ? (
        <T size={13} lh={18} color={C.muted}>
          {hint}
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
function Bar({ m, text }: { m: Meter; text?: string }) {
  const v = Math.max(0, Math.min(100, m.value));
  const color = v >= 95 ? C.red : v >= 80 ? C.amber : TONE.ok;
  return (
    <View style={{ marginTop: 6, gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <T size={13} lh={17} color={C.muted}>{m.label}</T>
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

function RowView({ r, id, first, speak }: { r: SRow; id: string; first: boolean; speak: string }) {
  const { busy, voices } = useSettings();
  const [bump, setBump] = useState(0);
  const on = busy.has(id);
  const change = (v: unknown) => apply(r, { [r.valueKey || 'value']: v }, id);
  const spin = on ? <ActivityIndicator size="small" color={C.muted} /> : null;
  const line = (control: React.ReactNode, opts: { press?: () => void; hint?: string; chevron?: boolean } = {}) => (
    <Pressable disabled={!opts.press || on} onPress={opts.press && (() => (tap(), opts.press?.()))} style={({ pressed }) => [st.row, !first && st.rule, r.off && { opacity: 0.5 }, pressed && opts.press && { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
      <Lead r={r} />
      <Texts r={r} hint={opts.hint} />
      {spin}
      {control}
      {opts.chevron ? <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" /> : null}
    </Pressable>
  );

  switch (r.kind) {
    case 'info':
    case 'client': {
      const value = r.kind === 'client' ? `iPhone · ${Constants.expoConfig?.version ?? ''}`.trim() : r.value != null && r.value !== '' ? String(r.value) : null;
      if (!value) return line(null);
      const tone = r.tone && TONE[r.tone];
      return line(
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '55%' }}>
          {tone ? <View style={[st.dot, { width: 7, height: 7, backgroundColor: tone }]} /> : null}
          <T size={15} lh={20} color={tone || C.muted} style={[{ textAlign: 'right', flexShrink: 1 }, r.mono && { fontFamily: F.mono, fontSize: 13 }]} numberOfLines={2}>
            {value}
          </T>
        </View>,
      );
    }
    case 'toggle':
      return line(<Toggle value={!!r.value} label={r.label} onChange={(v) => (r.off || on ? null : apply(r, { value: v }, id))} />);
    case 'select': {
      const opts = r.options || [];
      const cur = opts.find((o) => o.value === ((r.value as string) ?? ''));
      return line(
        <Picker
          key={bump}
          label={r.label}
          value={(r.value as string) ?? ''}
          disabled={on || r.off}
          options={opts.map((o) => ({ value: o.value, label: o.off && o.value !== r.value ? `${o.label} (no key)` : o.label }))}
          onChange={(v) => {
            const o = opts.find((x) => x.value === v);
            if (o?.off) return setBump((n) => n + 1), say(o.hint || 'Add its key in Secrets first.', 'bad');
            change(v === '' && 'empty' in r ? r.empty : v);
          }}
        />,
        { hint: [r.hint, cur?.hint].filter(Boolean).join(' ') || undefined },
      );
    }
    case 'voice': {
      if (!r.options) loadVoices();
      let opts = r.options || voices || [];
      if (r.value && !opts.some((o) => o.value === r.value)) opts = [{ value: r.value as string, label: r.hint || (r.value as string) }, ...opts];
      return line(<Picker label={`${r.label}'s voice`} value={(r.value as string) || ''} disabled={on} options={[{ value: '', label: 'None' }, ...opts]} onChange={(v) => apply(r, { value: v || null }, id)} />, {
        hint: r.engine === 'elevenlabs' && !r.options && voices == null ? 'Loading voices…' : r.hint,
      });
    }
    case 'number': {
      const value = r.value as number;
      const edit = async () => {
        const msg = `From ${r.min} to ${r.max}${r.unit || ''}.${r.def != null ? ` Default ${r.def}${r.unit || ''}.` : ''}`;
        const v = ios
          ? await new Promise<string | null>((res) =>
              Alert.prompt(r.label, msg, [
                { text: 'Cancel', style: 'cancel', onPress: () => res(null) },
                ...(r.def != null && value !== r.def ? [{ text: 'Default', onPress: () => res('__default__') }] : []),
                { text: 'Save', isPreferred: true, onPress: (t?: string) => res(t ?? '') },
              ], 'plain-text', String(value ?? ''), 'decimal-pad'),
            )
          : await ask(r.label, msg, false, String(value ?? ''));
        if (v == null) return;
        if (v === '__default__') return change(r.op === 'runtime.set' ? null : r.def);
        const n = Number(v.replace(',', '.'));
        if (!Number.isFinite(n) || n === value) return;
        if ((r.min != null && n < r.min) || (r.max != null && n > r.max)) return say(`Use ${r.min} to ${r.max}.`, 'bad');
        change(n);
      };
      return line(
        <T size={15} lh={20} color={C.muted} style={{ fontVariant: ['tabular-nums'] }}>
          {`${value ?? ''}${r.unit ? (r.unit === '×' ? '×' : ` ${r.unit}`) : ''}`}
        </T>,
        { press: edit, chevron: true },
      );
    }
    case 'text':
      return <TextRow r={r} id={id} first={first} busy={on} />;
    case 'button':
      return line(<TextButton a={{ ...r, label: r.button }} id={id} speak={speak} />);
    case 'link':
      return /^[a-z-]+$/.test(r.to || '') ? line(null, { press: () => goTo(r.to!), chevron: true }) : null;
    case 'meter':
      return (
        <View style={[st.row, !first && st.rule, { display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 0 }]}>
          <Bar m={{ label: r.label, value: (r.value as number) ?? 0 }} text={r.text} />
        </View>
      );
    case 'order':
      return <OrderRow r={r} id={id} first={first} busy={on} />;
    case 'item': {
      const acts = r.actions || [];
      const run = (a: Action, k: number) => runAction(a, `${id}:a${k}`, speak);
      const actBusy = acts.some((_, k) => busy.has(`${id}:a${k}`));
      const press = r.href ? () => Linking.openURL(r.href!) : acts.length > 1 ? async () => {
        const i = await sheet(r.label, acts);
        if (i != null) run(acts[i], i);
      } : undefined;
      return line(
        <>
          {actBusy ? <ActivityIndicator size="small" color={C.muted} /> : null}
          {acts.length === 1 ? (
            <Pressable hitSlop={8} disabled={actBusy || acts[0].off} onPress={() => (tap(), run(acts[0], 0))} style={({ pressed }) => [st.pill, pressed && { opacity: 0.6 }]}>
              <T w="semibold" size={13} lh={17} color={acts[0].danger ? C.redText : C.text}>
                {acts[0].label}
              </T>
            </Pressable>
          ) : acts.length > 1 ? (
            <Icon name="ellipsis.circle" size={20} color={C.icon} />
          ) : r.href ? (
            <Icon name="arrow.up.right" size={13} color={C.dim} weight="semibold" />
          ) : null}
        </>,
        { press },
      );
    }
    default:
      return line(null);
  }
}

function TextRow({ r, id, first, busy }: { r: SRow; id: string; first: boolean; busy: boolean }) {
  const start = (r.value as string) ?? '';
  const [v, setV] = useState(start);
  const [was, setWas] = useState(start);
  // The server's value changed (saved here or elsewhere): take it, unless you're mid-edit.
  if (start !== was) {
    setWas(start);
    if (v === was) setV(start);
  }
  const dirty = v !== start;
  const save = () => apply(r, { value: r.list ? v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : v.trim() }, id);
  return (
    <View style={[st.row, !first && st.rule, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
      <Texts r={r} />
      <View style={{ flexDirection: 'row', alignItems: r.multiline ? 'flex-end' : 'center', gap: 8 }}>
        <TextInput
          value={v}
          onChangeText={setV}
          editable={!busy}
          placeholder={r.placeholder || ''}
          placeholderTextColor={C.dim}
          maxLength={r.max}
          multiline={r.multiline}
          returnKeyType={r.multiline ? 'default' : 'done'}
          onSubmitEditing={r.multiline ? undefined : () => dirty && save()}
          autoCorrect={false}
          selectionColor={C.accent}
          style={[st.input, r.multiline && { minHeight: 76, paddingTop: 9, textAlignVertical: 'top' }]}
          accessibilityLabel={r.label}
        />
        {dirty || busy ? (
          <Pressable disabled={busy} onPress={() => (tap(), save())} style={({ pressed }) => [st.save, pressed && { opacity: 0.7 }]}>
            {busy ? <ActivityIndicator size="small" color={C.ink} /> : <T w="bold" size={14} lh={18} color={C.ink}>Save</T>}
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

// An ordered list with a switch per entry: Claude accounts, voice-note transcribers.
function OrderRow({ r, id, first, busy }: { r: SRow; id: string; first: boolean; busy: boolean }) {
  const items = r.items || [];
  const send = (list: typeof items) => {
    const order = list.filter((x) => x.on).map((x) => x.value);
    if (!order.length) return say('Keep at least one on.', 'bad');
    apply(r, r.op === 'account.order' ? { order } : { value: order }, id);
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    tap();
    send(next);
  };
  let n = 0;
  return (
    <View style={[st.row, !first && st.rule, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }, busy && { opacity: 0.6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Texts r={r} />
        {busy ? <ActivityIndicator size="small" color={C.muted} /> : null}
      </View>
      {items.map((x, i) => {
        if (x.on) n++;
        return (
          <View key={x.value} style={[st.orderItem, !x.on && { opacity: 0.55 }]}>
            <T w="heavy" size={15} lh={20} color={x.on ? C.accentText : C.muted} style={{ width: 18, fontVariant: ['tabular-nums'] }}>
              {x.on ? String(n) : '–'}
            </T>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T w="semibold" size={15} lh={20} color={C.text}>{x.label}</T>
              {x.hint ? <T size={12} lh={16} color={TONE.warn}>{x.hint}</T> : null}
            </View>
            <Pressable hitSlop={6} disabled={busy || i === 0} onPress={() => move(i, -1)} style={[st.arrow, i === 0 && { opacity: 0.3 }]} accessibilityLabel={`Move ${x.label} up`}>
              <Icon name="chevron.up" size={13} color={C.icon} weight="semibold" />
            </Pressable>
            <Pressable hitSlop={6} disabled={busy || i === items.length - 1} onPress={() => move(i, 1)} style={[st.arrow, i === items.length - 1 && { opacity: 0.3 }]} accessibilityLabel={`Move ${x.label} down`}>
              <Icon name="chevron.down" size={13} color={C.icon} weight="semibold" />
            </Pressable>
            <Toggle value={x.on} label={`Use ${x.label}`} onChange={(v) => (busy ? null : send(items.map((y, k) => (k === i ? { ...y, on: v } : y))))} />
          </View>
        );
      })}
    </View>
  );
}

export const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 32, paddingBottom: 8, minHeight: 24 },
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden' },
  foot: { paddingHorizontal: 32, paddingTop: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 16, paddingVertical: 10 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
  tile: { width: 30, height: 30, borderRadius: 8, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badge: { height: 16, paddingHorizontal: 6, borderRadius: 8, backgroundColor: C.raised, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#3a3b41', overflow: 'hidden' },
  note: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginTop: 8, padding: 14, borderRadius: 14, backgroundColor: C.deep },
  tbtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30 },
  pill: { height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: C.raised, justifyContent: 'center' },
  input: { flex: 1, minHeight: 38, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.deep, color: C.text, fontFamily: F.regular, fontSize: 16 },
  save: { height: 38, minWidth: 64, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  orderItem: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingLeft: 12, paddingRight: 8, borderRadius: 10, backgroundColor: C.raised },
  arrow: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: 24, right: 24, bottom: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'center', paddingVertical: 11, paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#3a3b41', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
});
