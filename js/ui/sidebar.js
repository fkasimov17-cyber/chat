/**
 * Left Sidebar UI Module
 * Handles search, filter tabs, dynamic chat list, empty state actions,
 * dropdown menu, and live WebSocket connection status bar.
 */

import { state, notify } from '../state.js';
import { formatTime, getInitials } from '../utils/formatters.js';

export function initSidebar({ onSelectChat, onOpenProfileModal, onOpenNewChatModal, onToggleInfoPanel }) {
  const btnMenu = document.getElementById('btn-menu');
  const mainMenu = document.getElementById('main-menu');
  const menuProfile = document.getElementById('menu-profile');
  const menuProfileLabel = document.getElementById('menu-profile-label');
  const menuNewChat = document.getElementById('menu-new-chat');
  const menuToggleInfo = document.getElementById('menu-toggle-info');
  const btnCloudSync = document.getElementById('btn-cloud-sync');
  const btnEmptyProfile = document.getElementById('btn-empty-profile');
  const btnEmptyNewChat = document.getElementById('btn-empty-new-chat');
  const searchInput = document.getElementById('chat-search');
  const tabButtons = document.querySelectorAll('.filter-tabs .tab-btn');
  const chatListEl = document.getElementById('chat-list');
  const chatListEmptyEl = document.getElementById('chat-list-empty');
  const syncIconEl = document.getElementById('sync-icon');
  const syncTextEl = document.getElementById('sync-status-text');

  function closeMenu() {
    mainMenu.classList.add('hidden');
    btnMenu.setAttribute('aria-expanded', 'false');
  }

  btnMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = mainMenu.classList.contains('hidden');
    mainMenu.classList.toggle('hidden', !isHidden);
    btnMenu.setAttribute('aria-expanded', String(isHidden));
  });

  document.addEventListener('click', (e) => {
    if (!mainMenu.contains(e.target) && e.target !== btnMenu) {
      closeMenu();
    }
  });

  menuProfile.addEventListener('click', () => {
    closeMenu();
    onOpenProfileModal();
  });

  menuNewChat.addEventListener('click', () => {
    closeMenu();
    onOpenNewChatModal();
  });

  menuToggleInfo.addEventListener('click', () => {
    closeMenu();
    onToggleInfoPanel();
  });

  btnCloudSync.addEventListener('click', () => {
    if (!state.currentUser) {
      onOpenProfileModal();
    } else {
      onOpenNewChatModal();
    }
  });

  btnEmptyProfile.addEventListener('click', onOpenProfileModal);
  btnEmptyNewChat.addEventListener('click', () => {
    if (!state.currentUser) {
      onOpenProfileModal();
    } else {
      onOpenNewChatModal();
    }
  });

  searchInput.addEventListener('input', () => {
    state.searchQuery = searchInput.value.trim().toLowerCase();
    render();
  });

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter || 'all';
      tabButtons.forEach((t) => {
        const active = t === btn;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      render();
    });
  });

  function getLastMessagePreview(chat) {
    const typingUsers = state.typingByChat.get(chat.id);
    if (typingUsers && typingUsers.size > 0) {
      const names = Array.from(typingUsers.values());
      return {
        text: chat.type === 'personal' ? 'yozmoqda...' : `${names[0]} yozmoqda...`,
        isTyping: true,
        time: formatTime(chat.messages[chat.messages.length - 1]?.createdAt),
      };
    }

    const last = chat.messages[chat.messages.length - 1];
    if (!last) {
      return {
        text: chat.type === 'channel' ? 'Kanal yaratildi' : 'Suhbat boshlandi',
        isTyping: false,
        time: '',
      };
    }

    let previewText = last.text;
    if (!previewText) {
      if (last.kind === 'image') previewText = 'Rasm';
      else if (last.kind === 'voice') previewText = 'Ovozli xabar';
    }

    const prefix =
      last.senderId === state.currentUser?.id
        ? 'Siz: '
        : chat.type !== 'personal'
          ? `${last.senderName}: `
          : '';

    return {
      text: `${prefix}${previewText}`,
      isTyping: false,
      time: formatTime(last.createdAt),
    };
  }

  function renderStatusBar() {
    if (state.connectionStatus === 'connected') {
      syncIconEl.classList.add('connected');
      syncIconEl.classList.remove('connecting');
      syncTextEl.textContent = 'Bulut bilan sinxronlangan';
    } else {
      syncIconEl.classList.remove('connected');
      syncIconEl.classList.add('connecting');
      syncTextEl.textContent = 'Ulanmoqda...';
    }
  }

  function render() {
    renderStatusBar();

    if (state.currentUser) {
      menuProfileLabel.textContent = `ID: ${state.currentUser.id}`;
      btnEmptyProfile.classList.add('hidden');
    } else {
      menuProfileLabel.textContent = 'ID orqali kirish';
      btnEmptyProfile.classList.remove('hidden');
    }

    // Remove previously rendered dynamic chat items while keeping #chat-list-empty
    chatListEl.querySelectorAll('.chat-item').forEach((node) => node.remove());

    const filtered = state.chats
      .filter((chat) => {
        if (state.filter !== 'all' && chat.type !== state.filter) return false;
        if (state.searchQuery) {
          return chat.title.toLowerCase().includes(state.searchQuery);
        }
        return true;
      })
      .sort((a, b) => {
        const ta = a.messages[a.messages.length - 1]?.createdAt || a.createdAt || 0;
        const tb = b.messages[b.messages.length - 1]?.createdAt || b.createdAt || 0;
        return tb - ta;
      });

    if (filtered.length === 0) {
      chatListEmptyEl.classList.remove('hidden');
      return;
    }

    chatListEmptyEl.classList.add('hidden');

    for (const chat of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chat-item${chat.id === state.activeChatId ? ' active' : ''}`;
      btn.setAttribute('role', 'listitem');

      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'chat-item-avatar-wrap';

      const avatar = document.createElement('div');
      avatar.className = 'avatar avatar-md';
      avatar.style.backgroundColor = chat.peer?.avatarColor || '#3B82F6';
      avatar.textContent = getInitials(chat.title);
      avatarWrap.appendChild(avatar);

      if (chat.type === 'personal' && chat.peer?.online) {
        const dot = document.createElement('span');
        dot.className = 'online-dot';
        avatarWrap.appendChild(dot);
      }

      const body = document.createElement('div');
      body.className = 'chat-item-body';

      const topRow = document.createElement('div');
      topRow.className = 'chat-item-top';

      const titleEl = document.createElement('span');
      titleEl.className = 'chat-item-title';
      titleEl.textContent = chat.title;

      const previewInfo = getLastMessagePreview(chat);

      const timeEl = document.createElement('span');
      timeEl.className = 'chat-item-time';
      timeEl.textContent = previewInfo.time;

      topRow.append(titleEl, timeEl);

      const bottomRow = document.createElement('div');
      bottomRow.className = 'chat-item-bottom';

      const previewEl = document.createElement('span');
      previewEl.className = `chat-item-preview${previewInfo.isTyping ? ' typing' : ''}`;
      previewEl.textContent = previewInfo.text;

      bottomRow.appendChild(previewEl);

      const unread = state.unreadByChat.get(chat.id) || 0;
      if (unread > 0) {
        const badge = document.createElement('span');
        badge.className = 'unread-badge';
        badge.textContent = unread > 99 ? '99+' : String(unread);
        bottomRow.appendChild(badge);
      }

      body.append(topRow, bottomRow);
      btn.append(avatarWrap, body);

      btn.addEventListener('click', () => {
        state.unreadByChat.set(chat.id, 0);
        onSelectChat(chat.id);
        notify('chat-selected');
      });

      chatListEl.appendChild(btn);
    }
  }

  return { render };
}
