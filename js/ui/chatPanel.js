/**
 * Center Chat Panel UI Module
 * Handles active chat header, message feed (text, replies, images, voice waveform players,
 * date dividers, read receipts), typing notifications, emoji picker, and message composer.
 */

import { state, getActiveChat, notify } from '../state.js';
import {
  formatTime,
  formatDateLabel,
  formatDuration,
  getDayKey,
  getInitials,
} from '../utils/formatters.js';

const EMOJIS = [
  '😀', '😂', '😊', '😍', '🥳', '😎', '🤔',
  '👍', '👏', '🙌', '🔥', '✨', '❤️', '💙',
  '🎉', '✅', '🚀', '💡', '📌', '📷', '🎧',
];

const SINGLE_CHECK_SVG = `
  <svg viewBox="0 0 18 14" width="15" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="2 7 6.5 11.5 16 2"></polyline>
  </svg>
`;

const DOUBLE_CHECK_SVG = `
  <svg viewBox="0 0 22 14" width="18" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="1.5 7 6 11.5 14.5 2"></polyline>
    <polyline points="7.5 7 12 11.5 20.5 2"></polyline>
  </svg>
`;

const PLAY_SVG = `
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
    <polygon points="7 5 19 12 7 19 7 5"></polygon>
  </svg>
`;

const PAUSE_SVG = `
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
    <rect x="6" y="5" width="4" height="14" rx="1"></rect>
    <rect x="14" y="5" width="4" height="14" rx="1"></rect>
  </svg>
`;

export function initChatPanel({
  wsClient,
  onToggleInfoPanel,
  onOpenLightbox,
  onToast,
  onRequireChatAction,
}) {
  const headerEl = document.getElementById('chat-header');
  const headerContentEl = document.getElementById('chat-header-content');
  const headerAvatarEl = document.getElementById('chat-header-avatar');
  const headerNameEl = document.getElementById('chat-header-name');
  const headerStatusEl = document.getElementById('chat-header-status');
  const btnToggleInfo = document.getElementById('btn-toggle-info');

  const feedEl = document.getElementById('message-feed');
  const welcomeEl = document.getElementById('chat-welcome');
  const messagesEl = document.getElementById('messages-container');

  const replyBannerEl = document.getElementById('reply-banner');
  const replyAuthorEl = document.getElementById('reply-banner-author');
  const replyTextEl = document.getElementById('reply-banner-text');
  const btnCancelReply = document.getElementById('btn-cancel-reply');

  const attachmentBannerEl = document.getElementById('attachment-banner');
  const attachmentPreviewImg = document.getElementById('attachment-preview-img');
  const attachmentNameEl = document.getElementById('attachment-name');
  const btnCancelAttachment = document.getElementById('btn-cancel-attachment');

  const composerForm = document.getElementById('composer-form');
  const messageInput = document.getElementById('message-input');
  const btnAttach = document.getElementById('btn-attach');
  const fileInput = document.getElementById('file-input');
  const btnVoice = document.getElementById('btn-voice');
  const btnEmoji = document.getElementById('btn-emoji');
  const emojiPicker = document.getElementById('emoji-picker');

  let typingTimeout = null;
  let isTypingSent = false;
  let activeAudio = null;
  let activeVoiceButton = null;

  // Voice recording state
  let mediaRecorder = null;
  let recordingChunks = [];
  let recordingStartTime = 0;

  btnToggleInfo.addEventListener('click', onToggleInfoPanel);

  // Build emoji picker grid
  for (const emoji of EMOJIS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'emoji-btn';
    btn.textContent = emoji;
    btn.addEventListener('click', () => {
      messageInput.value += emoji;
      messageInput.focus();
      emojiPicker.classList.add('hidden');
    });
    emojiPicker.appendChild(btn);
  }

  btnEmoji.addEventListener('click', (e) => {
    e.stopPropagation();
    emojiPicker.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!emojiPicker.contains(e.target) && e.target !== btnEmoji) {
      emojiPicker.classList.add('hidden');
    }
  });

  // Cancel reply / attachment
  btnCancelReply.addEventListener('click', () => {
    state.replyTo = null;
    renderComposerBanners();
  });

  btnCancelAttachment.addEventListener('click', () => {
    state.pendingAttachment = null;
    fileInput.value = '';
    renderComposerBanners();
  });

  // Image attachment picker
  btnAttach.addEventListener('click', () => {
    if (!getActiveChat()) {
      onRequireChatAction();
      return;
    }
    fileInput.click();
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      onToast('Hozircha faqat rasm fayllarini biriktirish mumkin');
      fileInput.value = '';
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onToast('Rasm hajmi 4 MB dan oshmasligi kerak');
      fileInput.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      state.pendingAttachment = {
        name: file.name,
        mimeType: file.type,
        dataUrl: String(reader.result || ''),
      };
      renderComposerBanners();
      messageInput.focus();
    };
    reader.readAsDataURL(file);
  });

  // Voice recording toggle
  btnVoice.addEventListener('click', async () => {
    const chat = getActiveChat();
    if (!chat) {
      onRequireChatAction();
      return;
    }

    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onToast('Brauzer ovoz yozishni qo‘llab-quvvatlamaydi');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingChunks = [];
      recordingStartTime = Date.now();
      mediaRecorder = new MediaRecorder(stream);

      mediaRecorder.addEventListener('dataavailable', (e) => {
        if (e.data.size > 0) recordingChunks.push(e.data);
      });

      mediaRecorder.addEventListener('stop', () => {
        stream.getTracks().forEach((t) => t.stop());
        btnVoice.classList.remove('recording');
        btnVoice.title = 'Ovozli xabar yozish';

        const duration = Math.max(1, (Date.now() - recordingStartTime) / 1000);
        const blob = new Blob(recordingChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const peaks = generateWaveformPeaks(26);
          sendChatMessage({
            kind: 'voice',
            text: '',
            attachment: {
              name: `voice-${Date.now()}.webm`,
              mimeType: blob.type,
              dataUrl: String(reader.result || ''),
              duration,
              peaks,
            },
          });
        };
        reader.readAsDataURL(blob);
      });

      mediaRecorder.start();
      btnVoice.classList.add('recording');
      btnVoice.title = 'Yozuvni to‘xtatish va yuborish';
      onToast('Ovoz yozilmoqda... To‘xtatish uchun mikrofonni qayta bosing');
    } catch {
      onToast('Mikrofonga ruxsat berilmadi');
    }
  });

  function generateWaveformPeaks(count) {
    const peaks = [];
    for (let i = 0; i < count; i++) {
      peaks.push(Math.round((0.25 + Math.random() * 0.75) * 100) / 100);
    }
    return peaks;
  }

  // Typing indicator emission
  messageInput.addEventListener('input', () => {
    const chat = getActiveChat();
    if (!chat) return;

    const hasText = messageInput.value.trim().length > 0;
    if (hasText && !isTypingSent) {
      isTypingSent = true;
      wsClient.send('typing:start', { chatId: chat.id });
    }

    clearTimeout(typingTimeout);
    if (hasText) {
      typingTimeout = setTimeout(() => stopTyping(chat.id), 1800);
    } else {
      stopTyping(chat.id);
    }
  });

  function stopTyping(chatId) {
    clearTimeout(typingTimeout);
    if (isTypingSent && chatId) {
      isTypingSent = false;
      wsClient.send('typing:stop', { chatId });
    }
  }

  // Send message handler
  composerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const chat = getActiveChat();
    if (!chat) {
      onRequireChatAction();
      return;
    }

    const text = messageInput.value.trim();
    const attachment = state.pendingAttachment;

    if (!text && !attachment) return;

    sendChatMessage({
      kind: attachment ? 'image' : 'text',
      text,
      attachment,
    });

    messageInput.value = '';
    state.pendingAttachment = null;
    fileInput.value = '';
    state.replyTo = null;
    stopTyping(chat.id);
    renderComposerBanners();
  });

  function sendChatMessage({ kind, text, attachment = null }) {
    const chat = getActiveChat();
    if (!chat || !state.currentUser) return;

    const tempId = `tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const optimisticMsg = {
      id: tempId,
      tempId,
      chatId: chat.id,
      senderId: state.currentUser.id,
      senderName: state.currentUser.displayName || state.currentUser.name || `ID: ${state.currentUser.id}`,
      kind,
      text,
      replyTo: state.replyTo ? { ...state.replyTo } : null,
      attachment,
      createdAt: Date.now(),
      readBy: [state.currentUser.id],
    };

    chat.messages.push(optimisticMsg);
    render();
    notify('message-sent');

    wsClient.send('message:send', {
      chatId: chat.id,
      tempId,
      kind,
      text,
      replyTo: optimisticMsg.replyTo,
      attachment,
    });
  }

  function renderComposerBanners() {
    if (state.replyTo) {
      replyAuthorEl.textContent = state.replyTo.senderName;
      replyTextEl.textContent = state.replyTo.text;
      replyBannerEl.classList.remove('hidden');
    } else {
      replyBannerEl.classList.add('hidden');
    }

    if (state.pendingAttachment) {
      attachmentPreviewImg.src = state.pendingAttachment.dataUrl;
      attachmentNameEl.textContent = state.pendingAttachment.name;
      attachmentBannerEl.classList.remove('hidden');
    } else {
      attachmentBannerEl.classList.add('hidden');
    }
  }

  function renderHeader(chat) {
    if (!chat) {
      headerEl.classList.add('empty');
      headerContentEl.classList.add('hidden');
      return;
    }

    headerEl.classList.remove('empty');
    headerContentEl.classList.remove('hidden');

    headerAvatarEl.style.backgroundColor = chat.peer?.avatarColor || '#3B82F6';
    headerAvatarEl.textContent = getInitials(chat.title);
    headerNameEl.textContent = chat.title;

    const typingUsers = state.typingByChat.get(chat.id);
    headerStatusEl.classList.remove('online', 'typing');

    if (typingUsers && typingUsers.size > 0) {
      const names = Array.from(typingUsers.values());
      headerStatusEl.textContent =
        chat.type === 'personal' ? 'yozmoqda...' : `${names.join(', ')} yozmoqda...`;
      headerStatusEl.classList.add('typing');
    } else if (chat.type === 'personal') {
      const status = chat.peer?.online ? 'onlayn' : (chat.peer?.status || 'oflayn');
      headerStatusEl.textContent = status;
      if (chat.peer?.online) headerStatusEl.classList.add('online');
    } else if (chat.type === 'group') {
      headerStatusEl.textContent = `${chat.memberCount || chat.members?.length || 1} a'zo`;
    } else {
      headerStatusEl.textContent = `${chat.memberCount || chat.members?.length || 1} obunachi`;
    }
  }

  function buildVoicePlayer(msg) {
    const player = document.createElement('div');
    player.className = 'voice-player';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'voice-play-btn';
    playBtn.innerHTML = PLAY_SVG;
    playBtn.setAttribute('aria-label', 'Ovozli xabarni tinglash');

    const waveWrap = document.createElement('div');
    waveWrap.className = 'voice-wave-wrap';

    const barsEl = document.createElement('div');
    barsEl.className = 'voice-bars';
    const peaks = msg.attachment?.peaks?.length ? msg.attachment.peaks : [0.4, 0.7, 0.5, 0.9, 0.6, 0.8, 0.4, 0.7, 0.5, 0.6];
    const barNodes = peaks.map((p) => {
      const bar = document.createElement('span');
      bar.className = 'voice-bar';
      bar.style.height = `${Math.max(4, Math.round(p * 22))}px`;
      barsEl.appendChild(bar);
      return bar;
    });

    const durationEl = document.createElement('span');
    durationEl.className = 'voice-duration';
    durationEl.textContent = formatDuration(msg.attachment?.duration || 0);

    playBtn.addEventListener('click', () => {
      if (activeAudio && activeVoiceButton === playBtn) {
        if (activeAudio.paused) {
          activeAudio.play();
          playBtn.innerHTML = PAUSE_SVG;
        } else {
          activeAudio.pause();
          playBtn.innerHTML = PLAY_SVG;
        }
        return;
      }

      if (activeAudio) {
        activeAudio.pause();
        if (activeVoiceButton) activeVoiceButton.innerHTML = PLAY_SVG;
      }

      const audio = new Audio(msg.attachment.dataUrl);
      activeAudio = audio;
      activeVoiceButton = playBtn;
      playBtn.innerHTML = PAUSE_SVG;

      audio.addEventListener('timeupdate', () => {
        const total = audio.duration || msg.attachment.duration || 1;
        const ratio = Math.min(1, audio.currentTime / total);
        const litCount = Math.floor(ratio * barNodes.length);
        barNodes.forEach((b, idx) => b.classList.toggle('played', idx < litCount));
        durationEl.textContent = formatDuration(audio.currentTime);
      });

      audio.addEventListener('ended', () => {
        playBtn.innerHTML = PLAY_SVG;
        barNodes.forEach((b) => b.classList.remove('played'));
        durationEl.textContent = formatDuration(msg.attachment?.duration || 0);
        activeAudio = null;
        activeVoiceButton = null;
      });

      audio.play().catch(() => {
        playBtn.innerHTML = PLAY_SVG;
      });
    });

    waveWrap.append(barsEl, durationEl);
    player.append(playBtn, waveWrap);
    return player;
  }

  function renderMessages(chat) {
    messagesEl.innerHTML = '';

    if (!chat) {
      welcomeEl.classList.remove('hidden');
      messagesEl.classList.add('hidden');
      return;
    }

    welcomeEl.classList.add('hidden');
    messagesEl.classList.remove('hidden');

    if (chat.messages.length === 0) {
      const emptyDivider = document.createElement('div');
      emptyDivider.className = 'date-divider';
      emptyDivider.textContent = 'Bugun';
      messagesEl.appendChild(emptyDivider);
      return;
    }

    let lastDayKey = '';
    const unreadIncomingIds = [];

    for (const msg of chat.messages) {
      const dayKey = getDayKey(msg.createdAt);
      if (dayKey !== lastDayKey) {
        lastDayKey = dayKey;
        const divider = document.createElement('div');
        divider.className = 'date-divider';
        divider.textContent = formatDateLabel(msg.createdAt);
        messagesEl.appendChild(divider);
      }

      const isOutgoing = msg.senderId === state.currentUser?.id;
      if (!isOutgoing && state.currentUser && !msg.readBy?.includes(state.currentUser.id)) {
        unreadIncomingIds.push(msg.id);
      }

      const row = document.createElement('div');
      row.className = `message-row ${isOutgoing ? 'outgoing' : 'incoming'}`;
      row.dataset.messageId = msg.id;

      const bubble = document.createElement('div');
      bubble.className = 'bubble';

      if (!isOutgoing && chat.type !== 'personal') {
        const senderEl = document.createElement('div');
        senderEl.className = 'bubble-sender';
        senderEl.textContent = msg.senderName;
        bubble.appendChild(senderEl);
      }

      if (msg.replyTo) {
        const replyBlock = document.createElement('div');
        replyBlock.className = 'bubble-reply';
        const rAuthor = document.createElement('span');
        rAuthor.className = 'bubble-reply-author';
        rAuthor.textContent = msg.replyTo.senderName;
        const rText = document.createElement('span');
        rText.className = 'bubble-reply-text';
        rText.textContent = msg.replyTo.text;
        replyBlock.append(rAuthor, rText);

        replyBlock.addEventListener('click', () => {
          const target = messagesEl.querySelector(`[data-message-id="${CSS.escape(msg.replyTo.id)}"]`);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.classList.add('highlighted');
            setTimeout(() => target.classList.remove('highlighted'), 1200);
          }
        });
        bubble.appendChild(replyBlock);
      }

      if (msg.kind === 'image' && msg.attachment?.dataUrl) {
        const img = document.createElement('img');
        img.className = 'bubble-image';
        img.src = msg.attachment.dataUrl;
        img.alt = msg.attachment.name || 'Yuborilgan rasm';
        img.addEventListener('click', () => onOpenLightbox(img.src));
        bubble.appendChild(img);
      }

      if (msg.kind === 'voice' && msg.attachment?.dataUrl) {
        bubble.appendChild(buildVoicePlayer(msg));
      }

      if (msg.text) {
        const textEl = document.createElement('div');
        textEl.className = 'bubble-text';
        textEl.textContent = msg.text;
        bubble.appendChild(textEl);
      }

      const footer = document.createElement('div');
      footer.className = 'bubble-footer';

      const replyAction = document.createElement('button');
      replyAction.type = 'button';
      replyAction.className = 'bubble-reply-action';
      replyAction.textContent = 'Javob';
      replyAction.addEventListener('click', () => {
        state.replyTo = {
          id: msg.id,
          senderName: msg.senderName,
          text: msg.text || (msg.kind === 'image' ? 'Rasm' : 'Ovozli xabar'),
        };
        renderComposerBanners();
        messageInput.focus();
      });
      footer.appendChild(replyAction);

      const timeEl = document.createElement('span');
      timeEl.className = 'bubble-time';
      timeEl.textContent = formatTime(msg.createdAt);
      footer.appendChild(timeEl);

      if (isOutgoing) {
        const isRead = Array.isArray(msg.readBy) && msg.readBy.some((id) => id !== state.currentUser?.id);
        const receipt = document.createElement('span');
        receipt.className = `read-receipt${isRead ? ' read' : ''}`;
        receipt.title = isRead ? 'O‘qildi' : 'Yuborildi';
        receipt.innerHTML = isRead ? DOUBLE_CHECK_SVG : SINGLE_CHECK_SVG;
        footer.appendChild(receipt);
      }

      bubble.appendChild(footer);
      row.appendChild(bubble);
      messagesEl.appendChild(row);
    }

    // Mark incoming messages as read now that the user is viewing this chat
    if (unreadIncomingIds.length > 0 && state.currentUser) {
      for (const msg of chat.messages) {
        if (unreadIncomingIds.includes(msg.id) && !msg.readBy.includes(state.currentUser.id)) {
          msg.readBy.push(state.currentUser.id);
        }
      }
      wsClient.send('message:read', {
        chatId: chat.id,
        messageIds: unreadIncomingIds,
      });
    }

    feedEl.scrollTop = feedEl.scrollHeight;
  }

  function render() {
    const chat = getActiveChat();
    renderHeader(chat);
    renderMessages(chat);
    renderComposerBanners();
  }

  return { render };
}
