import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';

import { choose, type Anchor } from '@/ask';
import { addEnvironment, removeEnvironment, signInTo, STATE } from '@/components/environment';
import { Page, Rule, S, st } from '@/components/settings';
import { Button, Icon, Press, T, Tag, tap } from '@/components/ui';
import { land } from '@/land';
import { android } from '@/platform';
import { useActions, useMode, useSel, type EnvRow } from '@/store';
import { C, Z } from '@/theme';

// Every environment you added here. A tap opens one; one is open at a time.
export default function Environments() {
  const envs = useSel((s) => s.envs);
  const demo = useMode() === 'demo';
  const { checkEnvironments, leaveDemo } = useActions();
  useEffect(() => {
    checkEnvironments();
    const t = setInterval(checkEnvironments, 10_000);
    return () => clearInterval(t);
  }, [checkEnvironments]);
  return (
    <Page title="Environments" kind={android ? 'page' : 'first'} toast={false} bottom={40} gap={16}>
      {envs.length || demo ? (
        <View style={[st.group, android && { marginTop: 8 }]}>
          {demo ? (
            <View style={[st.row, { minHeight: 64 }]}>
              <Texts name="Kite Labs" state="Demo" here />
              <Button label="Leave" kind="quiet" onPress={() => (leaveDemo(), land())} />
            </View>
          ) : null}
          {envs.map((e, i) => (
            <Row key={e.id} e={e} here={e.here && !demo} first={!i && !demo} />
          ))}
        </View>
      ) : null}
      <View style={[st.group, !envs.length && !demo && android && { marginTop: 8 }]}>
        <Press onPress={() => (tap(), addEnvironment())} accessibilityRole="button" style={st.row} down={S.press}>
          <Icon name="plus" size={android ? 24 : 17} color={C.muted} />
          <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>Add environment</T>
        </Press>
      </View>
    </Page>
  );
}

function Row({ e, here, first }: { e: EnvRow; here: boolean; first: boolean }) {
  const { openEnvironment } = useActions();
  const dots = useRef<ViewInstance>(null);
  const out = e.state === 'out';
  const edit = () => router.push({ pathname: '/environments/[id]', params: { id: e.id } });
  const more = async (from?: Anchor) => {
    const i = await choose(e.name, [{ label: 'Edit', icon: 'edit' }, { label: 'Remove', icon: 'trash', danger: true }], from);
    if (i === 0) edit();
    if (i === 1) removeEnvironment(e);
  };
  return (
    <Press
      onPress={() => {
        tap();
        if (out) return signInTo(e.id);
        if (!here) openEnvironment(e.id);
        land();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: here }}
      accessibilityLabel={`${e.name}, ${e.state ? STATE[e.state] : ''}`}
      style={[st.row, { minHeight: 64, paddingRight: 4 }]}
      down={S.press}>
      {first ? null : <Rule />}
      <Texts name={e.name} state={e.state ? STATE[e.state] : ' '} bad={out || e.state === 'offline'} here={here} />
      {out ? <Button label="Sign in" kind="quiet" onPress={() => signInTo(e.id)} /> : null}
      <View ref={dots} collapsable={false}>
        <Press round onPress={() => (tap(), dots.current?.measureInWindow((x, y, w, h) => more({ x, y, w, h })))} accessibilityRole="button" accessibilityLabel={`More for ${e.name}`} style={s.dots} down={0.6}>
          <Icon name="more" size={android ? 24 : 18} color={C.muted} />
        </Press>
      </View>
    </Press>
  );
}

function Texts({ name, state, bad, here }: { name: string; state: string; bad?: boolean; here?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} numberOfLines={1} style={{ flexShrink: 1 }}>{name}</T>
        {here ? <Tag>Current</Tag> : null}
      </View>
      <T size={Z.sub.size} lh={Z.sub.lh} color={bad ? C.amber : C.muted}>{state}</T>
    </View>
  );
}

const s = StyleSheet.create({
  dots: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
