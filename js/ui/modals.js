/**
 * Modals, ID Login, Directory, Lightbox, and Toast UI Module
 */

import { state } from '../state.js';
import { getInitials } from '../utils/formatters.js';

export function initModals({ wsClient }) {
  const modalProfile = document.getElementById('modal-profile');
  const modalProfileTitle = document.getElementById('modal-profile-title');

  const formIdLogin = document.getElementById('form-id-login');
  const inputLoginId = document.getElementById('input-login-id');
  const btnAutoId = document.getElementById('btn-auto-id');

  const formProfile = document.getElementById('form-profile');
  const profileOwnIdEl = document.getElementById('profile-own-id');
  const btnCopyId = document.getElementById('btn-copy-id');
  const inputName = document.getElementById('input-profile-name');
  const inputUsername = document.getElementById('input-profile-username');
  const inputBio = document.getElementById('input-profile-bio');

  const modalNewChat = document.getElementById('modal-new-chat');
  const modeTabs = modalNewChat.querySelectorAll('.modal-tab');
  const personalPane = document.getElementById('new-chat-personal-pane');
  const formFindById = document.getElementById('form-find-by-id');
  const inputTargetId = document.getElementById('input-target-id');
  const createRoomForm = document.getElementById('form-create-room');
  const roomTitleLabel = document.getElementById('room-title-label');
  const inputRoomTitle = document.getElementById('input-room-title');
  const inputRoomDesc = document.getElementById('input-room-desc');
  const directoryUsersEl = document.getElementById('directory-users');
  const directoryRoomsEl = document.getElementById('directory-rooms');

  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  const btnCloseLightbox = document.getElementById('btn-close-lightbox');
  const toastContainer = document.getElementById('toast-container');

  let roomMode = 'personal'; // 'personal' | 'group' | 'channel'

  // Close buttons & backdrop clicks
  document.querySelectorAll('.modal-close').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.close;
      if (targetId) document.getElementById(targetId)?.classList.add('hidden');
    });
  });

  [modalProfile, modalNewChat].forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // Lightbox
  function openLightbox(src) {
    lightboxImg.src = src;
    lightbox.classList.remove('hidden');
  }

  btnCloseLightbox.addEventListener('click', () => lightbox.classList.add('hidden'));
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) lightbox.classList.add('hidden');
  });

  // Toast helper
  function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 3200);
  }

  // Open ID Login / Profile Modal
  function openProfileModal() {
    const u = state.currentUser;
    if (!u) {
      modalProfileTitle.textContent = 'ID orqali kirish';
      formIdLogin.classList.remove('hidden');
      formProfile.classList.add('hidden');
      inputLoginId.value = '';
      modalProfile.classList.remove('hidden');
      inputLoginId.focus();
    } else {
      modalProfileTitle.textContent = 'Sizning ID va profil';
      formIdLogin.classList.add('hidden');
      formProfile.classList.remove('hidden');
      profileOwnIdEl.textContent = u.id;
      inputName.value = u.name || '';
      inputUsername.value = u.username || '';
      inputBio.value = u.bio || '';
      modalProfile.classList.remove('hidden');
    }
  }

  // Login using entered ID (or auto-issued if left blank)
  formIdLogin.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = inputLoginId.value.trim().replace(/\s+/g, '');
    wsClient.send('auth:connect', id ? { id } : { generateNew: true });
    modalProfile.classList.add('hidden');
  });

  // Explicitly request an automatically generated ID from the server
  btnAutoId.addEventListener('click', () => {
    wsClient.send('auth:connect', { generateNew: true });
    modalProfile.classList.add('hidden');
  });

  btnCopyId.addEventListener('click', async () => {
    if (!state.currentUser?.id) return;
    try {
      await navigator.clipboard.writeText(state.currentUser.id);
      showToast(`ID nusxalandi: ${state.currentUser.id}`);
    } catch {
      showToast(`Sizning ID: ${state.currentUser.id}`);
    }
  });

  // Optional profile update (name, username, bio — no phone)
  formProfile.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.currentUser) return;
    wsClient.send('profile:update', {
      name: inputName.value.trim(),
      username: inputUsername.value.trim(),
      bio: inputBio.value.trim(),
    });
    modalProfile.classList.add('hidden');
  });

  // Start personal chat directly by target user ID
  formFindById.addEventListener('submit', (e) => {
    e.preventDefault();
    const targetUserId = inputTargetId.value.trim();
    if (!targetUserId) return;
    wsClient.send('chat:create', { chatType: 'personal', targetUserId });
    inputTargetId.value = '';
    modalNewChat.classList.add('hidden');
  });

  // New Chat / Group / Channel Modal
  function switchRoomMode(nextMode) {
    roomMode = nextMode;
    modeTabs.forEach((t) => t.classList.toggle('active', t.dataset.mode === nextMode));

    if (nextMode === 'personal') {
      personalPane.classList.remove('hidden');
      createRoomForm.classList.add('hidden');
    } else {
      personalPane.classList.add('hidden');
      createRoomForm.classList.remove('hidden');
      roomTitleLabel.textContent = nextMode === 'group' ? 'Guruh nomi *' : 'Kanal nomi *';
      inputRoomTitle.value = '';
      inputRoomDesc.value = '';
      inputRoomTitle.focus();
    }
  }

  modeTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchRoomMode(tab.dataset.mode));
  });

  createRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = inputRoomTitle.value.trim();
    if (!title) return;

    wsClient.send('chat:create', {
      chatType: roomMode,
      title,
      description: inputRoomDesc.value.trim(),
    });
    modalNewChat.classList.add('hidden');
  });

  function renderDirectory() {
    directoryUsersEl.innerHTML = '';
    directoryRoomsEl.innerHTML = '';

    const { users, rooms } = state.directory;

    if (!users || users.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'directory-empty';
      empty.textContent = 'Hozircha boshqa ulangan foydalanuvchilar yo‘q. Ikkinchi brauzer oynasini ochib ID orqali kiring.';
      directoryUsersEl.appendChild(empty);
    } else {
      for (const user of users) {
        const item = document.createElement('div');
        item.className = 'directory-item';

        const info = document.createElement('div');
        info.className = 'directory-item-info';

        const label = user.displayName || user.name || `ID: ${user.id}`;
        const avatar = document.createElement('div');
        avatar.className = 'avatar avatar-sm';
        avatar.style.backgroundColor = user.avatarColor || '#3B82F6';
        avatar.textContent = getInitials(label);

        const textWrap = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'directory-item-name';
        nameEl.textContent = label;

        const subEl = document.createElement('div');
        subEl.className = 'directory-item-sub';
        const parts = [`ID: ${user.id}`];
        if (user.username) parts.push(`@${user.username}`);
        parts.push(user.status);
        subEl.textContent = parts.join(' · ');

        textWrap.append(nameEl, subEl);
        info.append(avatar, textWrap);

        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        actionBtn.className = 'directory-action';
        actionBtn.textContent = 'Yozish';
        actionBtn.addEventListener('click', () => {
          wsClient.send('chat:create', { chatType: 'personal', targetUserId: user.id });
          modalNewChat.classList.add('hidden');
        });

        item.append(info, actionBtn);
        directoryUsersEl.appendChild(item);
      }
    }

    if (!rooms || rooms.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'directory-empty';
      empty.textContent = 'Qo‘shilish uchun ochiq guruh yoki kanallar yo‘q';
      directoryRoomsEl.appendChild(empty);
    } else {
      for (const room of rooms) {
        const item = document.createElement('div');
        item.className = 'directory-item';

        const info = document.createElement('div');
        info.className = 'directory-item-info';

        const avatar = document.createElement('div');
        avatar.className = 'avatar avatar-sm';
        avatar.style.backgroundColor = '#2B5278';
        avatar.textContent = getInitials(room.title);

        const textWrap = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'directory-item-name';
        nameEl.textContent = room.title;

        const subEl = document.createElement('div');
        subEl.className = 'directory-item-sub';
        subEl.textContent =
          room.type === 'group'
            ? `Guruh · ${room.memberCount} a'zo`
            : `Kanal · ${room.memberCount} obunachi`;

        textWrap.append(nameEl, subEl);
        info.append(avatar, textWrap);

        const joinBtn = document.createElement('button');
        joinBtn.type = 'button';
        joinBtn.className = 'directory-action';
        joinBtn.textContent = 'Qo‘shilish';
        joinBtn.addEventListener('click', () => {
          wsClient.send('chat:join', { chatId: room.id });
          modalNewChat.classList.add('hidden');
        });

        item.append(info, joinBtn);
        directoryRoomsEl.appendChild(item);
      }
    }
  }

  function openNewChatModal() {
    if (!state.currentUser) {
      showToast('Avval ID orqali kiring');
      openProfileModal();
      return;
    }
    switchRoomMode('personal');
    renderDirectory();
    modalNewChat.classList.remove('hidden');
    inputTargetId.focus();
  }

  return {
    openProfileModal,
    openNewChatModal,
    renderDirectory,
    openLightbox,
    showToast,
  };
}
