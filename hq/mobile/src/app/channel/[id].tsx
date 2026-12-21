import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { Chat } from '@/components/chat';
import { Icon, T } from '@/components/ui';
import { agents, channels, isChannel, people } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

export default function ChannelScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ch = isChannel(id) ? channels[id] : channels.commands;
  const { messages, send, openThread } = useStore();
  const list = messages[ch.id] ?? [];
  useEffect(() => openThread(ch.id), [ch.id, openThread]);

  // Started a little before the screen opened, so the timer reads like the board.
  const working = useMemo(
    () =>
      agents
        .filter((a) => people[a].live?.channel === ch.id)
        .map((a, i) => ({ who: a, step: people[a].live!.step, secs: 152 + i * 60 })),
    [ch.id],
  );

  const isCommands = ch.kind === 'commands';
  const isProject = ch.kind === 'project';
  return (
    <>
      <Stack.Screen
        options={{
          headerTransparent: false,
          headerStyle: { backgroundColor: C.base },
          headerTitle: () => (
            <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} onPress={() => isProject && router.push(`/tasks/${ch.id}`)}>
              <Icon name="number" size={16} color={C.muted} weight="semibold" />
              <T w="bold" size={17} lh={22} color="#fff">{ch.name}</T>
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
        placeholder={`Message #${ch.name}`}
        mentions={!isCommands}
        needsMention={isProject}
        working={working}
        intro={<Intro name={ch.name} kind={ch.kind} />}
        onSend={(text, photos, replyTo) => send(ch.id, text, { replier: isCommands ? 'manager' : mentioned(text), photos, replyTo })}
      />
    </>
  );
}

// In a project channel the first @mentioned agent answers; in #commands the Manager always does.
function mentioned(text: string) {
  const m = /@(Frontend Dev|Backend Dev|[A-Za-z]+)/.exec(text);
  if (!m) return undefined;
  const p = Object.values(people).find((x) => x.name.toLowerCase() === m[1].toLowerCase());
  return p && !p.owner ? p.id : undefined;
}

function Intro({ name, kind }: { name: string; kind: string }) {
  const line =
    kind === 'commands'
      ? 'Your line to the Manager. Everything here goes straight to it, no @mention needed.'
      : kind === 'activity'
        ? 'What the team did today: who started, who finished, and the weekly report.'
        : `Where the team works on ${name}. @mention an agent to hand them something.`;
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 8 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
        <Icon name="number" size={32} color={C.text} weight="semibold" />
      </View>
      <T w="heavy" size={26} lh={32} color="#fff">{`Welcome to #${name}`}</T>
      <T size={15} lh={21} color={C.muted} style={{ marginTop: 4 }}>{line}</T>
    </View>
  );
}
