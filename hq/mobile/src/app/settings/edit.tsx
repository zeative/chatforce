import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { findRow, Header, Note, Rule, S, Search, st, SYMBOL, Toast, TONE, withUnit } from '@/components/settings';
import { Toggle } from '@/components/toggle';
import { hasLogo, Icon, Logo, T, tap } from '@/components/ui';
import { apply, say, useSettings, type Opt, type SRow } from '@/hq/settings';
import { C, F } from '@/theme';

// One setting on its own page: a list to choose from, a number, a text or an order. Choosing or saving goes back to the
// section, where the row spins until HQ or the agent server has answered.
export default function SettingsEdit() {
  const { sid, rid } = useLocalSearchParams<{ sid: string; rid: string }>();
  const { data } = useSettings();
  const row = findRow(data, sid, rid);
  if (!row)
    return (
      <View style={s.page}>
        <Header title="Settings" back />
        {data ? <Note text="This setting is gone" /> : <ActivityIndicator style={{ marginTop: 40 }} color={S.muted} />}
      </View>
    );
  if (row.kind === 'number') return <NumberPage r={row} id={rid} />;
  if (row.kind === 'text') return <TextPage r={row} id={rid} />;
  if (row.kind === 'order') return <OrderPage r={row} id={rid} />;
  return <ChoicePage r={row} id={rid} />;
}

function Page({ r, right, children }: { r: SRow; right?: ReactNode; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={s.page}>
      <Header title={r.kind === 'voice' ? `${r.label}'s voice` : r.label} back right={right} />
      <KeyboardAwareScrollView indicatorStyle="white" keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" bottomOffset={24} contentContainerStyle={{ paddingTop: 14, paddingBottom: insets.bottom + 90 }}>
        {children}
      </KeyboardAwareScrollView>
      <Toast />
    </View>
  );
}

function Save({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <Pressable hitSlop={12} disabled={!on} onPress={() => (tap(), onPress())} accessibilityRole="button" accessibilityState={{ disabled: !on }} style={({ pressed }) => [{ paddingHorizontal: 6 }, pressed && { opacity: 0.6 }]}>
      <T w="bold" size={16} lh={22} color={on ? S.accent : S.dim}>Save</T>
    </Pressable>
  );
}

function ChoicePage({ r, id }: { r: SRow; id: string }) {
  const { voices } = useSettings();
  const [q, setQ] = useState('');
  const value = (r.value as string) ?? '';
  let opts: Opt[] = r.options || [];
  if (r.kind === 'voice') {
    opts = r.options || voices || [];
    if (value && !opts.some((o) => o.value === value)) opts = [{ value, label: r.hint || value }, ...opts];
    opts = [{ value: '', label: 'None' }, ...opts];
  }
  const loading = r.kind === 'voice' && !r.options && voices == null;
  const query = q.trim().toLowerCase();
  const shown = query ? opts.filter((o) => `${o.label} ${o.hint || ''}`.toLowerCase().includes(query)) : opts;
  const marks = opts.some((o) => o.logo || o.icon);
  const pick = (o: Opt) => {
    if (o.value === value) return router.back();
    if (o.off) return say(o.hint || 'Add its key in Secrets first.', 'bad');
    tap();
    const v = o.value === '' && (r.kind === 'voice' || 'empty' in r) ? null : o.value;
    apply(r, { [r.valueKey || 'value']: v }, id);
    router.back();
  };
  return (
    <Page r={r}>
      {opts.length > 10 ? <Search value={q} onChange={setQ} /> : null}
      <View style={st.group}>
        {shown.map((o, i) => {
          return (
            <Pressable key={o.value} onPress={() => pick(o)} accessibilityRole="radio" accessibilityState={{ checked: o.value === value, disabled: o.off }} style={({ pressed }) => [st.row, pressed && { backgroundColor: S.press }]}>
              {i ? <Rule left={marks ? 54 : 16} /> : null}
              {marks ? <View style={st.lead}>{hasLogo(o.logo) ? <Logo name={o.logo} size={22} faint={o.off} /> : o.icon ? <Icon name={o.value === 'device' ? 'iphone' : SYMBOL[o.icon] ?? 'circle.fill'} size={20} color="#fff" /> : null}</View> : null}
              <View style={{ flex: 1, gap: 2 }}>
                <T w="medium" size={15} lh={20} color={o.off ? S.dim : '#fff'}>{o.label}</T>
                {o.off && o.hint ? <T size={13} lh={18} color={TONE.warn}>{o.hint}</T> : null}
              </View>
              <View style={[s.radio, o.value === value && { borderColor: C.accent }]}>{o.value === value ? <View style={s.radioDot} /> : null}</View>
            </Pressable>
          );
        })}
      </View>
      {loading ? <ActivityIndicator style={{ marginTop: 20 }} color={S.muted} /> : null}
      {query && !shown.length ? <T size={15} color={S.muted} style={{ textAlign: 'center' }}>Nothing matches. Try another word.</T> : null}
    </Page>
  );
}

function NumberPage({ r, id }: { r: SRow; id: string }) {
  const value = r.value as number;
  const [t, setT] = useState(String(value ?? ''));
  const n = Number(t.replace(',', '.'));
  const fits = t.trim() !== '' && Number.isFinite(n) && (r.min == null || n >= r.min) && (r.max == null || n <= r.max);
  const step = r.step || 1;
  const digits = (String(step).split('.')[1] || '').length;
  const nudge = (d: number) => {
    tap();
    const base = Number.isFinite(n) ? n : value;
    setT(String(Number(Math.min(r.max ?? Infinity, Math.max(r.min ?? -Infinity, base + d * step)).toFixed(digits))));
  };
  const send = (v: number | null) => (apply(r, { [r.valueKey || 'value']: v }, id), router.back());
  const save = () => (fits && n !== value ? send(n) : undefined);
  const range = `From ${r.min} to ${r.max}${withUnit(r.unit)}`;
  return (
    <Page r={r} right={<Save on={fits && n !== value} onPress={save} />}>
      <View style={[st.group, s.number]}>
        <Pressable onPress={() => nudge(-1)} disabled={fits && n <= (r.min ?? -Infinity)} accessibilityRole="button" accessibilityLabel="Less" style={({ pressed }) => [s.step, pressed && { opacity: 0.6 }]}>
          <Icon name="minus" size={16} color="#fff" weight="semibold" />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <TextInput value={t} onChangeText={setT} onSubmitEditing={save} keyboardType="decimal-pad" keyboardAppearance="dark" selectTextOnFocus selectionColor={C.accent} style={s.figure} accessibilityLabel={r.label} />
          {r.unit && r.unit !== '×' ? <T size={13} lh={18} color={S.muted}>{r.unit}</T> : null}
        </View>
        <Pressable onPress={() => nudge(1)} disabled={fits && n >= (r.max ?? Infinity)} accessibilityRole="button" accessibilityLabel="More" style={({ pressed }) => [s.step, pressed && { opacity: 0.6 }]}>
          <Icon name="plus" size={16} color="#fff" weight="semibold" />
        </Pressable>
      </View>
      <T size={13} lh={18} color={fits ? S.muted : C.redText} style={st.foot}>{range}</T>
      {r.def != null && value !== r.def ? (
        <View style={[st.group, { marginTop: 24 }]}>
          <Pressable onPress={() => (tap(), send(r.op === 'runtime.set' ? null : r.def!))} accessibilityRole="button" style={({ pressed }) => [st.row, pressed && { backgroundColor: S.press }]}>
            <T w="medium" size={15} lh={20} color="#fff" style={{ flex: 1 }}>Use the default</T>
            <T size={15} lh={20} color={S.muted}>{`${r.def}${withUnit(r.unit)}`}</T>
          </Pressable>
        </View>
      ) : null}
    </Page>
  );
}

function TextPage({ r, id }: { r: SRow; id: string }) {
  const start = (r.value as string) ?? '';
  const [v, setV] = useState(start);
  const dirty = v !== start;
  const save = async () => {
    // Stay on the page when it fails, so nothing you typed is lost.
    if (dirty && (await apply(r, { value: r.list ? v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : v.trim() }, id))) router.back();
  };
  return (
    <Page r={r} right={<Save on={dirty} onPress={save} />}>
      <TextInput
        value={v}
        onChangeText={setV}
        autoFocus={!r.multiline}
        placeholder={r.placeholder || ''}
        placeholderTextColor={S.dim}
        maxLength={r.max}
        multiline={r.multiline}
        scrollEnabled={false}
        returnKeyType={r.multiline ? 'default' : 'done'}
        onSubmitEditing={r.multiline ? undefined : save}
        autoCorrect={false}
        keyboardAppearance="dark"
        selectionColor={C.accent}
        style={[s.input, r.multiline && { minHeight: 160, paddingTop: 13, paddingBottom: 13, lineHeight: 23, textAlignVertical: 'top' }]}
        accessibilityLabel={r.label}
      />
    </Page>
  );
}

// An ordered list with a switch per entry: Claude accounts, voice-note transcribers. Each change is sent at once.
function OrderPage({ r, id }: { r: SRow; id: string }) {
  const busy = useSettings().busy.has(id);
  const items = r.items || [];
  const send = (list: typeof items) => {
    const order = list.filter((x) => x.on).map((x) => x.value);
    if (!order.length) return say('Keep at least one on.', 'bad');
    apply(r, r.op === 'account.order' ? { order } : { value: order }, id);
  };
  const move = (i: number, d: number) => {
    const next = items.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    tap();
    send(next);
  };
  const on = items.filter((x) => x.on);
  return (
    <Page r={r} right={busy ? <ActivityIndicator size="small" color={S.muted} style={{ marginRight: 8 }} /> : null}>
      <View style={[st.group, busy && { opacity: 0.6 }]} pointerEvents={busy ? 'none' : 'auto'}>
        {items.map((x, i) => (
          <View key={x.value} style={[st.row, { gap: 12 }]}>
            {i ? <Rule left={hasLogo(x.logo) ? 80 : 46} /> : null}
            <T w="semibold" size={15} lh={20} color={S.muted} style={{ width: 18, fontVariant: ['tabular-nums'] }}>{x.on ? String(on.indexOf(x) + 1) : '–'}</T>
            {hasLogo(x.logo) ? <Logo name={x.logo} size={22} faint={!x.on} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <T w="medium" size={15} lh={20} color={x.on ? '#fff' : S.muted}>{x.label}</T>
              {x.hint ? <T size={13} lh={18} color={TONE.warn}>{x.hint}</T> : null}
            </View>
            {([-1, 1] as const).map((d) => {
              const end = d < 0 ? i === 0 : i === items.length - 1;
              return (
                <Pressable key={d} hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }} disabled={end} onPress={() => move(i, d)} style={[s.arrow, end && { opacity: 0.25 }]} accessibilityRole="button" accessibilityLabel={`Move ${x.label} ${d < 0 ? 'up' : 'down'}`}>
                  <Icon name={d < 0 ? 'chevron.up' : 'chevron.down'} size={14} color={S.head} weight="semibold" />
                </Pressable>
              );
            })}
            <Toggle value={x.on} label={`Use ${x.label}`} onChange={(v) => send(items.map((y, k) => (k === i ? { ...y, on: v } : y)))} />
          </View>
        ))}
      </View>
    </Page>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: S.sheet },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: S.dim, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.accent },
  number: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  step: { width: 44, height: 44, borderRadius: 22, backgroundColor: S.lift, alignItems: 'center', justifyContent: 'center' },
  figure: { alignSelf: 'stretch', padding: 0, textAlign: 'center', color: '#fff', fontFamily: F.bold, fontSize: 28, fontVariant: ['tabular-nums'] },
  input: { marginHorizontal: 16, minHeight: 50, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field, color: '#fff', fontFamily: F.regular, fontSize: 16 },
  arrow: { width: 24, height: 28, alignItems: 'center', justifyContent: 'center' },
});
