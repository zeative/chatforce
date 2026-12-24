import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { Chat } from '@/components/chat';
import { TopBar } from '@/components/topbar';
import { Avatar } from '@/components/ui';
import { personOf, useActions, useSel, useThread, useWorld } from '@/store';

export default function DM() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { channels } = useWorld();
  // The Manager has one conversation, wherever you come from.
  return id === 'manager' && channels.commands ? <Redirect href="/channel/commands" /> : <With id={id} />;
}

function With({ id }: { id: string }) {
  const world = useWorld();
  const p = personOf(id, world);
  const thread = `dm:${p.id}`;
  const { send, openThread } = useActions();
  const list = useThread(thread);
  const extra = useSel((s) => s.extra[thread]);
  const offline = useSel((s) => s.offline);
  useEffect(() => openThread(thread), [thread, openThread]);
  const canChat = !world.live || (extra ? extra.canChat !== false : world.agents.includes(p.id));
  return (
    <>
      <TopBar lead={<Avatar id={p.id} size={24} />} title={p.name} onPress={() => router.push(`/profile/${p.id}`)} actions={[{ icon: 'pin', label: 'Pinned messages', onPress: () => router.push(`/pins/${thread}`) }]} />
      <Chat
        key={thread}
        thread={thread}
        list={list}
        alone
        placeholder={`Message ${p.name}`}
        mentions={false}
        working={world.running.filter((r) => r.who === p.id)}
        asks={world.asks.filter((a) => a.who === p.id)}
        note={offline ? `Can't reach ${world.server}. Trying again…` : null}
        readOnly={canChat ? undefined : `${p.name} can't chat here`}
        onSend={(text, photos, replyTo) => send(thread, text, { to: world.live || p.owner ? undefined : p.id, photos, replyTo })}
      />
    </>
  );
}
