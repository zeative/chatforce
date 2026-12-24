// Material's dialog, menu and action sheet, behind tell(), confirm() and choose() in ask.ts.
import { useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { drop, first, spoken, sub, type Open } from '@/ask';
import { Sheet, SheetRow } from '@/components/sheet';
import { Icon, Press, T } from '@/components/ui';
import { C, EM } from '@/theme';

type Dlg = Extract<Open, { kind: 'dialog' }>;
type List = Extract<Open, { kind: 'sheet' }>;

export function Asker() {
  const o = useSyncExternalStore(sub, first, first);
  const said = useSyncExternalStore(sub, spoken, spoken);
  if (!o) return said ? <Snack key={said.id} text={said.text} /> : null;
  if (o.kind === 'dialog') return <Dialog key={o.id} o={o} />;
  return o.from ? <Menu key={o.id} o={o} /> : <Actions key={o.id} o={o} />;
}

// Above the composer or the navigation bar, whichever the page has.
function Snack({ text }: { text: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View entering={FadeInDown.duration(200)} style={[st.snack, { bottom: insets.bottom + 72 }]} accessibilityLiveRegion="polite" pointerEvents="none">
      <Icon name="ok" size={20} color="#14723c" />
      <T w="semibold" size={14} lh={20} color={C.ink} style={{ flex: 1 }}>{text}</T>
    </Animated.View>
  );
}

function Dialog({ o }: { o: Dlg }) {
  const { only } = o;
  // "Remove OpenAI? Voice notes stop working." reads as a question and what happens then.
  const cut = o.q.text ? null : /^([^?]{3,}\?)\s+(.+)$/s.exec(o.q.title);
  const q = cut ? { ...o.q, title: cut[1], text: cut[2] } : o.q;
  const reduce = useReducedMotion();
  const end = (v: boolean) => {
    drop(o.id);
    o.done(v);
  };
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => end(false)}>
      <Pressable style={st.scrim} onPress={() => end(false)} accessible={false}>
        <Animated.View entering={reduce ? undefined : ZoomIn.duration(200).easing(Easing.bezier(...EM.in).factory()).withInitialValues({ transform: [{ scale: 0.9 }] })} style={{ width: '100%', maxWidth: 560 }}>
          <Pressable style={st.dialog} accessible={false} accessibilityViewIsModal>
            <T size={17} lh={24} w="semibold" color={C.text} accessibilityRole="header">{q.title}</T>
            {q.text ? (
              <ScrollView style={{ maxHeight: 320, marginTop: 12 }}>
                <T size={15} lh={22} color={C.sub}>{q.text}</T>
              </ScrollView>
            ) : null}
            <View style={st.buttons}>
              {only ? null : <Button label={q.cancel ?? 'Cancel'} quiet onPress={() => end(false)} />}
              <Button label={only ? 'Close' : q.ok} danger={q.danger} onPress={() => end(true)} />
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function Button({ label, danger, quiet, onPress }: { label: string; danger?: boolean; quiet?: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" hitSlop={4} style={st.button} down={0.6}>
      <T w="semibold" size={14} lh={20} color={danger ? C.red : quiet ? C.sub : C.accent}>{label}</T>
    </Press>
  );
}

// A row's own menu: its top right corner at the three dots, or above them near the bottom of the screen.
const ROW = 48;
function Menu({ o }: { o: List }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const from = o.from!;
  const tall = o.items.length * ROW + 16;
  const above = from.y + from.h + tall > height - insets.bottom - 8;
  const end = (v: number | null) => {
    drop(o.id);
    o.done(v);
  };
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => end(null)}>
      <Pressable style={{ flex: 1 }} onPress={() => end(null)} accessibilityLabel="Close menu">
        <Animated.View
          entering={reduce ? FadeIn.duration(150) : ZoomIn.duration(200).easing(Easing.bezier(...EM.in).factory()).withInitialValues({ transform: [{ scale: 0.7 }] })}
          style={[st.menu, { right: Math.max(4, width - from.x - from.w + 4), maxWidth: 280, transformOrigin: above ? 'right bottom' : 'right top' }, above ? { bottom: Math.max(insets.bottom + 8, height - from.y - 8) } : { top: from.y + from.h - 8 }]}
          accessibilityRole="menu">
          {o.items.map((it, i) => (
            <Press key={it.label} onPress={() => end(i)} accessibilityRole="menuitem" style={st.item} down="rgba(255,255,255,0.06)">
              {it.icon ? <Icon name={it.icon} size={24} color={it.danger ? C.red : C.muted} /> : null}
              <T w="medium" size={16} lh={24} color={it.danger ? C.red : C.text} style={{ flexShrink: 1 }}>{it.label}</T>
            </Press>
          ))}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function Actions({ o }: { o: List }) {
  const [open, setOpen] = useState(true);
  const [got, setGot] = useState<number | null>(null);
  return (
    <Sheet
      open={open}
      title={o.title}
      onClose={() => setOpen(false)}
      onGone={() => {
        drop(o.id);
        o.done(got);
      }}>
      {o.items.map((it, i) => (
        <SheetRow
          key={it.label}
          icon={it.icon}
          label={it.label}
          danger={it.danger}
          onPress={() => {
            setGot(i);
            setOpen(false);
          }}
        />
      ))}
    </Sheet>
  );
}

const st = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 48 },
  dialog: { minWidth: 280, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.pop, padding: 24, cursor: 'auto', elevation: 6 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 20, marginRight: -8, marginBottom: -4 },
  button: { minHeight: 40, minWidth: 48, paddingHorizontal: 12, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  snack: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, backgroundColor: '#e6e6e9', elevation: 6 },
  menu: { position: 'absolute', minWidth: 184, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.pop, elevation: 6, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: ROW, paddingHorizontal: 16 },
});
