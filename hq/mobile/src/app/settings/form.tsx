import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

import { confirm } from '@/ask';
import { check, Fields, ready, shown, startOf, toSend, type Values } from '@/components/fields';
import { ActionRow, Done, Page, Problem, st, Waiting } from '@/components/settings';
import { Avatar } from '@/components/ui';
import { formOf } from '@/hq/forms';
import { say, submit, useSettings } from '@/hq/settings';
import { android } from '@/platform';
import { useWorld } from '@/store';

// Anything that needs typing: a key, a provider, a tool, a new teammate. It stays open until the change has landed, and
// when it's refused everything typed is still there.
export default function SettingsForm() {
  const { k } = useLocalSearchParams<{ k: string }>();
  const f = formOf(k);
  const { data } = useSettings();
  const { people } = useWorld();
  const inputs = f?.action.inputs ?? [];
  const [start] = useState<Values>(() => startOf(inputs));
  const [values, setValues] = useState<Values>(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const places = useRef<Record<string, number>>({});
  const left = useRef<{ gone: boolean; drop?: () => void }>({ gone: false });

  const dirty = JSON.stringify(values) !== JSON.stringify(start);
  const [free, setFree] = useState(false);
  const letGo = usePreventRemove(dirty && !busy && !free, ({ repeat }) => {
    confirm({ title: 'Discard changes?', ok: 'Discard', cancel: 'Keep editing', danger: true }).then((yes) => {
      if (!yes) return;
      setFree(true);
      repeat();
    });
  });

  // Leaving while it saves is fine: its answer then shows up like any other change.
  useEffect(() => {
    const l = left.current;
    l.gone = false;
    return () => {
      l.gone = true;
      l.drop?.();
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setSlow(true), 12_000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [busy]);

  if (!f)
    return (
      <Page title="Settings">
        <Problem text="This form is no longer open." />
      </Page>
    );
  const a = f.action;
  const who = typeof a.args?.key === 'string' && people[a.args.key] ? a.args.key : null;
  const change = (key: string, v: unknown) => {
    setValues((o) => ({ ...o, [key]: v }));
    setErrors((e) => {
      const name = key.replace(/^\+/, '');
      return e[name] ? Object.fromEntries(Object.entries(e).filter(([x]) => x !== name)) : e;
    });
    setProblem(null);
  };
  const save = async () => {
    if (busy || !ready(inputs, values)) return;
    const wrong = check(inputs, values);
    setErrors(wrong);
    const first = shown(inputs, values).find((i) => wrong[i.key]);
    if (first) return scroll.current?.scrollTo({ y: Math.max(0, (places.current[first.key] ?? 0) - 12), animated: true });
    if (a.confirm && !(await confirm({ title: a.confirm, ok: a.danger ? a.label || 'OK' : 'Continue', danger: a.danger }))) return;
    setProblem(null);
    setBusy(true);
    const r = await submit(a, toSend(inputs, values), f.rowId, left.current);
    if (left.current.gone) return r.ok ? undefined : say(r.error, 'bad');
    if (r.ok) {
      say(r.message || 'Saved.');
      letGo();
      return router.dismiss(f.pop);
    }
    setBusy(false);
    setProblem(r.error);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };
  return (
    <Page
      title={a.title || a.label || 'Settings'}
      kind="form"
      typing
      scroll={scroll}
      toast={false}
      bottom={60}
      gap={24}
      right={<Done label={a.submit || 'Save'} on={ready(inputs, values)} busy={busy} onPress={save} />}>
      {android ? <View style={{ height: 0, marginBottom: -12 }} /> : null}
      {who ? (
        <View style={{ alignItems: 'center', marginBottom: android ? -4 : 0 }}>
          <Avatar id={who} size={88} />
        </View>
      ) : null}
      {problem ? <Problem text={problem} /> : null}
      {busy && slow ? <Waiting text={data?.agent.connected === false ? "The agent server isn't connected" : 'Waiting for the agent server'} /> : null}
      <Fields inputs={inputs} values={values} errors={errors} busy={busy} link={a.link} onChange={change} onPlace={(key, y) => void (places.current[key] = y)} onDone={save} />
      {f.more?.length ? (
        <View style={st.group}>
          {f.more.map((m) => (
            <ActionRow key={m.rowId} a={m.action} id={m.rowId} speak="device" about={f.about} leave={letGo} />
          ))}
        </View>
      ) : null}
    </Page>
  );
}
