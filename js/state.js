/**
 * Central application state for Suhbat.
 * Strictly initialized empty — zero mock chats, messages, or profile fields.
 */

const SESSION_KEY = 'suhbat_session_profile_v1';

function loadSessionProfile() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSessionProfile(user) {
  try {
    if (!user) {
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
    }
  } catch {
    // Ignore storage errors
  }
}

export const state = {
  connectionStatus: 'connecting', // 'connecting' | 'connected'
  currentUser: loadSessionProfile(),
  chats: [],
  activeChatId: null,
  filter: 'all', // 'all' | 'personal' | 'group' | 'channel'
  searchQuery: '',
  directory: {
    users: [],
    rooms: [],
  },
  typingByChat: new Map(),      // chatId -> Map<userId, userName>
  unreadByChat: new Map(),      // chatId -> number
  notificationsByChat: new Map(), // chatId -> boolean
  replyTo: null,                // { id, senderName, text }
  pendingAttachment: null,      // { name, mimeType, dataUrl }
  infoPanelOpen: true,
};

const subscribers = new Set();

export function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export function notify(reason = 'update') {
  for (const fn of subscribers) {
    fn(state, reason);
  }
}

export function getActiveChat() {
  if (!state.activeChatId) return null;
  return state.chats.find((c) => c.id === state.activeChatId) || null;
}

export function upsertChat(incomingChat) {
  const idx = state.chats.findIndex((c) => c.id === incomingChat.id);
  if (idx === -1) {
    state.chats.unshift(incomingChat);
  } else {
    state.chats[idx] = incomingChat;
  }
}
