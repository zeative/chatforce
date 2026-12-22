import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Cards, mainOf, Note, Page, runAction, Search, Wait } from '@/components/settings';
import { useSettings } from '@/hq/settings';

// One section's page. Long lists (secrets, skills) get a search field that filters their rows; coming from a search on
// the list, it starts with that word.
export default function SettingsSection() {
  const { id, q: from } = useLocalSearchParams<{ id: string; q?: string }>();
  const { data, error } = useSettings();
  const [q, setQ] = useState(from || '');
  const meta = data?.nav.flatMap((g) => g.items).find((x) => x.id === id);
  const cards = data?.sections[id] || [];
  const searchable = cards.some((c) => c.search && (c.rows?.length ?? 0) > 8) || !!from;
  const main = mainOf(cards);
  return (
    <Page title={meta?.title || 'Settings'} typing fab={main ? { label: main.label || main.button || 'Add', icon: main.catalog === 'roles' ? 'hire' : 'plus', onPress: () => runAction(main, `${id}:main`, 'device') } : null}>
      {data && searchable ? <Search value={q} onChange={setQ} placeholder={`Search ${meta?.title.toLowerCase() || 'here'}`} /> : null}
      {!data ? error ? <Note warn text={`Settings didn't load: ${error}`} /> : <Wait /> : <Cards cards={cards} sid={id} q={q} />}
    </Page>
  );
}
