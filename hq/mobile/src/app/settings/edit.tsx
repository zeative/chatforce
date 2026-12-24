import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { Done, Empty, findRow, Note, Options, Page, Rule, S, Search, st, TONE, Wait, withUnit } from '@/components/settings';
import { TextField } from '@/components/textfield';
import { Toggle } from '@/components/toggle';
import { hasLogo, Icon, Logo, Press, T, tap } from '@/components/ui';
import { apply, say, useSettings, type Opt, type SRow } from '@/hq/settings';
import { android } from '@/platform';
import { C, F, Z } from '@/theme';

// One setting on its own page: a list to choose from, a number, a text or an order. Choosing or saving goes back to the
// section, where the row spins until the server or the agent server has answered.
export default function SettingsEdit() {
  const { sid, rid } = useLocalSearchParams<{ sid: string; rid: string }>();
  const { data } = useSettings();
  const row = findRow(data, sid, rid);
  if (!row)
    return (
      <Page title="Settings" toast={false}>
        {data ? <Note text="This setting is gone" /> : <Wait />}
      </Page>
    );
  if (row.kind === 'number') return <NumberPage r={row} id={rid} />;
  if (row.kind === 'text') return <TextPage r={row} id={rid} />;
  if (row.kind === 'order') return <OrderPage r={row} id={rid} />;
  return <ChoicePage r={row} id={rid} />;
}

function Setting({ r, right, children }: { r: SRow; right?: ReactNode; children: ReactNode }) {
  return (
    <Page title={r.kind === 'voice' ? `${r.label}'s voice` : r.label} right={right} typing>
      {children}
    </Page>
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
  const shown = query ? opts.filter((o) => `${o.label} ${o.group ?? ''} ${o.hint ?? ''}`.toLowerCase().includes(query)) : opts;
  const pick = (o: Opt) => {
    if (o.value === value) return router.back();
    if (o.off) return say(o.hint || 'Add its key first.', 'bad');
    tap();
    const v = o.value === '' && (r.kind === 'voice' || 'empty' in r) ? null : o.value;
    apply(r, { [r.valueKey || 'value']: v }, id);
    router.back();
  };
  return (
    <Setting r={r}>
      {opts.length > 10 ? <Search value={q} onChange={setQ} /> : null}
      <Options options={shown} value={value} onPick={pick} />
      {loading ? <Wait /> : null}
      {query && !shown.length ? <Empty /> : null}
    </Setting>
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
    <Setting r={r} right={<Done label="Save" on={fits && n !== value} onPress={save} />}>
      <View style={[st.group, s.number]}>
        <Press onPress={() => nudge(-1)} disabled={fits && n <= (r.min ?? -Infinity)} accessibilityRole="button" accessibilityLabel="Less" style={s.step} down={0.6}>
          <Icon name="minus" size={android ? 24 : 16} color={C.text} weight="semibold" />
        </Press>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <TextInput value={t} onChangeText={setT} onSubmitEditing={save} keyboardType="decimal-pad" keyboardAppearance="dark" selectTextOnFocus selectionColor={C.accent} style={s.figure} accessibilityLabel={r.label} />
          {r.unit && r.unit !== '×' ? <T size={13} lh={18} color={S.muted}>{r.unit}</T> : null}
        </View>
        <Press onPress={() => nudge(1)} disabled={fits && n >= (r.max ?? Infinity)} accessibilityRole="button" accessibilityLabel="More" style={s.step} down={0.6}>
          <Icon name="plus" size={android ? 24 : 16} color={C.text} weight="semibold" />
        </Press>
      </View>
      <T size={13} lh={18} color={fits ? S.muted : C.red} style={st.foot}>{range}</T>
      {r.def != null && value !== r.def ? (
        <View style={[st.group, { marginTop: 24 }]}>
          <Press onPress={() => (tap(), send(r.op === 'runtime.set' ? null : r.def!))} accessibilityRole="button" style={st.row} down={S.press}>
            <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>Use the default</T>
            <T size={Z.value.size} lh={Z.value.lh} color={S.muted}>{`${r.def}${withUnit(r.unit)}`}</T>
          </Press>
        </View>
      ) : null}
    </Setting>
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
    <Setting r={r} right={<Done label="Save" on={dirty} onPress={save} />}>
      {android ? (
        <TextField label={r.label} box={{ marginTop: 12 }} value={v} onChangeText={setV} autoFocus={!r.multiline} placeholder={r.placeholder || ''} maxLength={r.max} multiline={r.multiline} onSubmitEditing={r.multiline ? undefined : save} />
      ) : (
        <TextInput
          value={v}
          onChangeText={setV}
          autoFocus={!r.multiline}
          placeholder={r.placeholder || ''}
          placeholderTextColor={S.muted}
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
      )}
    </Setting>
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
    <Setting r={r} right={busy ? <ActivityIndicator size="small" color={S.muted} style={{ marginRight: 8 }} /> : null}>
      <View style={[st.group, busy && { opacity: 0.6 }]} pointerEvents={busy ? 'none' : 'auto'}>
        {items.map((x, i) => (
          <View key={x.value} style={[st.row, { gap: android ? 8 : 12 }]}>
            {i ? <Rule left={hasLogo(x.logo) ? 80 : 46} /> : null}
            <T w="semibold" size={15} lh={20} color={S.muted} style={{ width: 18, fontVariant: ['tabular-nums'] }}>{x.on ? String(on.indexOf(x) + 1) : '–'}</T>
            {hasLogo(x.logo) ? <Logo name={x.logo} size={22} faint={!x.on} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <T w="medium" size={Z.name.size} lh={Z.name.lh} color={x.on ? C.text : S.muted}>{x.label}</T>
              {x.hint ? <T size={13} lh={18} color={TONE.warn}>{x.hint}</T> : null}
            </View>
            {([-1, 1] as const).map((d) => {
              const end = d < 0 ? i === 0 : i === items.length - 1;
              return (
                <Press key={d} round hitSlop={android ? undefined : { top: 10, bottom: 10, left: 4, right: 4 }} disabled={end} onPress={() => move(i, d)} style={[s.arrow, end && { opacity: 0.25 }]} accessibilityRole="button" accessibilityLabel={`Move ${x.label} ${d < 0 ? 'up' : 'down'}`}>
                  <Icon name={d < 0 ? 'up' : 'down'} size={android ? 24 : 14} color={S.head} weight="semibold" />
                </Press>
              );
            })}
            <Toggle value={x.on} label={`Use ${x.label}`} onChange={(v) => send(items.map((y, k) => (k === i ? { ...y, on: v } : y)))} />
          </View>
        ))}
      </View>
    </Setting>
  );
}

const s = StyleSheet.create({
  number: { flexDirection: 'row', alignItems: 'center', padding: 12, ...(android ? { marginTop: 8, backgroundColor: C.raised } : {}) },
  step: { width: 44, height: 44, borderRadius: 22, backgroundColor: S.lift, alignItems: 'center', justifyContent: 'center' },
  figure: { alignSelf: 'stretch', padding: 0, textAlign: 'center', color: C.text, fontFamily: F.semibold, fontSize: 28, fontVariant: ['tabular-nums'] },
  input: { marginHorizontal: 16, minHeight: 50, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field, color: C.text, fontFamily: F.regular, fontSize: 16 },
  arrow: { width: android ? 40 : 24, height: android ? 48 : 28, alignItems: 'center', justifyContent: 'center' },
});
