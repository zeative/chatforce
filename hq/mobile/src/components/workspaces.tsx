import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { Sheet, SheetRow } from '@/components/sheet';
import { STATE } from '@/components/environment';
import { Icon, Press, Section, T } from '@/components/ui';
import { land } from '@/land';
import { useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

// What the name on Home opens on Android: the workspaces and, with two or more, the environments. iOS has its own sheet
// (app/workspaces).
export function WorkspaceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { workspaces, workspace, everyProject, channels } = useWorld();
  const unread = useSel((s) => s.unreadThreads);
  const envs = useSel((s) => s.envs);
  const { openWorkspace, openEnvironment, checkEnvironments } = useActions();
  useEffect(() => {
    if (open) checkEnvironments();
  }, [open, checkEnvironments]);
  const edit = (id: string) => {
    onClose();
    router.push({ pathname: '/workspaces/[id]', params: { id } });
  };
  return (
    <Sheet open={open} title="Workspaces" onClose={onClose}>
      {workspaces.map((w) => {
        const on = w.id === workspace;
        const news = !on && everyProject.some((p) => (channels[p]?.ws ?? 'main') === w.id && unread.has(p));
        return (
          <SheetRow
            key={w.id}
            lead={<View style={st.lead}>{on ? <Icon name="check" size={24} color={C.accent} /> : null}</View>}
            label={w.name}
            bold={on}
            onPress={() => {
              openWorkspace(w.id);
              onClose();
            }}
            end={
              <>
                {news ? <View style={st.dot} accessible accessibilityLabel="Unread" /> : null}
                <Press round onPress={() => edit(w.id)} accessibilityRole="button" accessibilityLabel={`Edit ${w.name}`} style={st.edit}>
                  <Icon name="edit" size={24} color={C.icon} />
                </Press>
              </>
            }
          />
        );
      })}
      <SheetRow lead={<Icon name="plus" size={24} color={C.icon} />} label="New workspace" onPress={() => edit('new')} />
      {envs.length > 1 ? (
        <>
          <Section>Environments</Section>
          {envs.map((e) => (
            <SheetRow
              key={e.id}
              lead={<View style={st.lead}>{e.here ? <Icon name="check" size={24} color={C.accent} /> : null}</View>}
              label={e.name}
              bold={e.here}
              end={e.state === 'offline' || e.state === 'out' ? <T size={14} lh={20} color={C.amber}>{STATE[e.state]}</T> : null}
              onPress={() => {
                onClose();
                if (e.here) return;
                openEnvironment(e.id);
                land();
              }}
            />
          ))}
        </>
      ) : null}
    </Sheet>
  );
}

const st = StyleSheet.create({
  lead: { width: 24 },
  dot: { width: 8, height: 8, marginHorizontal: 8, borderRadius: 4, backgroundColor: C.accent },
  edit: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
});
