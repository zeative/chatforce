// Draws the server's settings sections (see hq/settings.ts). On iOS they look the way Discord's phone settings do: a
// small heading over a rounded card, white icons, and lines that start under the text. On Android they are Material's
// segmented rows. Either way a row has one shape, its name on the left and its value, switch or button on the right,
// and no explanations; anything that needs choosing or typing opens its own page
// (app/settings/{edit,form,choose,catalog}.tsx).
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as Speech from 'expo-speech';
import { useRef, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, TextInput, View, type StyleProp, type TextStyle, type ViewInstance, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import Animated, { FadeInDown, FadeOutDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { choose, confirm, type Anchor } from '@/ask';
import { Loading } from '@/components/loading';
import { useScrolled } from '@/components/scrolled';
import { Toggle } from '@/components/toggle';
import { TopBar } from '@/components/topbar';
import { Avatar, hasLogo, Icon, Logo, Press, T, tap } from '@/components/ui';
import { openForm } from '@/hq/forms';
import { apply, loadVoices, say, speakCloud, useSettings, type Action, type Card, type CatalogItem, type Meter, type Opt, type Settings, type SRow } from '@/hq/settings';
import { iconOf, type IconName } from '@/icons';
import { android, ios } from '@/platform';
import { failed } from '@/store';
import { C, F, S, TILES, TONE, Z } from '@/theme';

export { S, TONE } from '@/theme';

// ---------- doing ----------
// Runs an action from a row: plays a sample, opens another page, a picker or a form, or asks first and sends it. `pop` is
// how many pages a form closes when it's saved (a form opened from a picker takes the picker with it), `about` the row
// it belongs to, `more` what else can be done with that row.
export async function runAction(a: Action, rowId: string, speak: string, { pop = 1, about = '', more, leave }: { pop?: number; about?: string; more?: { action: Action; rowId: string }[]; leave?: () => void } = {}) {
  if (a.client === 'speak-sample') {
    const text = 'Hi, this is the CEO. The release is ready, and the team checked it twice.';
    if (speak === 'device') return Speech.speak(text);
    return speakCloud(text, 'ceo', 'sample').catch((e) => (failed(e), say(e instanceof Error ? e.message : String(e), 'bad')));
  }
  if (a.command) {
    if (await confirm({ title: a.title || a.label || 'Run this on your server', text: a.command, ok: 'Copy', cancel: 'Close' })) {
      await Clipboard.setStringAsync(a.command);
      say('Copied.');
    }
    return;
  }
  if (a.catalog) return router.push({ pathname: '/settings/catalog', params: { name: a.catalog } });
  if (a.to) return goTo(a.to);
  if (a.inputs?.length) return openForm({ action: a, rowId, pop, about, more });
  // Nothing is deleted or removed without asking, also when the server forgot to say so.
  const ask = a.confirm || (a.danger ? `${[a.label || a.button || 'Continue', about].filter(Boolean).join(' ')}?` : null);
  if (ask && !(await confirm({ title: ask, ok: a.danger ? a.label || 'OK' : 'Continue', danger: a.danger }))) return;
  leave?.();
  if (pop > 1) router.back();
  return apply(a, {}, rowId);
}
// Another settings page; a project ("p/<slug>") lives on Home, not here.
const goTo = (to: string) => (/^[a-z-]+$/.test(to) ? router.push({ pathname: '/settings/[id]', params: { id: to } }) : undefined);

// ---------- a page ----------
type PageProps = {
  title: string;
  // The first page of a sheet closes with ✕ on iOS; a form does on Android.
  kind?: 'first' | 'page' | 'form';
  badge?: number;
  lead?: ReactNode;
  right?: ReactNode;
  // Android: what takes the title's place in the bar (a search field).
  center?: ReactNode;
  // Has text boxes further down, which have to stay above the keyboard.
  typing?: boolean;
  scroll?: Ref<KeyboardAwareScrollViewRef>;
  // Android: the page's main action, floating at the bottom.
  fab?: { label: string; icon: IconName; onPress: () => void } | null;
  toast?: boolean;
  bottom?: number;
  gap?: number;
  children: ReactNode;
};
export function Page({ title, kind = 'page', badge, lead, right, center, typing, scroll, fab, toast = true, bottom = 90, gap, children }: PageProps) {
  const insets = useSafeAreaInsets();
  const { over, down, ...onScroll } = useScrolled();
  const inside = { paddingTop: android ? 4 : 14, paddingBottom: insets.bottom + (android ? (fab ? 88 : 24) : bottom), gap };
  return (
    <View style={{ flex: 1, backgroundColor: S.sheet }}>
      {android ? <TopBar title={title} lead={lead} center={center} right={right} over={over} close={kind === 'form'} /> : <Header title={title} back={kind !== 'first'} badge={badge} right={right} />}
      {typing ? (
        <KeyboardAwareScrollView ref={scroll} {...onScroll} indicatorStyle="white" keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" bottomOffset={24} contentContainerStyle={inside}>
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <ScrollView {...onScroll} indicatorStyle="white" keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={inside}>
          {children}
        </ScrollView>
      )}
      {toast || fab ? <Floor fab={fab} small={down} toast={toast} /> : null}
    </View>
  );
}

// What floats over the bottom of a page: the answer to the last change and, on Android, the page's main button, which
// moves up for it.
function Floor({ fab, small, toast }: { fab?: PageProps['fab']; small: boolean; toast: boolean }) {
  const insets = useSafeAreaInsets();
  if (!android) return toast ? <Toast /> : null;
  return (
    <View pointerEvents="box-none" style={[st.floor, { bottom: insets.bottom + 12 }]}>
      {fab ? (
        <Animated.View layout={LinearTransition.duration(200)} style={{ alignSelf: 'flex-end', marginBottom: 4 }}>
          <Press onPress={fab.onPress} accessibilityRole="button" accessibilityLabel={fab.label} onAccent style={[st.fab, small && { paddingRight: 16 }]}>
            <Icon name={fab.icon} size={24} color={C.ink} />
            {small ? null : <T w="bold" size={16} lh={24} color={C.ink}>{fab.label}</T>}
          </Press>
        </Animated.View>
      ) : null}
      {toast ? <Toast /> : null}
    </View>
  );
}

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
// Android: a section's first picker ("Add provider") is the page's floating button.
export const mainOf = (cards: Card[]) => (android ? (cards.find((c) => c.button?.catalog)?.button ?? null) : null);

export function Cards({ cards, sid, q }: { cards: Card[]; sid: string; q?: string }) {
  const { data } = useSettings();
  const speak = data?.hq.speak || 'device';
  const query = (q || '').trim().toLowerCase();
  const main = mainOf(cards);
  return (
    <>
      {cards.map((c, ci) => {
        if (c.kind === 'note') return query ? null : <Note key={ci} text={c.text || ''} warn={c.tone === 'warn'} action={c.button} />;
        const rows = (c.rows || []).map((r, i) => ({ r, id: rowId(sid, c, r, i) })).filter(({ r }) => r.kind !== 'keys' && r.kind !== 'swatches' && r.kind !== 'pair' && (!query || rowText(r).includes(query) || (c.title || '').toLowerCase().includes(query)));
        if (query && !rows.length) return null;
        const button = c.button === main ? null : c.button;
        // The page already says it.
        const title = android && ci === 0 && c.title === data?.nav.flatMap((g) => g.items).find((x) => x.id === sid)?.title ? null : c.title;
        if (!title && !button && !rows.length) return null;
        const none = !c.rows?.length && !query ? c.empty : null;
        return (
          <View key={ci} style={{ marginTop: ci && !android ? 24 : 0 }}>
            {button && !title && !rows.length ? (
              <View style={[st.group, android && { marginTop: 8 }]}>
                <ActionRow a={button} id={`${sid}:${c.title}:btn`} speak={speak} />
              </View>
            ) : title || button ? (
              <View style={st.head}>
                <Heading>
                  {title || ''}
                  {c.count ? <T size={14} lh={19} color={S.dim}>{`  ${c.count}`}</T> : null}
                </Heading>
                {button ? <TextButton a={button} id={`${sid}:${c.title}:btn`} speak={speak} /> : null}
              </View>
            ) : android ? (
              <View style={{ height: 8 }} />
            ) : null}
            {rows.length ? (
              <View style={st.group}>
                {rows.map(({ r, id }, i) => (
                  <RowView key={id} r={r} id={id} sid={sid} first={i === 0} speak={speak} />
                ))}
              </View>
            ) : none ? (
              <T size={android ? 15 : 14} lh={20} color={android ? C.muted : S.muted} style={{ paddingHorizontal: 16 }}>{none}</T>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <T w={android ? 'semibold' : 'medium'} size={14} lh={android ? 20 : 19} color={S.head} style={{ flex: 1 }} accessibilityRole="header">
      {children}
    </T>
  );
}

// The line between two rows on iOS; it starts where the text does and runs to the card's edge. Android's rows stand apart.
export const Rule = ({ left = 16 }: { left?: number }) => (android ? null : <View style={[st.rule, { left }]} pointerEvents="none" />);

// The top of an iOS sheet (Settings, the avatar editor): ✕ closes the sheet, ← goes back to the list. The badge is your
// unread activity. Elsewhere the screen starts under the status bar.
export function Header({ title, back, badge, right }: { title: string; back?: boolean; badge?: number; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  if (android) return <TopBar title={title} close={!back} right={right} />;
  return (
    <View style={[st.header, { paddingTop: ios ? 14 : insets.top + 6 }]}>
      <Press hitSlop={8} onPress={() => (tap(), router.back())} style={st.headBtn} down={0.6} accessibilityRole="button" accessibilityLabel={back ? 'Back' : 'Close'}>
        <Icon name={back ? 'back' : 'close'} size={back ? 20 : 17} color={S.head} weight="medium" />
        {badge ? (
          <View style={st.unread}>
            <T w="bold" size={11} lh={16} color="#fff">{badge > 99 ? '99' : String(badge)}</T>
          </View>
        ) : null}
      </Press>
      <T w="bold" size={17} lh={23} color="#fff" numberOfLines={1} style={{ flex: 1 }} accessibilityRole="header">
        {title}
      </T>
      {right}
    </View>
  );
}

// The button that finishes a page, at the end of its bar: orange text on iOS, a filled button on Android.
export function Done({ label, on, busy, color = S.accent, onPress }: { label: string; on: boolean; busy?: boolean; color?: string; onPress: () => void }) {
  if (android)
    return (
      <Press disabled={!on || busy} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: !on, busy }} onAccent={on} style={[st.fill, !on && { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
        {busy ? <ActivityIndicator size="small" color={on ? C.ink : S.muted} /> : null}
        <T w="bold" size={14} lh={20} color={on ? C.ink : C.muted}>{label}</T>
      </Press>
    );
  if (busy) return <ActivityIndicator size="small" color={S.head} style={{ marginRight: 12 }} />;
  return (
    <Press hitSlop={12} disabled={!on} onPress={() => (tap(), onPress())} accessibilityRole="button" accessibilityState={{ disabled: !on }} style={{ paddingHorizontal: 6 }} down={0.6}>
      <T w="bold" size={16} lh={22} color={on ? color : S.dim}>{label}</T>
    </Press>
  );
}

export function Search({ value, onChange, placeholder = 'Search', style, inBar, autoFocus, onSubmit }: { value: string; onChange: (v: string) => void; placeholder?: string; style?: StyleProp<ViewStyle>; inBar?: boolean; autoFocus?: boolean; onSubmit?: () => void }) {
  return (
    <View style={[st.search, inBar && { height: 48, marginHorizontal: 0, marginRight: 12, marginBottom: 0, borderRadius: 24 }, style]}>
      {inBar ? null : <Icon name="search" size={android ? 24 : 16} color={android ? C.sub : S.head} />}
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={S.muted}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        autoFocus={autoFocus}
        onSubmitEditing={onSubmit}
        selectionColor={C.accent}
        cursorColor={C.accent}
        keyboardAppearance="dark"
        style={st.searchInput}
        accessibilityLabel={placeholder}
      />
      {value ? (
        <Press round hitSlop={12} onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel="Clear search">
          <Icon name={android ? 'close' : 'clear'} size={android ? 24 : 16} color={android ? C.sub : S.dim} />
        </Press>
      ) : null}
    </View>
  );
}

export function Note({ text, warn, action }: { text: string; warn?: boolean; action?: Action | null }) {
  return (
    <View style={[st.note, warn && { backgroundColor: 'rgba(240,178,50,0.1)' }]}>
      {warn ? <Icon name="warn" size={15} color={TONE.warn} style={{ marginTop: 2 }} /> : null}
      <T size={14} lh={19} color={warn ? TONE.warn : S.muted} style={{ flex: 1 }}>
        {text}
      </T>
      {action ? (
        <Press hitSlop={10} onPress={() => (tap(), runAction(action, 'note', 'device'))} accessibilityRole="button" down={0.6}>
          <T w="bold" size={14} lh={19} color={warn ? TONE.warn : S.accent}>{action.label || action.button}</T>
        </Press>
      ) : null}
    </View>
  );
}
// What went wrong, over a form or in place of a page.
export function Problem({ text }: { text: string }) {
  return (
    <View style={[st.note, { backgroundColor: 'rgba(229,57,61,0.14)' }]} accessibilityLiveRegion="assertive" accessibilityRole="alert">
      <Icon name="bad" size={16} color={C.redText} style={{ marginTop: 2 }} />
      <T size={14} lh={19} color={C.redText} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}
export function Waiting({ text }: { text: string }) {
  return (
    <View style={st.note} accessibilityLiveRegion="polite">
      <ActivityIndicator size="small" color={S.muted} />
      <T size={14} lh={19} color={S.muted} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}
export const Empty = ({ text = 'Nothing matches. Try another word.' }: { text?: string }) => <T size={15} color={android ? C.muted : S.muted} style={{ textAlign: 'center', marginTop: android ? 32 : 24, paddingHorizontal: 24 }}>{text}</T>;
export const Wait = () => <Loading color={S.muted} />;

// The answer to the last change: a pill over the bottom of an iOS page, a snackbar on Android.
function Toast() {
  const { notice } = useSettings();
  if (!notice) return null;
  const good = notice.tone === 'ok';
  if (android)
    return (
      <Animated.View key={notice.id} entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(100)} style={st.snack} accessibilityLiveRegion="polite">
        <Icon name={good ? 'ok' : 'bad'} size={20} color={good ? '#14723c' : '#b3261e'} />
        <T w="semibold" size={14} lh={20} color={C.ink} style={{ flex: 1 }}>{notice.text}</T>
      </Animated.View>
    );
  return (
    <Animated.View key={notice.id} entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)} style={st.toast} pointerEvents="none">
      <Icon name={good ? 'ok' : 'bad'} size={16} color={good ? TONE.ok : C.redText} />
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
    <Press hitSlop={8} disabled={on || a.off} onPress={() => (tap(), runAction(a, id, speak))} accessibilityRole="button" style={st.tbtn} down={0.6}>
      {on ? <ActivityIndicator size="small" color={S.muted} /> : null}
      <T w={android ? 'bold' : 'semibold'} size={android ? 14 : 15} lh={20} color={a.off ? S.dim : a.danger ? C.redText : S.accent}>
        {a.label || a.button}
      </T>
    </Press>
  );
}

// "Get a key": opens the provider's own page in the browser.
export function LinkButton({ label, href }: { label: string; href: string }) {
  if (android)
    return (
      <Press onPress={() => Linking.openURL(href)} accessibilityRole="link" style={st.link}>
        <Icon name="outside" size={18} color={C.accent} />
        <T w="bold" size={14} lh={20} color={C.accent}>{label}</T>
      </Press>
    );
  return (
    <View style={st.group}>
      <Press onPress={() => (tap(), Linking.openURL(href))} accessibilityRole="link" style={st.row} down={S.press}>
        <T w="semibold" size={15} lh={20} color={S.accent} style={{ flex: 1 }}>{label}</T>
        <Icon name="outside" size={14} color={S.accent} weight="semibold" />
      </Press>
    </View>
  );
}

// A card that is only a button ("Add secret"): the whole row is the button.
// `leave` lets go of the form it sits in, once the question is answered.
export function ActionRow({ a, id, speak, about, leave }: { a: Action; id: string; speak: string; about?: string; leave?: () => void }) {
  const on = useSettings().busy.has(id);
  const color = a.off ? S.dim : a.danger ? C.redText : S.accent;
  return (
    <Press disabled={on || a.off} onPress={() => (tap(), runAction(a, id, speak, { about, leave, pop: leave ? 2 : 1 }))} accessibilityRole="button" style={st.row} down={S.press}>
      {android && leave ? <Icon name={actionIcon(a)} size={24} color={color} /> : null}
      <T w={android ? 'medium' : 'semibold'} size={Z.name.size} lh={Z.name.lh} color={color} style={{ flex: 1 }}>
        {a.label || a.button}
      </T>
      {on ? <ActivityIndicator size="small" color={S.muted} /> : null}
    </Press>
  );
}

// ---------- rows ----------
function Lead({ r }: { r: SRow }) {
  if (r.avatar) return <Avatar id={r.avatar} size={android ? 40 : 28} />;
  if (hasLogo(r.logo))
    return (
      <View style={st.lead}>
        <Logo name={r.logo} size={android ? 24 : 22} faint={r.status === 'off'} />
      </View>
    );
  if (r.icon)
    return (
      <View style={st.lead}>
        <Icon name={iconOf(r.icon)} size={android ? 24 : 20} color={r.status && !android ? TONE[r.status] : '#fff'} />
      </View>
    );
  if (r.kind === 'item' && !android) return <View style={[st.dot, { backgroundColor: TONE[r.status || 'off'] }]} />;
  return null;
}

// Where a row's text starts, so its line can start there too.
const inset = (r: SRow) => 16 + (r.avatar ? 28 + 14 : r.icon || hasLogo(r.logo) ? 24 + 14 : r.kind === 'item' ? 8 + 14 : 0);
const loud = (b?: string | null) => b === 'In use' || b === 'This device';

function Texts({ r, detail }: { r: SRow; detail?: string | null }) {
  // On Android the fact under the name carries the colour of how it stands, since there is no coloured icon.
  const tint = android && r.kind === 'item' && (r.status === 'bad' || r.status === 'warn') ? (r.status === 'bad' ? C.redText : C.amber) : S.muted;
  return (
    <View style={{ flex: 1, minWidth: 0, gap: android ? 0 : 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <T w="medium" size={Z.name.size} lh={Z.name.lh} color="#fff" style={r.mono ? { fontFamily: F.mono, fontSize: 14 } : undefined}>
          {r.label}
        </T>
        {r.badge && (!android || (r.kind === 'item' && r.value != null && r.value !== '')) ? (
          <View style={[st.badge, loud(r.badge) && { backgroundColor: C.accent }]}>
            <T w="bold" size={10.5} lh={16} color={loud(r.badge) ? C.ink : S.muted}>
              {r.badge}
            </T>
          </View>
        ) : null}
      </View>
      {detail ? (
        <T size={Z.sub.size} lh={Z.sub.lh} color={tint} numberOfLines={android && r.value != null && r.kind === 'item' ? 1 : 2}>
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
        <T w={strong ? 'medium' : 'regular'} size={strong ? Z.name.size : 13} lh={strong ? Z.name.lh : 17} color={strong ? '#fff' : S.muted}>{m.label}</T>
        <T size={13} lh={17} color={C.sub} style={{ fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' }}>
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

// iOS points on with an arrow; on Android the whole row is the button.
export const Chevron = () => (android ? null : <Icon name="next" size={14} color={S.head} weight="semibold" />);

// A small button inside a row.
export function Pill({ a, busy, onPress }: { a: Action; busy: boolean; onPress: () => void }) {
  const label = a.button || a.label;
  return (
    <Press hitSlop={8} disabled={busy || a.off} onPress={() => (tap(), onPress())} accessibilityRole="button" style={[st.pill, a.off && { opacity: 0.5 }]} down={0.6}>
      {busy ? <ActivityIndicator size="small" color={S.head} /> : null}
      <T w={android ? 'bold' : 'semibold'} size={14} lh={19} color={a.danger ? C.redText : '#fff'}>
        {label}
      </T>
    </Press>
  );
}

export const Radio = ({ on }: { on: boolean }) => <View style={[st.radio, on && { borderColor: C.accent }]}>{on ? <View style={st.radioDot} /> : null}</View>;
export const Checkbox = ({ on }: { on: boolean }) => <View style={[st.check, on && { backgroundColor: C.accent, borderColor: C.accent }]}>{on ? <Icon name="check" size={android ? 16 : 12} color={C.ink} weight="heavy" /> : null}</View>;

// A list to choose one thing from. Options that name a group ("Claude Code", "OpenRouter") get a card under its name.
export function Options({ options, value, onPick }: { options: Opt[]; value: string; onPick: (o: Opt) => void }) {
  const marks = options.some((o) => o.logo || o.icon || o.avatar);
  const groups: { title: string; items: Opt[] }[] = [];
  for (const o of options) {
    const title = o.group ?? '';
    if (groups.at(-1)?.title !== title) groups.push({ title, items: [] });
    groups.at(-1)!.items.push(o);
  }
  return (
    <View style={{ gap: android ? 0 : 24 }}>
      {groups.map((g, gi) => (
        <View key={`${g.title}${gi}`}>
          {g.title ? (
            <View style={st.head}>
              <Heading>{g.title}</Heading>
            </View>
          ) : null}
          <View style={st.group} accessibilityRole="radiogroup">
            {g.items.map((o, i) => (
              <Press key={o.value} onPress={() => onPick(o)} accessibilityRole="radio" accessibilityState={{ checked: o.value === value, disabled: o.off }} style={st.row} down={S.press}>
                {i ? <Rule left={marks ? 54 : 16} /> : null}
                {marks ? <View style={[st.lead, !!o.avatar && { width: 28, height: 28 }]}>{o.avatar ? <Avatar id={o.avatar} size={28} /> : hasLogo(o.logo) ? <Logo name={o.logo} size={android ? 24 : 22} faint={o.off} /> : o.icon ? <Icon name={o.value === 'device' ? 'phone' : iconOf(o.icon)} size={android ? 24 : 20} color="#fff" /> : null}</View> : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <T w="medium" size={Z.name.size} lh={Z.name.lh} color={o.off ? S.dim : '#fff'}>{o.label}</T>
                  {o.off && o.hint ? <T size={Z.sub.size} lh={Z.sub.lh} color={TONE.warn}>{o.hint}</T> : null}
                </View>
                <Radio on={o.value === value} />
              </Press>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

// One thing in a picker (app/settings/catalog.tsx): its logo, its name, and whether you have it already.
export function PickRow({ item, first, onPress }: { item: CatalogItem; first: boolean; onPress: () => void }) {
  return (
    <Press onPress={() => (tap(), onPress())} accessibilityRole="button" style={st.row} down={S.press}>
      {first ? null : <Rule left={54} />}
      <View style={st.lead}>
        {hasLogo(item.logo) ? <Logo name={item.logo} size={24} /> : item.emoji ? <T size={20} lh={26} allowFontScaling={false}>{item.emoji}</T> : <Icon name={item.icon ? iconOf(item.icon) : 'plug'} size={android ? 24 : 20} color="#fff" />}
      </View>
      <T w="medium" size={Z.name.size} lh={Z.name.lh} color="#fff" numberOfLines={1} style={{ flex: 1 }}>{item.label}</T>
      {item.added ? <T size={Z.value.size} lh={Z.value.lh} color={S.muted}>Added</T> : null}
      <Chevron />
    </Press>
  );
}

// What an action's icon would be, for Android's menus.
export function actionIcon(a: Action): IconName {
  const op = a.op ?? '';
  const l = (a.label ?? a.button ?? '').toLowerCase();
  if (a.command) return 'terminal';
  if (/delete|remove|discard/.test(l) || /\.delete$/.test(op)) return op.startsWith('member') ? 'signOut' : 'trash';
  if (/let go|sign out|disconnect/.test(l)) return 'signOut';
  if (/test|check/.test(l)) return 'test';
  if (/turn|start|stop|pause|resume/.test(l)) return 'power';
  if (/restart|bring|back/.test(l)) return 'refresh';
  if (/who|access/.test(l)) return 'team';
  if (/key|token|secret|replace/.test(l)) return 'key';
  if (/use/.test(l)) return 'check';
  return 'edit';
}

// What can be done with a row: `run` one, or `open` the list to pick from. What a tap on the row would do comes first and
// what can't be undone last.
function actionsOf(r: SRow, id: string, speak: string, busy: ReadonlySet<string>) {
  const list = r.actions ?? [];
  const idOf = (k: number) => `${id}:a${k}`;
  const edit = list.findIndex((a) => /^edit$/i.test(a.label ?? ''));
  const run = (k: number, more?: boolean) => runAction(list[k], idOf(k), speak, { about: r.label, more: more ? list.map((action, j) => ({ action, rowId: idOf(j) })).filter(({ action }) => action.danger && action !== list[k]) : undefined });
  const open = async (from?: Anchor) => {
    const order = list.map((_, k) => k);
    if (android) order.sort((a, b) => Number(!!list[a].danger) - Number(!!list[b].danger) || Number(b === edit) - Number(a === edit));
    const i = await choose(r.label, order.map((k) => ({ label: list[k].label || list[k].button || '', danger: list[k].danger, icon: actionIcon(list[k]) })), from);
    if (i != null) run(order[i]);
  };
  return { list, edit, run, open, busy: list.some((_, k) => busy.has(idOf(k))) };
}

// Android: the three dots at the end of a row, which open its menu right there.
function Dots({ label, onPress }: { label: string; onPress: (from: Anchor) => void }) {
  const box = useRef<ViewInstance>(null);
  return (
    <View ref={box} collapsable={false} style={{ marginRight: -14, marginLeft: -8 }}>
      <Press round onPress={() => box.current?.measureInWindow((x, y, w, h) => onPress({ x, y, w, h }))} accessibilityRole="button" accessibilityLabel={`More for ${label}`} style={st.dots}>
        <Icon name="more" size={24} color="#fff" />
      </Press>
    </View>
  );
}

function RowView({ r, id, sid, first, speak }: { r: SRow; id: string; sid: string; first: boolean; speak: string }) {
  const { busy, voices } = useSettings();
  const on = busy.has(id);
  const acts = actionsOf(r, id, speak, busy);
  const line = (control: ReactNode, opts: { press?: () => void; detail?: string; chevron?: boolean; spin?: boolean; flip?: () => void } = {}) => (
    <Press
      // A row that only holds a switch or a button isn't something to land on itself; its switch is.
      accessible={!!opts.press}
      accessibilityActions={opts.flip && [{ name: 'flip', label: r.value ? 'Turn off' : 'Turn on' }]}
      onAccessibilityAction={opts.flip}
      disabled={!opts.press || on}
      onPress={opts.press && (() => (tap(), opts.press?.()))}
      accessibilityRole={opts.press ? 'button' : undefined}
      style={[st.row, android && !!(opts.detail ?? r.detail) && { minHeight: 72 }, r.off && { opacity: 0.5 }]}
      down={opts.press ? S.press : undefined}>
      {first ? null : <Rule left={inset(r)} />}
      <Lead r={r} />
      <Texts r={r} detail={opts.detail ?? r.detail} />
      {on && opts.spin !== false ? <ActivityIndicator size="small" color={S.muted} /> : null}
      {control}
      {opts.chevron ? <Chevron /> : null}
    </Press>
  );
  const value = (text: string, style?: StyleProp<TextStyle>, color: string = S.muted) => (
    <T size={Z.value.size} lh={Z.value.lh} color={color} numberOfLines={1} style={[{ flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }, style]}>
      {text}
    </T>
  );

  switch (r.kind) {
    case 'info':
    case 'client': {
      const text = r.kind === 'client' ? `${android ? 'Android' : 'iPhone'} · ${Constants.expoConfig?.version ?? ''}`.trim() : r.value != null ? String(r.value) : '';
      if (!text) return line(null);
      // Too long for the right side: it sits under the name instead.
      if (text.length > 24) return line(null, { detail: text });
      const tone = r.tone && TONE[r.tone];
      return line(
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          {tone && !android ? <View style={[st.dot, { backgroundColor: tone }]} /> : null}
          {value(text, r.mono ? { fontFamily: F.mono, fontSize: 13 } : undefined, tone || S.muted)}
        </View>,
      );
    }
    case 'toggle': {
      const set = (v: boolean) => void (r.off || on ? null : apply(r, { [r.valueKey || 'value']: v }, id));
      const flip = <Toggle value={!!r.value} label={r.label} onChange={set} />;
      if (!r.actions?.length) return line(flip);
      // It opens and it switches: the row opens what else can be done, the switch stands apart.
      return line(
        <>
          {acts.busy ? <ActivityIndicator size="small" color={S.muted} /> : null}
          {android ? <View style={st.cut} /> : <Icon name="more" size={18} color={S.head} weight="semibold" />}
          {flip}
        </>,
        { press: () => acts.open(), flip: () => set(!r.value) },
      );
    }
    case 'select':
    case 'voice':
    case 'number':
    case 'text':
    case 'order': {
      if (r.kind === 'voice' && !r.options) loadVoices();
      const mark = r.kind === 'select' ? r.options?.find((o) => o.value === ((r.value as string) ?? ''))?.logo : r.kind === 'order' ? r.items?.find((x) => x.on)?.logo : undefined;
      return line(
        <View style={st.value}>
          {hasLogo(mark) ? <Logo name={mark} size={android ? 18 : 17} /> : null}
          {value(valueText(r, voices))}
        </View>,
        { chevron: true, press: r.off ? undefined : () => router.push({ pathname: '/settings/edit', params: { sid, rid: id } }) },
      );
    }
    case 'button':
      return line(<Pill a={r} busy={on} onPress={() => runAction({ ...r, label: r.button }, id, speak)} />, { spin: false });
    case 'link':
      return /^[a-z-]+$/.test(r.to || '') ? line(null, { press: () => goTo(r.to!), chevron: true }) : null;
    case 'meter':
      return (
        <View style={[st.row, { flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: 0 }, android && { minHeight: 72 }]}>
          {first ? null : <Rule />}
          <Bar m={{ label: r.label, value: (r.value as number) ?? 0 }} text={r.text} strong />
        </View>
      );
    case 'item': {
      const { list, edit, run, open } = acts;
      const mark = hasLogo(r.valueLogo) ? <Logo name={r.valueLogo} size={18} /> : null;
      const said = r.value != null && r.value !== '' ? String(r.value) : '';
      // On Android a badge that has nothing to compete with is the row's value.
      const side = said || (android && r.badge) ? <View style={[st.value, { maxWidth: '45%' }]}>{mark}{value(said || r.badge!)}</View> : null;
      const press = r.href ? () => Linking.openURL(r.href!) : android && edit >= 0 ? () => run(edit, true) : list.length > 1 ? () => open() : undefined;
      if (android)
        return line(
          <>
            {side}
            {acts.busy ? <ActivityIndicator size="small" color={C.accent} style={{ marginHorizontal: 2 }} /> : null}
            {acts.busy ? null : list.length === 1 && edit < 0 ? (
              <Pill a={list[0]} busy={false} onPress={() => run(0)} />
            ) : list.length > 1 ? (
              <Dots label={r.label} onPress={open} />
            ) : r.href && !list.length ? (
              <Icon name="outside" size={20} color={S.muted} />
            ) : null}
          </>,
          { press },
        );
      return line(
        <>
          {side}
          {list.length === 1 ? (
            <Pill a={list[0]} busy={acts.busy} onPress={() => run(0)} />
          ) : acts.busy ? (
            <ActivityIndicator size="small" color={S.muted} />
          ) : list.length > 1 ? (
            <Icon name="more" size={18} color={S.head} weight="semibold" />
          ) : r.href ? (
            <Icon name="outside" size={14} color={S.head} weight="semibold" />
          ) : null}
        </>,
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
  search: android
    ? { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, marginHorizontal: 16, marginBottom: 4, paddingHorizontal: 16, borderRadius: 28, backgroundColor: C.raised }
    : { flexDirection: 'row', alignItems: 'center', gap: 10, height: 42, marginHorizontal: 16, marginBottom: 24, paddingHorizontal: 13, borderRadius: 11, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field },
  searchInput: { flex: 1, height: android ? 48 : 40, padding: 0, color: '#fff', fontFamily: F.regular, fontSize: android ? 16 : 15 },
  head: android ? { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20, marginTop: 20, marginBottom: 8, paddingHorizontal: 16 } : { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  group: { marginHorizontal: 16, borderRadius: 14, borderCurve: 'continuous', backgroundColor: S.card, overflow: 'hidden', ...TILES.group },
  foot: { paddingHorizontal: 16, paddingTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 16, paddingVertical: android ? 6 : 11, ...TILES.row },
  rule: { position: 'absolute', top: 0, right: 0, height: 1, backgroundColor: S.edge },
  lead: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  cut: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.14)' },
  dots: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  badge: { height: 17, paddingHorizontal: 6, borderRadius: 9, backgroundColor: S.lift, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: S.lift, overflow: 'hidden' },
  note: { flexDirection: 'row', gap: 8, marginHorizontal: 16, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: android ? C.raised : S.field },
  tbtn: android ? { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, marginVertical: -10, marginRight: -12, paddingHorizontal: 12, borderRadius: 20 } : { flexDirection: 'row', alignItems: 'center', gap: 6 },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, minHeight: 40, marginLeft: 14, paddingHorizontal: 12, borderRadius: 20 },
  value: { flexDirection: 'row', alignItems: 'center', gap: android ? 8 : 7, flexShrink: 1, maxWidth: '55%' },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 32, paddingHorizontal: android ? 16 : 14, borderRadius: 16, backgroundColor: S.lift },
  radio: { width: android ? 20 : 22, height: android ? 20 : 22, borderRadius: 11, borderWidth: 2, borderColor: android ? S.muted : S.dim, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: android ? 10 : 12, height: android ? 10 : 12, borderRadius: 6, backgroundColor: C.accent },
  check: android
    ? { width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: S.muted, alignItems: 'center', justifyContent: 'center' }
    : { width: 22, height: 22, borderRadius: 7, borderCurve: 'continuous', borderWidth: 2, borderColor: S.dim, alignItems: 'center', justifyContent: 'center' },
  fill: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, marginLeft: 8, marginRight: 12, paddingHorizontal: 20, borderRadius: 20, backgroundColor: C.accent },
  floor: { position: 'absolute', left: 16, right: 16 },
  fab: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingLeft: 16, paddingRight: 20, borderRadius: 16, backgroundColor: C.accent, elevation: 3 },
  snack: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 12, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, backgroundColor: '#e6e6e9', elevation: 6 },
  toast: { position: 'absolute', left: 24, right: 24, bottom: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'center', paddingVertical: 11, paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#202125', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
});
