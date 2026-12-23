import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Sheet, SheetRow } from '@/components/sheet';
import { Icon, Press } from '@/components/ui';
import { useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

// Android's workspace switcher: a bottom sheet from the name on Home. iOS has its own sheet (app/workspaces).
export function WorkspaceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { workspaces, workspace, everyProject, channels } = useWorld();
  const unread = useSel((s) => s.unreadThreads);
  const { openWorkspace } = useActions();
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
    </Sheet>
  );
}

const st = StyleSheet.create({
  lead: { width: 24 },
  dot: { width: 8, height: 8, marginHorizontal: 8, borderRadius: 4, backgroundColor: '#fff' },
  edit: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
});
