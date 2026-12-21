import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';

import { Chat } from '@/components/chat';
import { Avatar, Icon, T } from '@/components/ui';
import { personOf, useActions, useSel, useThread, useWorld } from '@/store';
import { C } from '@/theme';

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
      <Stack.Screen
        options={{
          headerTitle: () => (
            <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} onPress={() => router.push(`/profile/${p.id}`)}>
              <Avatar id={p.id} size={24} />
              <T w="bold" size={17} lh={22} color="#fff">{p.name}</T>
              <Icon name="chevron.right" size={11} color={C.muted} weight="bold" />
            </Pressable>
          ),
        }}
      />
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
            <T size={15} lh={21} color={C.muted}>{`This is the start of your direct messages with ${p.name}. ${p.about}`}</T>
          </View>
        }
        onSend={(text, photos, replyTo) => send(thread, text, { replier: world.live || p.owner ? undefined : p.id, photos, replyTo })}
      />
    </>
  );
}
