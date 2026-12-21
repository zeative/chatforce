import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { Chat } from '@/components/chat';
import { Icon, T } from '@/components/ui';
import type { Channel, World } from '@/data';
import { useActions, useSel, useThread, useWorld } from '@/store';
import { C } from '@/theme';

export default function ChannelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  const { people, agents, channels, live } = world;
  const ch = channels[id] ?? channels.commands ?? channels['team-activity'];
  const { send, openThread } = useActions();
  const list = useThread(ch.id);
  const offline = useSel((s) => s.offline);
  const extra = useSel((s) => s.extra[ch.id]);
  useEffect(() => openThread(ch.id), [ch.id, openThread]);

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
          ? 'HQ can’t hand messages to the agents right now.'
          : `${bridge.pending ?? 0} ${bridge.pending === 1 ? 'message waits' : 'messages wait'} for the chat bridge.`
        : null;
  return (
    <>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 240 }} onPress={() => isProject && router.push(`/tasks/${ch.id}`)}>
              <Icon name="number" size={16} color={C.muted} weight="semibold" />
              <T w="bold" size={17} lh={22} color="#fff" numberOfLines={1}>{ch.name}</T>
              {isProject ? <Icon name="chevron.right" size={11} color={C.muted} weight="bold" /> : null}
            </Pressable>
          ),
        }}
      />
      {isProject ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="checklist" onPress={() => router.push(`/tasks/${ch.id}`)} accessibilityLabel="Tasks" />
          <Stack.Toolbar.Button icon="text.bubble" onPress={() => router.push(`/logs/${ch.id}`)} accessibilityLabel="Work logs" />
        </Stack.Toolbar>
      ) : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="pin" onPress={() => router.push(`/pins/${ch.id}`)} accessibilityLabel="Pinned messages" />
        </Stack.Toolbar>
      )}
      <Chat
        thread={ch.id}
        list={list}
        placeholder={isCommands ? 'Message the Manager' : `Message #${ch.name}`}
        mentions={!isCommands}
        // A real HQ hands a message that names nobody to the lead; only the demo needs an @mention.
        needsMention={isProject && (!live || !world.lead)}
        working={working}
        note={note}
        readOnly={closed ? `This project is ${ch.status}. Its channel is read-only.` : undefined}
        intro={<Intro ch={ch} world={world} />}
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

function Intro({ ch, world }: { ch: Channel; world: World }) {
  const lead = world.lead ? world.people[world.lead]?.name : null;
  const line =
    ch.kind === 'commands'
      ? 'Your line to the Manager. Everything here goes straight to it, no @mention needed.'
      : ch.kind === 'activity'
        ? 'What the whole team did: who woke whom, what they said, and what each project posted.'
        : world.live && lead
          ? `Where the team works on ${ch.title ?? ch.name}. @mention an agent to hand them something; anything else goes to ${lead}.`
          : `Where the team works on ${ch.title ?? ch.name}. @mention an agent to hand them something.`;
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
        <Icon name="number" size={32} color={C.text} weight="semibold" />
      </View>
      <T w="heavy" size={26} lh={32} color="#fff">{`Welcome to #${ch.name}`}</T>
      <T size={15} lh={21} color={C.muted} style={{ marginTop: 4 }}>{line}</T>
    </View>
  );
}
