import type { ReactNode, Ref } from 'react';
import { StyleSheet, TextInput, View, type StyleProp, type TextInputInstance, type TextInputProps, type ViewStyle } from 'react-native';

import { Heading, S, st } from '@/components/settings';
import { T } from '@/components/ui';
import { C, F } from '@/theme';

export type TextFieldProps = TextInputProps & {
  label: string;
  error?: string;
  // Sits at the right end, inside the box: an eye, a plus.
  end?: ReactNode;
  ref?: Ref<TextInputInstance>;
  box?: StyleProp<ViewStyle>;
};

// A box to type in with its name above it, as on iOS's settings pages. Android has its own (textfield.android.tsx).
export function TextField({ label, error, end, box, multiline, style, ref, ...rest }: TextFieldProps) {
  return (
    <View style={box}>
      <View style={st.head}>
        <Heading>{label}</Heading>
      </View>
      <View>
        <TextInput
          ref={ref}
          placeholderTextColor={S.dim}
          autoCorrect={false}
          autoCapitalize="none"
          keyboardAppearance="dark"
          selectionColor={C.accent}
          returnKeyType={multiline ? 'default' : 'done'}
          scrollEnabled={false}
          multiline={multiline}
          accessibilityLabel={label}
          {...rest}
          style={[s.box, multiline && { minHeight: 160, paddingTop: 13, paddingBottom: 13, lineHeight: 23, textAlignVertical: 'top' }, !!end && { paddingRight: 52 }, !!error && { borderColor: C.redText }, style]}
        />
        {end ? <View style={s.end}>{end}</View> : null}
      </View>
      {error ? <T size={13} lh={18} color={C.redText} style={st.foot} accessibilityLiveRegion="polite">{error}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { marginHorizontal: 16, minHeight: 50, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field, color: '#fff', fontFamily: F.regular, fontSize: 16 },
  end: { position: 'absolute', right: 18, top: 1, bottom: 1, minWidth: 48, maxHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
