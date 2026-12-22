import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { Chat } from '@/components/chat';
import { TopBar } from '@/components/topbar';
import { Avatar, T } from '@/components/ui';
import { android } from '@/platform';
import { personOf, useActions, useSel, useThread, useWorld } from '@/store';

export default function DM() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  const p = personOf(id, world);
  const thread = `dm:${p.id}`;
  const { send, openThread } = useActions();
  const list = useThread(thread);
  const extra = useSel((s) => s.extra[thread]);
  const offline = useSel((s) => s.offline);
  useEffect(() => openThread(thread), [thread, openThread]);
  const canChat = !world.live || (extra ? extra.canChat !== false : world.agents.includes(p.id));
  const working = p.live ? [{ who: p.id, step: p.live.step, at: p.live.at, secs: 152 }] : undefined;
  return (
    <>
      <TopBar line lead={<Avatar id={p.id} size={android ? 32 : 28} />} title={p.name} onPress={() => router.push(`/profile/${p.id}`)} />
      <Chat
        thread={thread}
        list={list}
        placeholder={`Message @${p.name}`}
        mentions={false}
        working={working}
        note={offline ? `Can't reach ${world.server}. Trying again…` : null}
        readOnly={canChat ? undefined : `${p.name} can't chat from HQ.`}
        intro={
          <View style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>
            <Avatar id={p.id} size={72} />
            <T w="heavy" size={26} lh={32} color="#fff" style={{ marginTop: 12 }}>{p.name}</T>
          </View>
        }
        onSend={(text, photos, replyTo) => send(thread, text, { replier: world.live || p.owner ? undefined : p.id, photos, replyTo })}
      />
    </>
  );
}
