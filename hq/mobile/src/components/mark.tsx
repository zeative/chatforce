import Svg, { Path } from 'react-native-svg';

import { C } from '@/theme';

// Chatforce's mark, a speech bubble with three dots growing, as on the web.
export function Mark({ size = 96, color = C.accent }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="6 7.5 88 88">
      <Path d="M30 14H70C82.15 14 92 23.85 92 36V52C92 64.15 82.15 74 70 74H36.07Q24.9 84.75 13 89L17.86 70.35C11.92 66.41 8 59.66 8 52V36C8 23.85 17.85 14 30 14ZM58.5 44.5C58.5 50.3 63.2 55 69 55C74.8 55 79.5 50.3 79.5 44.5C79.5 38.7 74.8 34 69 34C63.2 34 58.5 38.7 58.5 44.5ZM37 47C37 51.42 40.58 55 45 55C49.42 55 53 51.42 53 47C53 42.58 49.42 39 45 39C40.58 39 37 42.58 37 47ZM20.5 49.5C20.5 52.54 22.96 55 26 55C29.04 55 31.5 52.54 31.5 49.5C31.5 46.46 29.04 44 26 44C22.96 44 20.5 46.46 20.5 49.5Z" fill={color} fillRule="evenodd" />
    </Svg>
  );
}
