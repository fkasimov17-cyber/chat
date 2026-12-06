/**
 * Right Info Panel ("Ma'lumot") UI Module
 * Strictly unpopulated on initial load; dynamically displays active chat/user
 * details, notifications toggle, and shared media grid once a chat is selected.
 */

import { state, getActiveChat } from '../state.js';
import { getInitials } from '../utils/formatters.js';

export function initInfoPanel({ onOpenLightbox }) {
  const appShell = document.getElementById('app');
  const btnCloseInfo = document.getElementById('btn-close-info');
  const infoEmptyEl = document.getElementById('info-empty');
  const infoContentEl = document.getElementById('info-content');

  const avatarEl = document.getElementById('info-avatar');
  const nameEl = document.getElementById('info-name');
  const statusEl = document.getElementById('info-status');
  const bioEl = document.getElementById('info-bio');
  const usernameEl = document.getElementById('info-username');
  const idEl = document.getElementById('info-id');
  const notifToggle = document.getElementById('toggle-notifications');
  const mediaCountEl = document.getElementById('info-media-count');
  const mediaGridEl = document.getElementById('info-media-grid');
  const mediaEmptyEl = document.getElementById('info-media-empty');

  function setPanelOpen(isOpen) {
    state.infoPanelOpen = isOpen;
    appShell.classList.toggle('info-collapsed', !isOpen);
  }

  function togglePanel() {
    setPanelOpen(!state.infoPanelOpen);
  }

  btnCloseInfo.addEventListener('click', () => setPanelOpen(false));

  notifToggle.addEventListener('change', () => {
    const chat = getActiveChat();
    if (!chat) return;
    state.notificationsByChat.set(chat.id, notifToggle.checked);
  });

  function setField(el, value, prefix = '') {
    const trimmed = String(value || '').trim();
    if (trimmed) {
      el.textContent = `${prefix}${trimmed}`;
      el.classList.remove('empty-field');
    } else {
      el.textContent = '—';
      el.classList.add('empty-field');
    }
  }

  function render() {
    const chat = getActiveChat();

    if (!chat) {
      infoEmptyEl.classList.remove('hidden');
      infoContentEl.classList.add('hidden');
      return;
    }

    infoEmptyEl.classList.add('hidden');
    infoContentEl.classList.remove('hidden');

    avatarEl.style.backgroundColor = chat.peer?.avatarColor || '#3B82F6';
    avatarEl.textContent = getInitials(chat.title);
    nameEl.textContent = chat.title;

    statusEl.classList.remove('online');
    if (chat.type === 'personal') {
      const online = Boolean(chat.peer?.online);
      statusEl.textContent = online ? 'onlayn' : (chat.peer?.status || 'oflayn');
      if (online) statusEl.classList.add('online');

      setField(bioEl, chat.peer?.bio);
      setField(usernameEl, chat.peer?.username, '@');
      setField(idEl, chat.peer?.id);
    } else {
      const label = chat.type === 'group' ? "a'zo" : 'obunachi';
      statusEl.textContent = `${chat.memberCount || chat.members?.length || 1} ${label}`;
      setField(bioEl, chat.description);
      setField(usernameEl, '');
      setField(idEl, chat.id);
    }

    const mutedSetting = state.notificationsByChat.get(chat.id);
    notifToggle.checked = mutedSetting === undefined ? true : mutedSetting;

    // Populate shared media grid purely from real image messages in this chat
    const images = chat.messages.filter((m) => m.kind === 'image' && m.attachment?.dataUrl);
    mediaCountEl.textContent = String(images.length);
    mediaGridEl.innerHTML = '';

    if (images.length === 0) {
      mediaEmptyEl.classList.remove('hidden');
    } else {
      mediaEmptyEl.classList.add('hidden');
      for (const msg of images.slice().reverse()) {
        const thumb = document.createElement('img');
        thumb.className = 'media-thumb';
        thumb.src = msg.attachment.dataUrl;
        thumb.alt = msg.attachment.name || 'Umumiy media';
        thumb.addEventListener('click', () => onOpenLightbox(thumb.src));
        mediaGridEl.appendChild(thumb);
      }
    }
  }

  return { render, togglePanel, setPanelOpen };
}
