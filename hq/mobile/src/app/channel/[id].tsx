import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo } from 'react';

import { Chat } from '@/components/chat';
import { TopBar } from '@/components/topbar';
import { Avatar } from '@/components/ui';
import { usePoll } from '@/hq/hooks';
import { doneRuns, type RunRef } from '@/hq/map';
import { useActions, useSel, useThread, useWorld } from '@/store';

// A project's chat, everything the team says (Activity), or the Manager's own conversation.
export default function ChannelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  const { channels, live, lead } = world;
  const ch = channels[id] ?? channels.commands ?? channels['team-activity'];
  const { send, openThread, openWorkspace } = useActions();
  const list = useThread(ch.id);
  const offline = useSel((s) => s.offline);
  const extra = useSel((s) => s.extra[ch.id]);
  useEffect(() => openThread(ch.id), [ch.id, openThread]);
  // A project opened from a notification or a search may live in another workspace: go there with it.
  useEffect(() => {
    if (live && ch.kind === 'project' && ch.ws) openWorkspace(ch.ws);
  }, [live, ch.id, ch.kind, ch.ws, openWorkspace]);

  const manager = ch.kind === 'commands';
  const project = ch.kind === 'project';
  const runs = usePoll<RunRef[]>(live && project ? `/api/runs?project=${encodeURIComponent(ch.id)}` : null, 4000);
  const done = useMemo(() => (runs.data ? doneRuns(runs.data) : undefined), [runs.data]);
  const working = useMemo(() => world.running.filter((r) => (project ? r.channel === ch.id : !manager)), [world.running, project, manager, ch.id]);
  const busy = manager && world.people.manager?.live;

  const closed = live && project && ch.status !== 'active';
  const bridge = extra?.bridge ?? world.bridge;
  const note = offline
    ? `Can't reach ${world.server}. Trying again…`
    : manager && extra?.sync && !extra.sync.ok
      ? 'Sync with Discord has stopped. New replies may be late.'
      : bridge && !bridge.ok
        ? bridge.reason === 'outbox'
          ? "Messages can't be handed to the agents right now."
          : `${bridge.pending ?? 0} ${bridge.pending === 1 ? 'message waits' : 'messages wait'} for the chat bridge.`
        : null;
  return (
    <>
      <TopBar
        lead={manager ? <Avatar id="manager" size={24} /> : undefined}
        title={ch.name}
        onPress={project ? () => router.push(`/tasks/${ch.id}`) : manager ? () => router.push('/profile/manager') : undefined}
        actions={[
          ...(project
            ? [
                { icon: 'tasks' as const, label: 'Tasks', onPress: () => router.push(`/tasks/${ch.id}`) },
                { icon: 'work' as const, label: 'Work', onPress: () => router.push(`/logs/${ch.id}`) },
              ]
            : []),
          { icon: 'pin', label: 'Pinned messages', onPress: () => router.push(`/pins/${ch.id}`) },
        ]}
      />
      <Chat
        // Another conversation starts afresh: what was folded or open in the last one means nothing in it.
        key={ch.id}
        thread={ch.id}
        list={list}
        alone={manager}
        placeholder={project || manager ? `Message ${ch.name}` : 'Message the team'}
        mentions={!manager}
        lead={manager ? undefined : lead}
        working={busy ? [{ who: 'manager', channel: 'commands', step: busy.step, icon: busy.icon, at: busy.at }] : working}
        done={done}
        asks={world.asks.filter((a) => (project ? a.channel === ch.id : manager ? a.who === 'manager' : true))}
        note={note}
        readOnly={closed ? 'This project is closed' : undefined}
        onSend={(text, photos, replyTo, to) => send(ch.id, text, { to: live ? to : manager ? 'manager' : (to ?? lead ?? undefined), photos, replyTo })}
      />
    </>
  );
}
