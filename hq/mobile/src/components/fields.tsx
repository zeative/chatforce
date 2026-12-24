// The inputs of a form, as the server describes them (Input in hq/settings.ts). Typing happens in place; choosing opens
// its own page. What a hidden input holds is kept while the form is open, and never sent.
import { Fragment, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import { PeopleList, useTeam } from '@/components/people';
import { Chevron, Heading, LinkButton, Rule, S, st } from '@/components/settings';
import { TextField } from '@/components/textfield';
import { Toggle } from '@/components/toggle';
import { hasLogo, Icon, Logo, Press, T, tap } from '@/components/ui';
import { openChoice, openEmoji, openPeople } from '@/hq/forms';
import type { Action, Input, InputType, Pair } from '@/hq/settings';
import type { IconName } from '@/icons';
import { android } from '@/platform';
import { useWorld } from '@/store';
import { C, Z } from '@/theme';

export type Values = Record<string, unknown>;

export const typeOf = (i: Input): InputType => i.type ?? (i.secret ? 'secret' : i.multiline ? 'multiline' : 'text');
const EMPTY: Record<InputType, () => unknown> = { text: () => '', secret: () => '', multiline: () => '', select: () => '', emoji: () => '', toggle: () => false, people: () => 'all', pairs: () => [], list: () => [] };
export const startOf = (inputs: Input[]): Values => Object.fromEntries(inputs.map((i) => [i.key, i.value ?? (typeOf(i) === 'select' ? (i.options?.[0]?.value ?? '') : EMPTY[typeOf(i)]())]));

// The ones that count right now: an input can depend on another one's value, which can itself be hidden.
export function shown(inputs: Input[], values: Values): Input[] {
  const by = new Map(inputs.map((i) => [i.key, i]));
  const on = (i: Input, depth = 0): boolean => {
    if (!i.when || depth > 8) return true;
    const p = by.get(i.when.key);
    return (!p || on(p, depth + 1)) && values[i.when.key] === i.when.is;
  };
  return inputs.filter((i) => on(i));
}

const text = (v: unknown) => String(v ?? '');
const pairs = (v: unknown) => (Array.isArray(v) ? (v as Pair[]) : []);
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
// What was typed next to a list's plus but not added yet; saving adds it.
const draft = (key: string) => `+${key}`;
const rows = {
  pairs: (v: unknown) => pairs(v).map((p) => ({ name: p.name.trim(), value: p.value })).filter((p) => p.name || p.value),
  list: (v: unknown) => [...new Set(list(v).map((x) => x.trim()).filter(Boolean))],
};

export function toSend(inputs: Input[], values: Values): Values {
  const out: Values = {};
  for (const i of shown(inputs, values)) {
    const v = values[i.key];
    const t = typeOf(i);
    if (t === 'secret') {
      const s = text(v).replace(/^\s+|\s+$/g, '');
      // Left empty, a saved secret stays as it is.
      if (s || !i.set) out[i.key] = s;
    } else if (t === 'multiline') out[i.key] = text(v).replace(/\s+$/, '');
    else if (t === 'pairs') out[i.key] = rows.pairs(v);
    else if (t === 'list') out[i.key] = rows.list([...list(v), text(values[draft(i.key)])]);
    else if (t === 'toggle' || t === 'people') out[i.key] = v;
    else out[i.key] = text(v).trim();
  }
  return out;
}

// What's wrong, by input. An empty object means it can be sent.
export function check(inputs: Input[], values: Values): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of shown(inputs, values)) {
    const t = typeOf(i);
    const v = values[i.key];
    if (t === 'toggle' || t === 'people' || t === 'select') continue;
    if (t === 'pairs') {
      const p = rows.pairs(v);
      if (!p.length && !i.optional) out[i.key] = 'Add at least one.';
      else if (p.some((x) => !x.name)) out[i.key] = 'Every line needs a name.';
      continue;
    }
    if (t === 'list') {
      if (!rows.list([...list(v), text(values[draft(i.key)])]).length && !i.optional) out[i.key] = 'Add at least one.';
      continue;
    }
    const s = text(v).trim();
    if (!s) {
      // Before there was `optional`, only a label could be left empty.
      if (!i.optional && !(t === 'secret' && i.set) && i.key !== 'label') out[i.key] = `${i.label} is empty.`;
    } else if (i.max && s.length > i.max) out[i.key] = `Up to ${i.max} characters.`;
    else if (i.pattern && !fits(i.pattern, s)) out[i.key] = i.error || i.hint || `${i.label} doesn't fit.`;
  }
  return out;
}
// Everything that has to be filled in is, so the form's button can wake up. Whether it fits is said when it's pressed.
export const ready = (inputs: Input[], values: Values) =>
  shown(inputs, values).every((i) => {
    if (i.optional || i.key === 'label' || (i.set && typeOf(i) === 'secret')) return true;
    const t = typeOf(i);
    if (t === 'list') return rows.list([...list(values[i.key]), text(values[draft(i.key)])]).length > 0;
    if (t === 'pairs') return rows.pairs(values[i.key]).length > 0;
    return t === 'toggle' || t === 'people' || t === 'select' || !!text(values[i.key]).trim();
  });
function fits(pattern: string, s: string) {
  try {
    return new RegExp(pattern, 'u').test(s);
  } catch {
    return true;
  }
}

type Props = { inputs: Input[]; values: Values; errors: Record<string, string>; busy: boolean; link?: Action['link']; onChange: (key: string, v: unknown) => void; onPlace: (key: string, y: number) => void; onDone: () => void };

// Rows that show a value and open a page, or carry a switch.
const isRow = (i: Input) => ['toggle', 'select', 'people'].includes(typeOf(i));
// Android leads a settings row with an icon; these inputs have an obvious one.
const LEAD: Record<string, IconName> = { model: 'sparkle', tools: 'wrench', access: 'users', heavy: 'tool', region: 'globe', enabled: 'plug' };

export function Fields({ inputs, values, errors, busy, link, onChange, onPlace, onDone }: Props) {
  const reduce = useReducedMotion();
  const on = shown(inputs, values);
  // Nothing but who it's for: the list itself, not a row that opens it.
  const who = on.length === 1 && typeOf(on[0]) === 'people' ? on[0] : null;
  // Rows next to each other share a card; an emoji sits beside the name it belongs to.
  const blocks: Input[][] = [];
  for (const i of on) {
    const last = blocks.at(-1);
    if (last && isRow(i) && isRow(last[0])) last.push(i);
    else if (last?.length === 1 && typeOf(i) === 'text' && typeOf(last[0]) === 'emoji') last.push(i);
    else if (last?.length === 1 && typeOf(i) === 'emoji' && typeOf(last[0]) === 'text') last.unshift(i);
    else blocks.push([i]);
  }
  // One line of text and nothing after it: the keyboard's own button saves.
  const typed = on.filter((i) => ['text', 'secret'].includes(typeOf(i)));
  const only = typed.length === 1 && !on.some((i) => ['multiline', 'pairs', 'list'].includes(typeOf(i)));
  // "Get a key" belongs under the key.
  const keyed = blocks.findIndex((b) => b.some((i) => typeOf(i) === 'secret'));
  const one = (i: Input, first: boolean, box?: object) => (
    <Field
      key={i.key}
      i={i}
      value={values[i.key]}
      typing={text(values[draft(i.key)])}
      error={errors[i.key]}
      busy={busy}
      box={box}
      onChange={(v) => onChange(i.key, v)}
      onTyping={(v) => onChange(draft(i.key), v)}
      onDone={only ? onDone : undefined}
      autoFocus={first && only}
    />
  );
  if (who)
    return (
      <View style={busy && { opacity: 0.55 }} pointerEvents={busy ? 'none' : 'auto'}>
        <PeopleList value={values[who.key] === 'all' ? 'all' : list(values[who.key])} onChange={(v) => onChange(who.key, v)} />
      </View>
    );
  return (
    <>
      {blocks.map((b, bi) => (
        <Animated.View key={b[0].key} layout={reduce ? undefined : LinearTransition.duration(200)} entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={busy && { opacity: 0.55 }} pointerEvents={busy ? 'none' : 'auto'} onLayout={(e) => b.forEach((i) => onPlace(i.key, e.nativeEvent.layout.y))}>
          {isRow(b[0]) ? (
            <View style={st.group}>
              {b.map((i, n) => (
                <RowField key={i.key} i={i} first={n === 0} icon={android && b.every((x) => LEAD[x.key]) ? LEAD[i.key] : undefined} value={values[i.key]} onChange={(v) => onChange(i.key, v)} />
              ))}
            </View>
          ) : b.length === 2 ? (
            <View style={{ flexDirection: 'row' }}>
              {one(b[0], false)}
              {one(b[1], false, { flex: 1, ...(android ? { marginLeft: 8 } : { marginLeft: -20 }) })}
            </View>
          ) : (
            one(b[0], bi === 0)
          )}
          {link && bi === (keyed < 0 ? blocks.length - 1 : keyed) ? (
            <View style={{ marginTop: android ? 4 : 12, marginBottom: android ? -8 : 0 }}>
              <LinkButton label={link.label} href={link.href} />
            </View>
          ) : null}
        </Animated.View>
      ))}
    </>
  );
}

function RowField({ i, first, icon, value, onChange }: { i: Input; first: boolean; icon?: IconName; value: unknown; onChange: (v: unknown) => void }) {
  const { people } = useWorld();
  const team = useTeam();
  const t = typeOf(i);
  const lead = icon ? <Icon name={icon} size={24} color={C.text} /> : null;
  const name = <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>{i.label}</T>;
  if (t === 'toggle')
    return (
      <View style={st.row}>
        {first ? null : <Rule />}
        {lead}
        {name}
        <Toggle value={!!value} label={i.label} onChange={onChange} />
      </View>
    );
  const picked = value === 'all' ? team : list(value);
  const o = i.options?.find((x) => x.value === value);
  const says = t === 'people' ? (value === 'all' ? 'Everyone' : picked.length ? picked.map((k) => people[k]?.name ?? k).join(', ') : 'Nobody') : (o?.label ?? text(value));
  const open = () => {
    tap();
    if (t === 'people') openPeople({ title: i.label, value: value === 'all' ? 'all' : picked, pick: onChange });
    else openChoice({ title: i.label, options: i.options ?? [], value: text(value), pick: onChange });
  };
  return (
    <Press onPress={open} accessibilityRole="button" accessibilityLabel={`${i.label}, ${says}`} style={st.row} down={S.press}>
      {first ? null : <Rule />}
      {lead}
      {name}
      <View style={st.value}>
        {hasLogo(o?.logo) ? <Logo name={o.logo} size={android ? 18 : 17} /> : null}
        <T size={Z.value.size} lh={Z.value.lh} color={S.muted} numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }}>{says}</T>
      </View>
      <Chevron />
    </Press>
  );
}

type FieldProps = { i: Input; value: unknown; typing: string; error?: string; busy: boolean; box?: object; onChange: (v: unknown) => void; onTyping: (v: string) => void; onDone?: () => void; autoFocus?: boolean };
function Field({ i, value, typing, error, busy, box, onChange, onTyping, onDone, autoFocus }: FieldProps) {
  const t = typeOf(i);
  if (t === 'pairs') return <Pairs value={pairs(value)} label={i.label} error={error} onChange={onChange} />;
  if (t === 'list') return <List value={list(value)} typing={typing} i={i} error={error} onChange={onChange} onTyping={onTyping} />;
  if (t === 'emoji') return <Emoji value={text(value)} label={i.label} onChange={onChange} />;
  if (t === 'secret') return <Secret i={i} value={text(value)} error={error} busy={busy} onChange={onChange} onDone={onDone} autoFocus={autoFocus} />;
  return <TextField label={i.label} box={box} value={text(value)} onChangeText={onChange} editable={!busy} autoFocus={autoFocus} error={error} placeholder={i.placeholder} maxLength={i.max} multiline={t === 'multiline'} onSubmitEditing={t === 'multiline' ? undefined : onDone} />;
}

const End = ({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) => (
  <Press round onPress={() => (tap(), onPress())} accessibilityRole="button" accessibilityLabel={label} style={s.end}>
    <Icon name={icon} size={android ? 24 : 18} color={android ? C.sub : S.muted} />
  </Press>
);

export function Secret({ i, value, error, busy, onChange, onDone, autoFocus }: { i: Input; value: string; error?: string; busy: boolean; onChange: (v: unknown) => void; onDone?: () => void; autoFocus?: boolean }) {
  const [open, setOpen] = useState(false);
  // A saved secret shows as dots until something new is typed over it; Android shows a placeholder only while typing.
  const [here, setHere] = useState(false);
  const dots = !!i.set && !value && !here;
  return (
    <TextField
      label={i.label}
      value={dots && android ? '••••••••' : value}
      onChangeText={(v) => onChange(dots && android ? v.replace(/•/g, '') : v)}
      onFocus={() => setHere(true)}
      onBlur={() => setHere(false)}
      editable={!busy}
      autoFocus={autoFocus}
      error={error}
      secureTextEntry={!open && !(dots && android)}
      placeholder={i.set ? '••••••••' : i.placeholder}
      autoComplete="off"
      importantForAutofill="no"
      textContentType="none"
      spellCheck={false}
      onSubmitEditing={onDone}
      end={value ? <End icon={open ? 'hide' : 'show'} label={open ? `Hide ${i.label}` : `Show ${i.label}`} onPress={() => setOpen(!open)} /> : undefined}
    />
  );
}

function Pairs({ value, label, error, onChange }: { value: Pair[]; label: string; error?: string; onChange: (v: unknown) => void }) {
  const set = (n: number, p: Partial<Pair>) => onChange(value.map((x, i) => (i === n ? { ...x, ...p } : x)));
  return (
    <View>
      <View style={[st.head, android && { marginTop: 0 }]}>
        <Heading>{label}</Heading>
      </View>
      <View style={{ gap: 12 }}>
        {value.map((p, n) => (
          <View key={n} style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 8 }}>
            <TextField label="Name" box={s.half} value={p.name} onChangeText={(v) => set(n, { name: v })} autoFocus={!p.name && !p.value} accessibilityLabel={`${label}, name ${n + 1}`} />
            <TextField label="Value" box={[s.half, { marginLeft: android ? 8 : -20 }]} value={p.value} onChangeText={(v) => set(n, { value: v })} accessibilityLabel={`${label}, value ${n + 1}`} />
            <Press round onPress={() => (tap(), onChange(value.filter((_, i) => i !== n)))} accessibilityRole="button" accessibilityLabel={`Remove ${p.name || `line ${n + 1}`}`} style={[s.remove, !android && { marginTop: 29, marginLeft: -12 }]}>
              <Icon name="close" size={android ? 24 : 14} color={S.muted} weight="semibold" />
            </Press>
          </View>
        ))}
      </View>
      {error ? <T size={Z.sub.size} lh={Z.sub.lh} color={C.red} style={st.foot}>{error}</T> : null}
      <View style={[st.group, !!value.length && { marginTop: 12 }]}>
        <Press onPress={() => (tap(), onChange([...value, { name: '', value: '' }]))} accessibilityRole="button" style={st.row} down={S.press}>
          {android ? <Icon name="plus" size={24} color={C.accent} /> : null}
          <T w={android ? 'medium' : 'semibold'} size={Z.name.size} lh={Z.name.lh} color={S.accent} style={{ flex: 1 }}>Add</T>
        </Press>
      </View>
    </View>
  );
}

// What's in the list as chips, and what could be. With `only` there is nothing to type: you pick from what there is.
function List({ value, typing, i, error, onChange, onTyping }: { value: string[]; typing: string; i: Input; error?: string; onChange: (v: unknown) => void; onTyping: (v: string) => void }) {
  const left = (i.suggest ?? []).filter((x) => !value.includes(x));
  const of = (x: string) => i.options?.find((o) => o.value === x);
  const name = (x: string) => of(x)?.label ?? x;
  const face = (x: string) => (hasLogo(of(x)?.logo) ? <Logo name={of(x)!.logo!} size={16} /> : null);
  // Several at once is fine: pasted text splits at commas and line ends.
  const add = (t: string) => {
    onChange(rows.list([...value, ...t.split(/[,\n]/)]));
    onTyping('');
  };
  return (
    <Fragment>
      {i.only ? (
        <View style={[st.head, android && { marginTop: 0 }]}>
          <Heading>{i.label}</Heading>
        </View>
      ) : (
      <TextField
        label={i.label}
        value={typing}
        onChangeText={(v) => (/[,\n]/.test(v) ? add(v) : onTyping(v))}
        error={error}
        placeholder={i.placeholder}
        maxLength={i.max}
        submitBehavior="submit"
        onSubmitEditing={() => typing.trim() && add(typing)}
        end={typing.trim() || android ? <End icon="plus" label={`Add ${typing.trim() || i.label}`} onPress={() => typing.trim() && add(typing)} /> : undefined}
      />
      )}
      {value.length ? (
        <View style={[s.chips, i.only && { marginTop: 0 }]}>
          {value.map((x) => (
            <Press key={x} onPress={() => (tap(), onChange(value.filter((y) => y !== x)))} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button" accessibilityLabel={`Remove ${name(x)}`} style={[s.chip, { backgroundColor: S.lift, paddingRight: 8 }]} down={0.6}>
              {face(x)}
              <T w="semibold" size={14} lh={20} color={C.text} numberOfLines={1} style={{ flexShrink: 1 }}>{name(x)}</T>
              <Icon name="close" size={android ? 18 : 11} color={android ? C.text : S.head} weight="bold" />
            </Press>
          ))}
        </View>
      ) : null}
      {left.length ? (
        <>
          {i.only ? null : (
            <View style={[st.head, { marginTop: android ? 20 : 18 }]}>
              <Heading>Suggested</Heading>
            </View>
          )}
          <View style={[s.chips, (!i.only || !value.length) && { marginTop: 0 }, i.only && !!value.length && { marginTop: 8 }]}>
            {left.map((x) => (
              <Press key={x} onPress={() => (tap(), onChange([...value, x]))} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="button" accessibilityLabel={`Add ${name(x)}`} style={[s.chip, s.offer]} down={0.6}>
                {face(x) ?? <Icon name="plus" size={android ? 18 : 12} color={C.sub} weight={android ? 'medium' : 'bold'} />}
                <T w="semibold" size={14} lh={20} color={C.sub} numberOfLines={1} style={{ flexShrink: 1 }}>{name(x)}</T>
              </Press>
            ))}
          </View>
        </>
      ) : null}
    </Fragment>
  );
}

function Emoji({ value, label, onChange }: { value: string; label: string; onChange: (v: unknown) => void }) {
  const open = () => (tap(), openEmoji({ title: label, value, pick: onChange }));
  const face = <Text allowFontScaling={false} style={{ fontSize: 22, lineHeight: 30 }}>{value || '🙂'}</Text>;
  if (android)
    return (
      <Press onPress={open} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} style={[s.emoji, { overflow: 'visible' }]}>
        <T w="medium" size={12} lh={16} color={S.muted} style={s.emojiLabel} maxFontSizeMultiplier={1.3}>{label}</T>
        {face}
      </Press>
    );
  return (
    <View style={{ marginLeft: 16, width: 84 }}>
      <View style={[st.head, { paddingHorizontal: 0 }]}>
        <Heading>{label}</Heading>
      </View>
      <Press onPress={open} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} style={s.tile} down={0.6}>{face}</Press>
    </View>
  );
}

const s = StyleSheet.create({
  end: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  half: android ? { flex: 1, marginRight: 0 } : { flex: 1 },
  remove: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, maxWidth: '100%', paddingHorizontal: 12, borderRadius: 8, borderCurve: 'continuous' },
  offer: { paddingLeft: 8, borderWidth: 1, borderColor: android ? C.edge : S.lift },
  tile: { width: 50, height: 50, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field, alignItems: 'center', justifyContent: 'center' },
  emoji: { width: 64, height: 56, marginLeft: 16, borderRadius: 12, borderWidth: 1, borderColor: C.muted, alignItems: 'center', justifyContent: 'center' },
  emojiLabel: { position: 'absolute', top: -9, left: 7, paddingHorizontal: 4, backgroundColor: C.base },
});
