import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { tell } from '@/ask';
import { Avatar, Button, Press, T, tap } from '@/components/ui';
import type { Ask } from '@/data';
import { android } from '@/platform';
import { failed, personOf, useActions } from '@/store';
import { C, F } from '@/theme';

type Answers = Record<string, string | string[]>;

// What an agent waits for, right above the composer: a yes or no to something it wants to do, or its questions. One at a
// time; the next one takes its place.
// `aside`: out of sight for a moment, with what was already filled in.
export function AskCard({ ask, of, aside }: { ask: Ask; of: number; aside?: boolean }) {
  const { answer } = useActions();
  const [busy, setBusy] = useState(false);
  const send = async (a: Parameters<typeof answer>[1]) => {
    tap();
    setBusy(true);
    try {
      await answer(ask.id, a);
      // It goes when the agent has its answer. If that never comes it can be given again.
      setTimeout(() => setBusy(false), 10_000);
    } catch (e) {
      setBusy(false);
      failed(e);
      tell('Not sent', e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <View style={[st.card, busy && { opacity: 0.6 }, aside && { display: 'none' }]} pointerEvents={busy ? 'none' : 'auto'} accessibilityLabel={`${personOf(ask.who).name} needs you`}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 12 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        <View style={st.head}>
          <Avatar id={ask.who} size={20} />
          <T size={14} lh={20} color={C.muted} style={{ flex: 1 }}>
            <T w="semibold" size={14} lh={20} color={C.text}>{personOf(ask.who).name}</T>
            {ask.kind === 'approval' && ask.reason ? `  ${ask.reason}` : ''}
          </T>
          {of > 1 ? <T size={13} lh={20} color={C.muted}>{`1 of ${of}`}</T> : null}
        </View>
        {ask.kind === 'question' ? (
          <Questions ask={ask} onAnswer={(answers) => send({ answers })} />
        ) : (
          <>
            {ask.text ? (
              <ScrollView style={st.what} nestedScrollEnabled>
                <T size={13} lh={18} color={C.sub} style={{ fontFamily: F.mono }}>{ask.text}</T>
              </ScrollView>
            ) : null}
            <View style={st.foot}>
              <Button label="Decline" kind="plain" onPress={() => send({ ok: false })} />
              <Button label="Always allow" kind="quiet" onPress={() => send({ ok: true, always: true })} />
              <Button label="Allow" onPress={() => send({ ok: true })} />
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Questions({ ask, onAnswer }: { ask: Ask; onAnswer: (a: Answers) => void }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const qs = ask.questions;
  // One question with one choice is answered by the tap; anything else by the button.
  const quick = qs.length === 1 && !qs[0].multi && qs[0].options.length > 0;
  const value = (q: Ask['questions'][number]) => {
    const own = typed[q.id]?.trim();
    const mine = picked[q.id] ?? [];
    return q.multi ? [...mine, ...(own ? [own] : [])] : own || mine[0];
  };
  const ready = qs.every((q) => value(q)?.length);
  const pick = (q: Ask['questions'][number], o: string) => {
    if (quick) return onAnswer({ [q.id]: o });
    tap();
    const mine = picked[q.id] ?? [];
    const on = mine.includes(o);
    setPicked({ ...picked, [q.id]: on ? mine.filter((x) => x !== o) : q.multi ? [...mine, o] : [o] });
  };
  return (
    <>
      <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {qs.map((q) => (
          <View key={q.id} style={{ marginTop: 10, gap: 8 }}>
            <T size={15} lh={21} color={C.text}>{q.question}</T>
            {q.options.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {q.options.map((o) => {
                  const on = !!picked[q.id]?.includes(o.label);
                  return (
                    <Press key={o.label} onPress={() => pick(q, o.label)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[st.option, on && { borderColor: C.accent }]} down={0.7}>
                      <T w="medium" size={14} lh={20} color={C.text}>{o.label}</T>
                    </Press>
                  );
                })}
              </View>
            ) : null}
            <TextInput
              value={typed[q.id] ?? ''}
              onChangeText={(v) => setTyped({ ...typed, [q.id]: v })}
              placeholder={q.options.length ? 'Something else' : 'Answer'}
              placeholderTextColor={C.muted}
              maxLength={2000}
              style={st.input}
              keyboardAppearance="dark"
              selectionColor={android ? 'rgba(255,122,43,0.4)' : C.accent}
              cursorColor={C.accent}
              returnKeyType="send"
              onSubmitEditing={() => ready && onAnswer(Object.fromEntries(qs.map((x) => [x.id, value(x)!])))}
              accessibilityLabel={q.question}
            />
          </View>
        ))}
      </ScrollView>
      <View style={st.foot}>
        <Button label="Answer" off={!ready} onPress={() => onAnswer(Object.fromEntries(qs.map((q) => [q.id, value(q)!])))} />
      </View>
    </>
  );
}

const st = StyleSheet.create({
  card: { flexShrink: 1, marginHorizontal: 8, marginTop: 8, overflow: 'hidden', borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: C.amberLine, backgroundColor: C.surface },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  what: { maxHeight: 160, marginTop: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: C.base },
  foot: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  option: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: C.edge },
  input: { minHeight: 42, paddingHorizontal: 12, paddingVertical: 0, borderRadius: 8, borderWidth: 1, borderColor: C.edge, backgroundColor: C.base, color: C.text, fontFamily: F.regular, fontSize: 15 },
});
