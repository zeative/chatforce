import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';

import { cannedReplies, notifications, seedMessages, seedPins, type Msg, type PersonId } from '@/data';

type Pin = { id: string; author: PersonId; when: string; text: string };
type Settings = { replies: boolean; blocked: boolean; finished: boolean; anyMessage: boolean; liveActivity: boolean };

type Store = {
  messages: Record<string, Msg[]>;
  send: (thread: string, text: string, o?: { replier?: PersonId; photos?: string[]; replyTo?: string }) => void;
  replyTo: Record<string, string | undefined>;
  setReply: (thread: string, id?: string) => void;
  markUnread: (thread: string) => void;
  react: (thread: string, id: string, emoji: string) => void;
  pins: Record<string, Pin[]>;
  pin: (thread: string, m: Msg) => void;
  unpin: (thread: string, id: string) => void;
  read: Set<string>;
  markRead: (id: string) => void;
  markAllRead: () => void;
  unreadThreads: Set<string>;
  openThread: (thread: string) => void;
  settings: Settings;
  setSetting: (k: keyof Settings, v: boolean) => void;
  hair: number;
  setHair: (i: number) => void;
  signedIn: boolean;
  setSignedIn: (v: boolean) => void;
};

const Ctx = createContext<Store | null>(null);

const now = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState(seedMessages);
  const [pins, setPins] = useState<Record<string, Pin[]>>(seedPins);
  const [read, setRead] = useState<Set<string>>(new Set(notifications.filter((n) => n.earlier).map((n) => n.id)));
  const [unreadThreads, setUnreadThreads] = useState(new Set(['commands', 'billing-api', 'dm:qa', 'dm:manager']));
  const [settings, setSettings] = useState<Settings>({ replies: true, blocked: true, finished: true, anyMessage: false, liveActivity: true });
  const [hair, setHair] = useState(-1);
  const [signedIn, setSignedIn] = useState(true);
  const turn = useRef(0);

  const [replyTo, setReplyTo] = useState<Record<string, string | undefined>>({});
  const setReply = useCallback((thread: string, id?: string) => setReplyTo((r) => ({ ...r, [thread]: id })), []);
  const markUnread = useCallback((thread: string) => setUnreadThreads((s) => new Set(s).add(thread)), []);

  const send = useCallback((thread: string, text: string, o?: { replier?: PersonId; photos?: string[]; replyTo?: string }) => {
    const { replier, photos, replyTo: re } = o ?? {};
    const id = `u${Date.now()}`;
    setMessages((all) => ({ ...all, [thread]: [...(all[thread] ?? []), { id, author: 'owner', time: now(), text, photos: photos?.length ? photos : undefined, replyTo: re }] }));
    setReplyTo((r) => ({ ...r, [thread]: undefined }));
    if (!replier) return;
    // The agent shows "Thinking…" while it works, then answers in place, as on the web.
    const tid = `t${Date.now()}`;
    setTimeout(() => {
      setMessages((all) => ({ ...all, [thread]: [...(all[thread] ?? []), { id: tid, author: replier, time: now(), text: '', thinking: true }] }));
    }, 700);
    const lines = cannedReplies[replier] ?? ['On it.'];
    const reply = lines[turn.current++ % lines.length];
    setTimeout(() => {
      setMessages((all) => ({
        ...all,
        [thread]: (all[thread] ?? []).map((m) => (m.id === tid ? { ...m, thinking: false, time: now(), text: reply } : m)),
      }));
    }, 3200);
  }, []);

  const react = useCallback((thread: string, id: string, emoji: string) => {
    setMessages((all) => ({
      ...all,
      [thread]: (all[thread] ?? []).map((m) => {
        if (m.id !== id) return m;
        const rs = [...(m.reactions ?? [])];
        const i = rs.findIndex((r) => r.emoji === emoji);
        if (i < 0) rs.push({ emoji, count: 1, mine: true });
        else if (rs[i].mine) {
          if (rs[i].count > 1) rs[i] = { ...rs[i], count: rs[i].count - 1, mine: false };
          else rs.splice(i, 1);
        }
        else rs[i] = { ...rs[i], count: rs[i].count + 1, mine: true };
        return { ...m, reactions: rs };
      }),
    }));
  }, []);

  const pin = useCallback((thread: string, m: Msg) => {
    setPins((all) => {
      const list = all[thread] ?? [];
      if (list.some((p) => p.id === m.id)) return all;
      return { ...all, [thread]: [{ id: m.id, author: m.author, when: `Today at ${m.time}`, text: m.text }, ...list] };
    });
  }, []);
  const unpin = useCallback((thread: string, id: string) => {
    setPins((all) => ({ ...all, [thread]: (all[thread] ?? []).filter((p) => p.id !== id) }));
  }, []);

  const markRead = useCallback((id: string) => setRead((s) => new Set(s).add(id)), []);
  const markAllRead = useCallback(() => setRead(new Set(notifications.map((n) => n.id))), []);
  const openThread = useCallback((thread: string) => {
    setUnreadThreads((s) => {
      if (!s.has(thread)) return s;
      const n = new Set(s);
      n.delete(thread);
      return n;
    });
  }, []);
  const setSetting = useCallback((k: keyof Settings, v: boolean) => setSettings((s) => ({ ...s, [k]: v })), []);

  const value = useMemo(
    () => ({ messages, send, replyTo, setReply, markUnread, react, pins, pin, unpin, read, markRead, markAllRead, unreadThreads, openThread, settings, setSetting, hair, setHair, signedIn, setSignedIn }),
    [messages, send, replyTo, setReply, markUnread, react, pins, pin, unpin, read, markRead, markAllRead, unreadThreads, openThread, settings, setSetting, hair, signedIn],
  );
  return <Ctx value={value}>{children}</Ctx>;
}

export function useStore() {
  const s = use(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}
