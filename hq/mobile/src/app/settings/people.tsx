import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PeopleList, type Who } from '@/components/people';
import { Page } from '@/components/settings';
import { peopleOf } from '@/hq/forms';
import { android } from '@/platform';

// Who something in a form is for. Each tick counts at once; going back keeps it.
export default function SettingsPeople() {
  const { k } = useLocalSearchParams<{ k: string }>();
  const p = peopleOf(k);
  const [value, setValue] = useState<Who>(p?.value ?? 'all');
  return (
    <Page title={p?.title ?? 'Team'} toast={false} bottom={40}>
      <View style={android && { marginTop: 8 }}>
        <PeopleList
          value={value}
          onChange={(v) => {
            setValue(v);
            p?.pick(v);
          }}
        />
      </View>
    </Page>
  );
}
