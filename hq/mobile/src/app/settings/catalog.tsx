import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Empty, Heading, Page, PickRow, Problem, runAction, Search, st, Wait } from '@/components/settings';
import { useSettings } from '@/hq/settings';
import { android } from '@/platform';

// What can be added: providers, tools, teammates, services. Picking one opens its form; saving that closes both.
export default function SettingsCatalog() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { data, error } = useSettings();
  const [q, setQ] = useState('');
  const c = data?.catalogs?.[name];
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (label: string, group: string) => words.every((w) => `${label} ${group}`.toLowerCase().includes(w));
  // Custom is the answer when nothing else is, so it's never filtered away.
  const groups = (c?.groups ?? []).map((g) => ({ ...g, items: g.items.filter((i) => i.id === 'custom' || fits(i.label, g.title)) })).filter((g) => g.items.length);
  const search = <Search value={q} onChange={setQ} placeholder={`Search ${name}`} inBar={android} />;
  return (
    <Page title={c?.title ?? 'Add'} center={c ? search : undefined}>
      {!data ? error ? <Problem text={error} /> : <Wait /> : null}
      {data && !c ? <Problem text="There's nothing to add here." /> : null}
      {c && !android ? search : null}
      <View style={{ gap: android ? 0 : 24 }}>
        {groups.map((g) => (
          <View key={g.title}>
            {g.title ? (
              <View style={st.head}>
                <Heading>{g.title}</Heading>
              </View>
            ) : (
              <View style={{ height: android ? 8 : 0 }} />
            )}
            <View style={st.group}>
              {g.items.map((i, n) => (
                <PickRow key={i.id} item={i} first={n === 0} onPress={() => runAction({ ...i.action, title: i.action.title || i.label }, `catalog:${name}:${i.id}`, 'device', { pop: 2 })} />
              ))}
            </View>
          </View>
        ))}
        {c && words.length && !groups.length ? <Empty /> : null}
      </View>
    </Page>
  );
}
