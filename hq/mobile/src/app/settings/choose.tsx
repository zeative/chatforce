import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Empty, Options, Page, Search } from '@/components/settings';
import { tap } from '@/components/ui';
import { choiceOf } from '@/hq/forms';

// One choice inside a form: pick it and you're back in the form.
export default function SettingsChoose() {
  const { k } = useLocalSearchParams<{ k: string }>();
  const c = choiceOf(k);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const all = c?.options ?? [];
  const options = all.filter((o) => !query || `${o.label} ${o.group ?? ''} ${o.hint ?? ''}`.toLowerCase().includes(query));
  return (
    <Page title={c?.title ?? 'Settings'} toast={false} bottom={40}>
      {all.length > 10 ? <Search value={q} onChange={setQ} style={{ marginBottom: 16 }} /> : null}
      <Options
        options={options}
        value={c?.value ?? ''}
        onPick={(o) => {
          if (o.off) return;
          tap();
          c?.pick(o.value);
          router.back();
        }}
      />
      {query && !options.length ? <Empty /> : null}
    </Page>
  );
}
