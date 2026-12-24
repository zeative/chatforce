import Constants from 'expo-constants';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { toast } from '@/ask';
import { Rich } from '@/components/message';
import { Done, Heading, Page, Problem, Radio, Rule, S, st } from '@/components/settings';
import { TextField } from '@/components/textfield';
import { Toggle } from '@/components/toggle';
import { Avatar, Press, T, tap } from '@/components/ui';
import * as hq from '@/hq/client';
import { REPORT } from '@/links';
import { android } from '@/platform';
import { failed, personOf, useSel, useWorld } from '@/store';
import { C, Z } from '@/theme';

// The web's reasons, word for word (hq/public/i18n.js): the server keeps both in one list.
const REASONS = ['Harmful or dangerous', 'Hateful or harassing', 'Sexual content', 'False or misleading', 'Private information', 'Something else'];

// Reporting something an agent wrote, without leaving the app. It goes to whoever published the app when they set an
// address for it, otherwise to the server that runs the agent.
export default function Report() {
  const { thread, id } = useLocalSearchParams<{ thread: string; id: string }>();
  const world = useWorld();
  const m = useSel((s) => s.messages[thread]?.find((x) => x.id === id));
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [quote, setQuote] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!m)
    return (
      <Page title="Report message" kind="form" toast={false}>
        <Problem text="That message is no longer here." />
      </Page>
    );
  const p = personOf(m.author, world);
  const ch = world.channels[thread];
  const to = REPORT ? (/^https?:\/\/([^/]+)/.exec(REPORT)?.[1] ?? 'Chatforce') : world.live ? world.server : 'Nobody, this is the demo';
  const send = async () => {
    setBusy(true);
    setProblem(null);
    const version = Constants.expoConfig?.version ?? '';
    const body = { reason, ...(note.trim() ? { note: note.trim() } : {}), ...(quote || !REPORT ? { text: m.text.slice(0, 6000) } : {}), from: m.author, at: m.at ?? new Date().toISOString() };
    try {
      if (!world.live) await new Promise((r) => setTimeout(r, 500));
      else if (REPORT) await hq.outside(REPORT, { ...body, app: { version, platform: Platform.OS } });
      else await hq.post('/api/report', { ...body, app: `${android ? 'Android' : 'iPhone'} ${version}` });
      router.back();
      toast('Report sent');
    } catch (e) {
      if (e instanceof hq.SignedOut) return failed(e);
      setBusy(false);
      const why = e instanceof Error ? e.message : String(e);
      setProblem(`Not sent. ${/^not found/i.test(why) ? `${world.server} needs an update first.` : why}`);
    }
  };
  return (
    <Page title="Report message" kind="form" typing toast={false} bottom={60} gap={android ? 0 : 24} right={<Done label="Send" on={!!reason} busy={busy} onPress={send} />}>
      {problem ? (
        <View style={android && { marginBottom: 12 }}>
          <Problem text={problem} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 4, paddingBottom: android ? 16 : 0 }}>
        <Avatar id={m.author} size={40} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <T size={15} lh={20} color={C.sub} style={{ flex: 1 }}>
              <T w="semibold" size={15} lh={20} color={C.text}>{m.name ?? p.name}</T>
              {thread.startsWith('dm:') ? null : ' in '}
              {thread.startsWith('dm:') ? null : <T w="semibold" size={15} lh={20} color={C.text}>{`#${ch?.name ?? thread}`}</T>}
            </T>
            <T size={12} lh={20} color={android ? C.muted : S.muted}>{m.time}</T>
          </View>
          {m.text ? (
            <View style={{ marginTop: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: android ? C.surface : S.field, opacity: quote ? 1 : 0.4 }}>
              <Rich text={m.text} size={14} lines={4} />
            </View>
          ) : null}
        </View>
      </View>
      <View style={st.group}>
        <View style={st.row}>
          <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>Goes to</T>
          <T size={Z.value.size} lh={Z.value.lh} color={S.muted} style={{ flexShrink: 1, textAlign: 'right' }}>{to}</T>
        </View>
        {/* Your own server has the message already; only someone else can be spared it. */}
        {REPORT ? (
          <View style={st.row}>
            <Rule />
            <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>Include the message</T>
            <Toggle value={quote} label="Include the message" onChange={setQuote} />
          </View>
        ) : null}
      </View>
      <View>
        <View style={st.head}>
          <Heading>What is wrong</Heading>
        </View>
        <View style={st.group}>
          {REASONS.map((label, i) => (
            <Press key={label} onPress={() => (tap(), setReason(label))} accessibilityRole="radio" accessibilityState={{ checked: reason === label }} style={st.row} down={S.press}>
              {i ? <Rule /> : null}
              {android ? <Radio on={reason === label} /> : null}
              <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>{label}</T>
              {android ? null : <Radio on={reason === label} />}
            </Press>
          ))}
        </View>
      </View>
      <TextField label="Details" value={note} onChangeText={setNote} multiline maxLength={1000} autoCapitalize="sentences" autoCorrect box={android && { marginTop: 24 }} />
    </Page>
  );
}
