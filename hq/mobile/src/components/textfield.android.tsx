import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import type { TextFieldProps } from '@/components/textfield';
import { T } from '@/components/ui';
import { C, F } from '@/theme';

const QUIET = '#b3b5bc';

// Material's outlined text field: the name sits inside while it's empty and moves into the line once there is text or
// focus. Nothing is ever written under it but an error.
export function TextField({ label, error, end, box, multiline, style, ref, placeholder, onFocus, onBlur, value, ...rest }: TextFieldProps) {
  const [focus, setFocus] = useState(false);
  const up = focus || !!value;
  const at = useSharedValue(up ? 1 : 0);
  useEffect(() => {
    at.set(withTiming(up ? 1 : 0, { duration: 150 }));
  }, [up, at]);
  const move = useAnimatedStyle(() => ({ top: interpolate(at.get(), [0, 1], [16, -8]), left: interpolate(at.get(), [0, 1], [12, 12]) }));
  const size = useAnimatedStyle(() => ({ fontSize: interpolate(at.get(), [0, 1], [16, 12]), lineHeight: interpolate(at.get(), [0, 1], [24, 16]) }));
  const line = error ? C.redText : focus ? C.accent : C.dim;
  return (
    <View style={[{ marginLeft: 16, marginRight: 16 }, box]}>
      <View style={{ minHeight: multiline ? 120 : 56, justifyContent: 'center' }}>
        <View style={[StyleSheet.absoluteFill, { borderRadius: 12, borderWidth: focus || error ? 2 : 1, borderColor: line }]} pointerEvents="none" />
        <TextInput
          ref={ref}
          value={value}
          placeholder={focus ? placeholder : undefined}
          placeholderTextColor={C.muted}
          autoCorrect={false}
          autoCapitalize="none"
          selectionColor="rgba(255,122,43,0.4)"
          cursorColor={C.accent}
          selectionHandleColor={C.accent}
          returnKeyType={multiline ? 'default' : 'done'}
          multiline={multiline}
          accessibilityLabel={label}
          {...rest}
          onFocus={(e) => (setFocus(true), onFocus?.(e))}
          onBlur={(e) => (setFocus(false), onBlur?.(e))}
          style={[st.input, multiline && { minHeight: 120, maxHeight: 240, paddingVertical: 16, fontSize: 15, lineHeight: 22, textAlignVertical: 'top' }, !!end && { paddingRight: 56 }, style]}
        />
        <Animated.View style={[st.label, move]} pointerEvents="none">
          <Animated.Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[{ fontFamily: F.medium, color: error ? C.redText : focus ? C.accent : QUIET, includeFontPadding: false }, size]}>
            {label}
          </Animated.Text>
        </Animated.View>
        {end ? <View style={st.end}>{end}</View> : null}
      </View>
      {error ? <T size={12} lh={16} color={C.redText} style={{ marginTop: 4, marginHorizontal: 16 }} accessibilityLiveRegion="polite">{error}</T> : null}
    </View>
  );
}

const st = StyleSheet.create({
  input: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 0, color: C.text, fontFamily: F.regular, fontSize: 16 },
  label: { position: 'absolute', paddingHorizontal: 4, maxWidth: '85%', backgroundColor: C.base },
  end: { position: 'absolute', right: 4, top: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
