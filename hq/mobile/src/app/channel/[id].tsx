import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';

import { Chat } from '@/components/chat';
import { TopBar } from '@/components/topbar';
import { Icon, T } from '@/components/ui';
import type { Channel, World } from '@/data';
import { android } from '@/platform';
import { useActions, useSel, useThread, useWorld } from '@/store';
import { C } from '@/theme';

export default function ChannelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  const { people, agents, channels, live } = world;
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

  // In the demo the clock starts a little before the screen opened, so it reads like the board.
  const working = useMemo(
    () =>
      agents
        .filter((a) => people[a]?.live?.channel === ch.id)
        .map((a, i) => ({ who: a, step: people[a].live!.step, at: people[a].live!.at, secs: 152 + i * 60 })),
    [agents, people, ch.id],
  );

  const isCommands = ch.kind === 'commands';
  const isProject = ch.kind === 'project';
  const closed = live && isProject && ch.status !== 'active';
  const bridge = extra?.bridge ?? world.bridge;
  const note = offline
    ? `Can't reach ${world.server}. Trying again…`
    : isCommands && extra?.sync && !extra.sync.ok
      ? 'The Manager’s channel hasn’t synced for a while. New replies may be late.'
      : bridge && !bridge.ok
        ? bridge.reason === 'outbox'
          ? 'The server can’t hand messages to the agents right now.'
          : `${bridge.pending ?? 0} ${bridge.pending === 1 ? 'message waits' : 'messages wait'} for the chat bridge.`
        : null;
  return (
    <>
      <TopBar
        line
        lead={<Icon name="hash" size={android ? 24 : 18} color={C.muted} weight={android ? 'medium' : 'semibold'} />}
        title={ch.name}
        onPress={isProject ? () => router.push(`/tasks/${ch.id}`) : undefined}
        actions={
          isProject
            ? [
                { icon: 'tasks', label: 'Tasks', onPress: () => router.push(`/tasks/${ch.id}`) },
                { icon: 'logs', label: 'Work logs', onPress: () => router.push(`/logs/${ch.id}`) },
              ]
            : [{ icon: 'pin', label: 'Pinned messages', onPress: () => router.push(`/pins/${ch.id}`) }]
        }
      />
      <Chat
        thread={ch.id}
        list={list}
        placeholder={isCommands ? 'Message the Manager' : `Message #${ch.name}`}
        mentions={!isCommands}
        // A real server hands a message that names nobody to the lead; only the demo needs an @mention.
        needsMention={isProject && (!live || !world.lead)}
        working={working}
        note={note}
        readOnly={closed ? `This project is ${ch.status}. Its channel is read-only.` : undefined}
        intro={<Intro ch={ch} />}
        onSend={(text, photos, replyTo) => send(ch.id, text, { replier: live ? undefined : isCommands ? 'manager' : mentioned(world, text), photos, replyTo })}
      />
    </>
  );
}

// In a demo project channel the first @mentioned agent answers; in #commands the Manager always does.
function mentioned(world: World, text: string) {
  const m = /@(Frontend Dev|Backend Dev|[A-Za-z]+)/.exec(text);
  if (!m) return undefined;
  const p = Object.values(world.people).find((x) => x.name.toLowerCase() === m[1].toLowerCase());
  return p && !p.owner ? p.id : undefined;
}

function Intro({ ch }: { ch: Channel }) {
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
        <Icon name="hash" size={32} color={C.text} weight="semibold" />
      </View>
      <T w="heavy" size={26} lh={32} color="#fff">{`Welcome to #${ch.name}`}</T>
    </View>
  );
}
