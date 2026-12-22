import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Sheet, SheetRow } from '@/components/sheet';
import { Icon, Press } from '@/components/ui';
import { Tile } from '@/components/workspace';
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
            lead={<Tile ws={w} size={40} />}
            label={w.name}
            bold={on}
            onPress={() => {
              openWorkspace(w.id);
              onClose();
            }}
            end={
              <>
                {news ? <View style={st.dot} accessible accessibilityLabel="Unread" /> : null}
                {on ? <Icon name="check" size={24} color={C.accent} /> : null}
                <Press round onPress={() => edit(w.id)} accessibilityRole="button" accessibilityLabel={`Edit ${w.name}`} style={st.edit}>
                  <Icon name="edit" size={24} color={C.icon} />
                </Press>
              </>
            }
          />
        );
      })}
      <SheetRow
        lead={
          <View style={st.plus}>
            <Icon name="plus" size={24} color="#fff" />
          </View>
        }
        label="New workspace"
        onPress={() => edit('new')}
      />
    </Sheet>
  );
}

const st = StyleSheet.create({
  dot: { width: 8, height: 8, marginHorizontal: 8, borderRadius: 4, backgroundColor: '#fff' },
  edit: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  plus: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.sel, alignItems: 'center', justifyContent: 'center' },
});
