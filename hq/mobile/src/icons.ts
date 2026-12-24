// Every icon the app draws, once: an SF Symbol on iOS, a Material Symbol (Rounded) on Android. `-f` is the filled cut.
// To add one: a line here, then `node scripts/glyphs.mjs`.
import type { SFSymbol } from 'expo-symbols';

import type { GLYPHS } from '@/glyphs';

export const ICONS = {
  // moving around
  back: { ios: 'arrow.left', android: 'arrow_back' },
  close: { ios: 'xmark', android: 'close' },
  next: { ios: 'chevron.right', android: 'chevron_right' },
  up: { ios: 'chevron.up', android: 'keyboard_arrow_up' },
  down: { ios: 'chevron.down', android: 'keyboard_arrow_down' },
  toEnd: { ios: 'arrow.down', android: 'arrow_downward' },
  outside: { ios: 'arrow.up.right', android: 'open_in_new' },
  search: { ios: 'magnifyingglass', android: 'search' },
  more: { ios: 'ellipsis', android: 'more_vert' },
  to: { ios: 'arrow.right', android: 'arrow_forward' },

  // places
  overview: { ios: 'square.grid.2x2', android: 'grid_view' },
  team: { ios: 'person.2', android: 'group' },
  hash: { ios: 'number', android: 'tag' },
  tasks: { ios: 'checklist', android: 'checklist' },
  logs: { ios: 'text.bubble', android: 'forum' },
  work: { ios: 'clock', android: 'schedule' },
  gear: { ios: 'gearshape.fill', android: 'settings-f' },

  // doing things
  plus: { ios: 'plus', android: 'add' },
  minus: { ios: 'minus', android: 'remove' },
  hire: { ios: 'person.badge.plus', android: 'person_add' },
  edit: { ios: 'pencil', android: 'edit' },
  compose: { ios: 'square.and.pencil', android: 'edit_square' },
  trash: { ios: 'trash', android: 'delete' },
  clear: { ios: 'xmark.circle.fill', android: 'cancel-f' },
  send: { ios: 'arrow.up', android: 'arrow_upward' },
  upload: { ios: 'arrow.up.circle', android: 'upload' },
  download: { ios: 'arrow.down.circle', android: 'download' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
  share: { ios: 'square.and.arrow.up', android: 'share' },
  copy: { ios: 'doc.on.doc', android: 'content_copy' },
  link: { ios: 'link', android: 'link' },
  reply: { ios: 'arrowshape.turn.up.left', android: 'reply' },
  replied: { ios: 'arrowshape.turn.up.left.fill', android: 'reply' },
  forward: { ios: 'arrowshape.turn.up.right', android: 'forward' },
  pin: { ios: 'pin', android: 'keep' },
  unpin: { ios: 'pin.slash', android: 'keep_off' },
  unpinned: { ios: 'pin.slash.fill', android: 'keep_off-f' },
  markRead: { ios: 'envelope.open', android: 'done_all' },
  markUnread: { ios: 'envelope.badge', android: 'mark_chat_unread' },
  readAll: { ios: 'checkmark', android: 'done_all' },
  speak: { ios: 'speaker.wave.2', android: 'volume_up' },
  smile: { ios: 'face.smiling', android: 'add_reaction' },
  shuffle: { ios: 'shuffle', android: 'shuffle' },
  undo: { ios: 'arrow.uturn.backward', android: 'undo' },
  signOut: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
  scan: { ios: 'qrcode.viewfinder', android: 'qr_code_scanner' },
  torch: { ios: 'flashlight.off.fill', android: 'flashlight_on' },
  torchOn: { ios: 'flashlight.on.fill', android: 'flashlight_on-f' },
  show: { ios: 'eye', android: 'visibility' },
  hide: { ios: 'eye.slash', android: 'visibility_off' },
  test: { ios: 'play', android: 'play_arrow' },
  power: { ios: 'power', android: 'power' },
  privacy: { ios: 'hand.raised', android: 'shield' },
  report: { ios: 'flag', android: 'flag' },

  // how things stand
  check: { ios: 'checkmark', android: 'check' },
  worked: { ios: 'checkmark', android: 'done_all' },
  ok: { ios: 'checkmark.circle.fill', android: 'check_circle-f' },
  bad: { ios: 'xmark.circle.fill', android: 'error-f' },
  todo: { ios: 'circle', android: 'circle' },
  blocked: { ios: 'nosign', android: 'block' },
  warn: { ios: 'exclamationmark.triangle', android: 'warning' },
  warning: { ios: 'exclamationmark.triangle.fill', android: 'warning-f' },
  about: { ios: 'info.circle', android: 'info' },
  offline: { ios: 'wifi.slash', android: 'wifi_off' },
  crown: { ios: 'crown.fill', android: 'crown-f' },
  dot: { ios: 'circle.fill', android: 'circle-f' },

  // what an agent is doing
  agent: { ios: 'apple.terminal', android: 'terminal' },
  terminal: { ios: 'terminal', android: 'terminal' },
  writing: { ios: 'text.cursor', android: 'edit_note' },
  file: { ios: 'doc.text', android: 'description' },
  globe: { ios: 'globe', android: 'language' },
  host: { ios: 'globe', android: 'dns' },
  tools: { ios: 'wrench.and.screwdriver', android: 'build' },

  // the names the server sends with its settings (the web's Lucide names)
  paint: { ios: 'paintpalette.fill', android: 'palette-f' },
  chat: { ios: 'bubble.left.fill', android: 'chat_bubble-f' },
  message: { ios: 'bubble.left', android: 'chat_bubble' },
  bell: { ios: 'bell.fill', android: 'notifications-f' },
  bellOff: { ios: 'bell.slash', android: 'notifications_off' },
  keyboard: { ios: 'keyboard.fill', android: 'keyboard-f' },
  mic: { ios: 'mic.fill', android: 'mic-f' },
  cpu: { ios: 'cpu.fill', android: 'memory-f' },
  sparkle: { ios: 'sparkles', android: 'wand_stars-f' },
  play: { ios: 'play.fill', android: 'play_arrow-f' },
  wrench: { ios: 'wrench.adjustable.fill', android: 'build-f' },
  clock: { ios: 'clock.fill', android: 'schedule-f' },
  folder: { ios: 'folder.fill', android: 'folder-f' },
  branch: { ios: 'arrow.triangle.branch', android: 'account_tree-f' },
  server: { ios: 'server.rack', android: 'dns-f' },
  lock: { ios: 'lock.fill', android: 'lock-f' },
  key: { ios: 'key.fill', android: 'key-f' },
  tool: { ios: 'hammer.fill', android: 'construction' },
  info: { ios: 'info.circle.fill', android: 'info-f' },
  archive: { ios: 'archivebox.fill', android: 'inventory_2-f' },
  closed: { ios: 'archivebox', android: 'inventory_2' },
  user: { ios: 'person.fill', android: 'person-f' },
  users: { ios: 'person.2.fill', android: 'group-f' },
  plug: { ios: 'powerplug.fill', android: 'power-f' },
  book: { ios: 'book.fill', android: 'menu_book-f' },
  phone: { ios: 'iphone', android: 'mobile-f' },
  monitor: { ios: 'desktopcomputer', android: 'monitor-f' },
  bolt: { ios: 'bolt.fill', android: 'bolt-f' },
} as const satisfies Record<string, { ios: SFSymbol; android: keyof typeof GLYPHS }>;

export type IconName = keyof typeof ICONS;

// The server names an icon in its settings the way the web does; one this app doesn't know yet is a plain dot.
const ALIAS: Record<string, IconName> = { x: 'close', grid: 'overview', forum: 'logs', thread: 'logs', pencil: 'edit', external: 'outside', arrow: 'outside', zap: 'bolt', logout: 'signOut', listChecks: 'tasks', smilePlus: 'smile', volume: 'speak', fileText: 'file', discord: 'logs', team: 'users' };
export const iconOf = (name?: string | null): IconName => {
  if (!name) return 'dot';
  if (Object.hasOwn(ALIAS, name)) return ALIAS[name];
  return Object.hasOwn(ICONS, name) ? (name as IconName) : 'dot';
};
