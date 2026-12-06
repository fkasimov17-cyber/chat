/**
 * Suhbat — Frontend Application Entry Point
 * Connects the native WebSocket client, reactive state store, and 3-column UI modules.
 */

import { WsClient } from './wsClient.js';
import { state, subscribe, notify, upsertChat, saveSessionProfile } from './state.js';
import { initSidebar } from './ui/sidebar.js';
import { initChatPanel } from './ui/chatPanel.js';
import { initInfoPanel } from './ui/infoPanel.js';
import { initModals } from './ui/modals.js';

const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const wsUrl = `${wsProtocol}//${window.location.host}`;
const wsClient = new WsClient(wsUrl);

const modals = initModals({ wsClient });

const infoPanel = initInfoPanel({
  onOpenLightbox: modals.openLightbox,
});

const sidebar = initSidebar({
  onSelectChat: (chatId) => {
    state.activeChatId = chatId;
    state.replyTo = null;
    state.pendingAttachment = null;
  },
  onOpenProfileModal: modals.openProfileModal,
  onOpenNewChatModal: modals.openNewChatModal,
  onToggleInfoPanel: infoPanel.togglePanel,
});

const chatPanel = initChatPanel({
  wsClient,
  onToggleInfoPanel: infoPanel.togglePanel,
  onOpenLightbox: modals.openLightbox,
  onToast: modals.showToast,
  onRequireChatAction: () => {
    if (!state.currentUser) {
      modals.showToast('Avval ID orqali kiring');
      modals.openProfileModal();
    } else {
      modals.showToast('Xabar yuborish uchun avval suhbat tanlang yoki yarating');
      modals.openNewChatModal();
    }
  },
});

// Subscribe UI panels to state changes
subscribe(() => {
  sidebar.render();
  chatPanel.render();
  infoPanel.render();
});

// ---------------------------------------------------------------------------
// WebSocket Lifecycle & Real-Time Event Handlers
// ---------------------------------------------------------------------------
wsClient.on('status', (nextStatus) => {
  state.connectionStatus = nextStatus;
  notify('connection-status');
});

wsClient.on('open', () => {
  // Automatically re-register existing tab ID session on reconnect (never pre-fills a new session)
  if (state.currentUser?.id) {
    wsClient.send('auth:connect', {
      id: state.currentUser.id,
    });
  }
});

wsClient.on('auth:ready', ({ user, chats, directory }) => {
  const isFirstLogin = !state.currentUser || state.currentUser.id !== user.id;
  state.currentUser = user;
  saveSessionProfile(user);
  state.chats = Array.isArray(chats) ? chats : [];
  state.directory = directory || { users: [], rooms: [] };
  modals.renderDirectory();
  if (isFirstLogin) {
    modals.showToast(`Ulandi · Sizning ID: ${user.id}`);
  }
  notify('auth-ready');
});

wsClient.on('profile:updated', ({ user }) => {
  state.currentUser = user;
  saveSessionProfile(user);
  modals.showToast('Profil yangilandi');
  notify('profile-updated');
});

wsClient.on('user:updated', ({ user }) => {
  if (!user) return;
  for (const chat of state.chats) {
    if (chat.type === 'personal' && chat.peer?.id === user.id) {
      chat.peer = user;
      chat.title = user.displayName || user.name || `ID: ${user.id}`;
    }
    if (Array.isArray(chat.members)) {
      chat.members = chat.members.map((m) => (m.id === user.id ? user : m));
    }
  }
  notify('user-updated');
});

wsClient.on('directory:update', (directory) => {
  state.directory = directory || { users: [], rooms: [] };
  modals.renderDirectory();
});

wsClient.on('chat:created', ({ chat, activate }) => {
  if (!chat) return;
  upsertChat(chat);
  if (activate) {
    state.activeChatId = chat.id;
    state.unreadByChat.set(chat.id, 0);
  }
  notify('chat-created');
});

wsClient.on('chat:updated', ({ chat }) => {
  if (!chat) return;
  upsertChat(chat);
  notify('chat-updated');
});

wsClient.on('message:ack', ({ tempId, message }) => {
  const chat = state.chats.find((c) => c.id === message?.chatId);
  if (!chat) return;

  const idx = tempId ? chat.messages.findIndex((m) => m.id === tempId || m.tempId === tempId) : -1;
  if (idx !== -1) {
    chat.messages[idx] = message;
  } else if (!chat.messages.some((m) => m.id === message.id)) {
    chat.messages.push(message);
  }
  notify('message-ack');
});

wsClient.on('message:new', ({ message }) => {
  const chat = state.chats.find((c) => c.id === message?.chatId);
  if (!chat) return;

  if (!chat.messages.some((m) => m.id === message.id)) {
    chat.messages.push(message);
  }

  // Clear typing state for sender once their message arrives
  const typingMap = state.typingByChat.get(chat.id);
  if (typingMap) typingMap.delete(message.senderId);

  if (state.activeChatId !== chat.id) {
    const prev = state.unreadByChat.get(chat.id) || 0;
    state.unreadByChat.set(chat.id, prev + 1);
  }
  notify('message-new');
});

wsClient.on('message:read_receipt', ({ chatId, messageIds, readerId }) => {
  const chat = state.chats.find((c) => c.id === chatId);
  if (!chat) return;

  const idSet = new Set(messageIds || []);
  for (const msg of chat.messages) {
    if (idSet.has(msg.id)) {
      if (!Array.isArray(msg.readBy)) msg.readBy = [];
      if (!msg.readBy.includes(readerId)) msg.readBy.push(readerId);
    }
  }
  notify('read-receipt');
});

const typingTimers = new Map();

wsClient.on('typing:update', ({ chatId, userId, userName, isTyping }) => {
  if (!state.typingByChat.has(chatId)) {
    state.typingByChat.set(chatId, new Map());
  }
  const map = state.typingByChat.get(chatId);
  const timerKey = `${chatId}:${userId}`;
  clearTimeout(typingTimers.get(timerKey));

  if (isTyping) {
    map.set(userId, userName);
    typingTimers.set(
      timerKey,
      setTimeout(() => {
        map.delete(userId);
        notify('typing-timeout');
      }, 3500)
    );
  } else {
    map.delete(userId);
  }
  notify('typing-update');
});

wsClient.on('error', ({ message }) => {
  if (message) modals.showToast(message);
});

// Initial clean render (empty states) & connect WebSocket
notify('init');
wsClient.connect();
