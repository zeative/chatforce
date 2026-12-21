import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';

import { Chat } from '@/components/chat';
import { Avatar, Icon, T } from '@/components/ui';
import { people, type PersonId } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

export default function DM() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const who = (id in people ? id : 'qa') as PersonId;
  const p = people[who];
  const thread = `dm:${who}`;
  const { messages, send, openThread } = useStore();
  useEffect(() => openThread(thread), [thread, openThread]);
  return (
    <>
      <Stack.Screen
        options={{
          headerTransparent: false,
          headerStyle: { backgroundColor: C.base },
          headerTitle: () => (
            <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} onPress={() => router.push(`/profile/${who}`)}>
              <Avatar id={who} size={24} />
              <T w="bold" size={17} lh={22} color="#fff">{p.name}</T>
              <Icon name="chevron.right" size={11} color={C.muted} weight="bold" />
            </Pressable>
          ),
        }}
      />
      <Chat
        thread={thread}
        list={messages[thread] ?? []}
        placeholder={`Message @${p.name}`}
        mentions={false}
        intro={
          <View style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>
            <Avatar id={who} size={72} />
            <T w="heavy" size={26} lh={32} color="#fff" style={{ marginTop: 12 }}>{p.name}</T>
            <T size={15} lh={21} color={C.muted}>{`This is the start of your direct messages with ${p.name}. ${p.about}`}</T>
          </View>
        }
        onSend={(text, photos, replyTo) => send(thread, text, { replier: p.owner ? undefined : who, photos, replyTo })}
      />
    </>
  );
}
