import { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, Mask, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';

// The web's dot texture over whatever it sits in, fading out from the middle when asked.
export function Dots({ step = 12, color = 'rgba(255,255,255,0.09)', fade }: { step?: number; color?: string; fade?: boolean }) {
  const id = useId().replace(/\W/g, '');
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <Pattern id={`d${id}`} width={step} height={step} patternUnits="userSpaceOnUse">
          <Circle cx={1.3} cy={1.3} r={1.1} fill={color} />
        </Pattern>
        <RadialGradient id={`f${id}`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#fff" stopOpacity={1} />
          <Stop offset="0.75" stopColor="#fff" stopOpacity={0} />
        </RadialGradient>
        <Mask id={`m${id}`}>
          <Rect width="100%" height="100%" fill={`url(#f${id})`} />
        </Mask>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#d${id})`} mask={fade ? `url(#m${id})` : undefined} />
    </Svg>
  );
}
