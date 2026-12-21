import { createElement } from 'react';

import { C, F } from '@/theme';

export type PickOpt = { value: string; label: string };

// Web stand-in for the SwiftUI menu picker: the browser's own select, so the screens still work in a browser.
export function Picker({ value, options, onChange, label, disabled }: { value: string; options: PickOpt[]; onChange: (v: string) => void; label: string; disabled?: boolean }) {
  return createElement(
    'select',
    {
      value,
      disabled,
      'aria-label': label,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      style: { maxWidth: 190, height: 30, padding: '0 6px', borderRadius: 7, border: 0, background: 'transparent', color: C.muted, fontFamily: F.regular, fontSize: 15, textAlign: 'right' },
    },
    options.map((o) => createElement('option', { key: o.value, value: o.value, style: { background: C.surface } }, o.label)),
  );
}
