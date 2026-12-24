import { View } from 'react-native';

import { Checkbox, Rule, S, st } from '@/components/settings';
import { Avatar, Icon, Press, T, tap } from '@/components/ui';
import { android } from '@/platform';
import { useWorld } from '@/store';
import { C, Z } from '@/theme';

export type Who = 'all' | string[];

// Whoever can be given something: the team, without the Manager, who hands work out and does none of it.
export function useTeam() {
  const { agents } = useWorld();
  return agents.filter((a) => a !== 'manager');
}

// Everyone, or the ones ticked. Unticking one person while it says Everyone leaves all the others.
export function PeopleList({ value, onChange }: { value: Who; onChange: (v: Who) => void }) {
  const { people } = useWorld();
  const team = useTeam();
  const all = value === 'all';
  const set = (v: Who) => {
    tap();
    onChange(v);
  };
  const flip = (a: string) => {
    const next = new Set(all ? team : value);
    if (!next.delete(a)) next.add(a);
    set(team.every((x) => next.has(x)) ? 'all' : team.filter((x) => next.has(x)));
  };
  const face = android ? 40 : 28;
  return (
    <View style={st.group}>
      <Press onPress={() => set(all ? [] : 'all')} accessibilityRole="checkbox" accessibilityState={{ checked: all }} style={st.row} down={S.press}>
        <View style={{ width: face, alignItems: 'center' }}>
          <Icon name="users" size={android ? 24 : 20} color={C.text} />
        </View>
        <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>Everyone</T>
        <Checkbox on={all} />
      </Press>
      {team.map((a) => (
        <Press key={a} onPress={() => flip(a)} accessibilityRole="checkbox" accessibilityState={{ checked: all || value.includes(a) }} style={st.row} down={S.press}>
          <Rule left={58} />
          <Avatar id={a} size={face} />
          <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.text} style={{ flex: 1 }}>{people[a]?.name ?? a}</T>
          <Checkbox on={all || value.includes(a)} />
        </Press>
      ))}
    </View>
  );
}
