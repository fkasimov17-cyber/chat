/**
 * Suhbat — Real-time WebSocket & Static File Server
 *
 * Serves the frontend (index.html, css/, js/, assets/) over HTTP and handles
 * real-time messaging, typing indicators, read receipts, and ID-based authentication
 * over native WebSockets (`ws`).
 *
 * Initial State Guarantee:
 * - Zero hardcoded chats, zero mock messages, and zero pre-filled user profiles.
 * - Users authenticate solely by ID (auto-issued by the server or entered directly),
 *   without phone numbers.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

// In-memory runtime stores (strictly empty on startup)
const users = new Map();        // userId -> UserProfile
const chats = new Map();        // chatId -> ChatRoom
const socketToUser = new Map(); // WebSocket -> userId
const userSockets = new Map();  // userId -> Set<WebSocket>

/**
 * Send a JSON packet to a single WebSocket client if open.
 */
function send(ws, type, payload = {}) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

/**
 * Send a JSON packet to all open sockets belonging to a user.
 */
function sendToUser(userId, type, payload = {}) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  for (const ws of sockets) {
    send(ws, type, payload);
  }
}

/**
 * Broadcast a JSON packet to every authenticated socket (optionally excluding one userId).
 */
function broadcastAll(type, payload = {}, excludeUserId = null) {
  for (const [uid, sockets] of userSockets.entries()) {
    if (excludeUserId && uid === excludeUserId) continue;
    for (const ws of sockets) {
      send(ws, type, payload);
    }
  }
}

/**
 * Broadcast a JSON packet to all members of a chat room.
 */
function broadcastToChat(chat, type, payload = {}, excludeUserId = null) {
  for (const memberId of chat.memberIds) {
    if (excludeUserId && memberId === excludeUserId) continue;
    sendToUser(memberId, type, payload);
  }
}

/**
 * Generate a unique 6-digit numeric ID issued by the server.
 */
function generateUniqueUserId() {
  for (let i = 0; i < 50; i++) {
    const candidate = String(crypto.randomInt(100000, 999999));
    if (!users.has(candidate)) return candidate;
  }
  return String(Date.now()).slice(-8);
}

/**
 * Resolve a user's display label (custom name if set, otherwise ID).
 */
function getDisplayName(user) {
  return user.name ? user.name : `ID: ${user.id}`;
}

/**
 * Serialize a user object safely for clients (ID-based, no phone number).
 */
function serializeUser(user) {
  return {
    id: user.id,
    name: user.name || '',
    displayName: getDisplayName(user),
    username: user.username || '',
    bio: user.bio || '',
    status: user.online ? 'onlayn' : (user.lastSeen || 'yaqinda'),
    online: Boolean(user.online),
    avatarColor: user.avatarColor,
  };
}

/**
 * Build a viewer-specific view of a chat room.
 * For direct ("personal") chats, resolves title & peer profile to the other participant.
 */
function serializeChatForUser(chat, viewerId) {
  const memberProfiles = Array.from(chat.memberIds)
    .map((id) => users.get(id))
    .filter(Boolean)
    .map(serializeUser);

  let peer = null;
  let title = chat.title;

  if (chat.type === 'personal') {
    const otherId = Array.from(chat.memberIds).find((id) => id !== viewerId) || viewerId;
    const otherUser = users.get(otherId);
    peer = otherUser ? serializeUser(otherUser) : null;
    title = peer ? peer.displayName : (chat.title || 'Suhbat');
  }

  return {
    id: chat.id,
    type: chat.type,
    title,
    description: chat.description || '',
    peer,
    members: memberProfiles,
    memberCount: chat.memberIds.size,
    messages: chat.messages,
    createdAt: chat.createdAt,
  };
}

/**
 * Return all registered users and joinable groups/channels for discovery.
 */
function getDirectoryPayload(viewerId) {
  const userList = Array.from(users.values())
    .filter((u) => u.id !== viewerId)
    .map(serializeUser);

  const joinableRooms = Array.from(chats.values())
    .filter((c) => (c.type === 'group' || c.type === 'channel') && !c.memberIds.has(viewerId))
    .map((c) => ({
      id: c.id,
      type: c.type,
      title: c.title,
      description: c.description || '',
      memberCount: c.memberIds.size,
    }));

  return { users: userList, rooms: joinableRooms };
}

/**
 * Push refreshed directory (users + joinable rooms) to every connected user.
 */
function broadcastDirectory() {
  for (const uid of userSockets.keys()) {
    sendToUser(uid, 'directory:update', getDirectoryPayload(uid));
  }
}

/**
 * Pick a consistent accent color for user avatars based on ID.
 */
function pickAvatarColor(seed) {
  const palette = ['#3B82F6', '#0EA5E9', '#10B981', '#8B5CF6', '#EC4899', '#F59E0B', '#06B6D4'];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

// ---------------------------------------------------------------------------
// HTTP Static File Server (serves index.html, css/, js/, assets/)
// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let relPath = decodeURIComponent(reqUrl.pathname);

    if (relPath === '/') {
      relPath = '/index.html';
    }

    const cleanPath = path.normalize(relPath).replace(/^(\.\.[\/\\])+/, '');
    const fullPath = path.resolve(ROOT_DIR, '.' + cleanPath);

    if (
      !fullPath.startsWith(ROOT_DIR) ||
      fullPath.includes(`${path.sep}server${path.sep}`) ||
      fullPath.includes(`${path.sep}node_modules${path.sep}`) ||
      path.basename(fullPath) === 'package.json' ||
      path.basename(fullPath) === 'package-lock.json'
    ) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const stat = await fs.stat(fullPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.readFile(fullPath);

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch (err) {
    console.error('HTTP error:', err);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal server error');
  }
});

// ---------------------------------------------------------------------------
// WebSocket Server
// ---------------------------------------------------------------------------
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let packet;
    try {
      packet = JSON.parse(raw.toString());
    } catch {
      send(ws, 'error', { message: 'Noto‘g‘ri JSON formati' });
      return;
    }

    const { type, payload = {} } = packet;

    if (type === 'ping') {
      send(ws, 'pong', { ts: Date.now() });
      return;
    }

    // 1. Connect / Login solely via ID (auto-issued if requested or empty)
    if (type === 'auth:connect') {
      const requestedId = String(payload.id || payload.userId || '')
        .trim()
        .replace(/\s+/g, '')
        .slice(0, 32);

      const userId = payload.generateNew || !requestedId
        ? generateUniqueUserId()
        : requestedId;

      const existing = users.get(userId);
      const user = {
        id: userId,
        name: existing?.name || '',
        username: existing?.username || '',
        bio: existing?.bio || '',
        online: true,
        lastSeen: 'onlayn',
        avatarColor: existing?.avatarColor || pickAvatarColor(userId),
      };

      users.set(userId, user);

      // Detach any prior user binding on this same socket
      const previousUid = socketToUser.get(ws);
      if (previousUid && previousUid !== userId) {
        userSockets.get(previousUid)?.delete(ws);
      }

      socketToUser.set(ws, userId);
      if (!userSockets.has(userId)) {
        userSockets.set(userId, new Set());
      }
      userSockets.get(userId).add(ws);

      const userChats = Array.from(chats.values())
        .filter((c) => c.memberIds.has(userId))
        .map((c) => serializeChatForUser(c, userId));

      send(ws, 'auth:ready', {
        user: serializeUser(user),
        chats: userChats,
        directory: getDirectoryPayload(userId),
      });

      broadcastAll('user:updated', { user: serializeUser(user) }, userId);
      broadcastDirectory();
      return;
    }

    // All remaining events require an authenticated ID session
    const userId = socketToUser.get(ws);
    const currentUser = userId ? users.get(userId) : null;
    if (!currentUser) {
      send(ws, 'error', { message: 'Avval ID orqali kiring' });
      return;
    }

    // 2. Optional profile details update (name, username, bio — never phone)
    if (type === 'profile:update') {
      if (typeof payload.name === 'string') {
        currentUser.name = payload.name.trim().slice(0, 64);
      }
      if (typeof payload.username === 'string') {
        currentUser.username = payload.username.replace(/^@+/, '').trim().slice(0, 40);
      }
      if (typeof payload.bio === 'string') {
        currentUser.bio = payload.bio.trim().slice(0, 200);
      }

      const serialized = serializeUser(currentUser);
      sendToUser(userId, 'profile:updated', { user: serialized });
      broadcastAll('user:updated', { user: serialized }, userId);
      broadcastDirectory();
      return;
    }

    // 3. Create a new personal chat (by target user ID), group, or channel
    if (type === 'chat:create') {
      const chatType = ['personal', 'group', 'channel'].includes(payload.chatType)
        ? payload.chatType
        : 'personal';

      if (chatType === 'personal') {
        const targetId = String(payload.targetUserId || '').trim();
        const targetUser = users.get(targetId);
        if (!targetUser) {
          send(ws, 'error', { message: 'Bunday ID li foydalanuvchi topilmadi' });
          return;
        }

        const existing = Array.from(chats.values()).find(
          (c) =>
            c.type === 'personal' &&
            c.memberIds.has(userId) &&
            c.memberIds.has(targetId) &&
            (userId === targetId ? c.memberIds.size === 1 : c.memberIds.size === 2)
        );

        if (existing) {
          sendToUser(userId, 'chat:created', {
            chat: serializeChatForUser(existing, userId),
            activate: true,
          });
          return;
        }

        const newChat = {
          id: crypto.randomUUID(),
          type: 'personal',
          title: getDisplayName(targetUser),
          description: '',
          memberIds: new Set([userId, targetId]),
          messages: [],
          createdAt: Date.now(),
        };
        chats.set(newChat.id, newChat);

        for (const memberId of newChat.memberIds) {
          sendToUser(memberId, 'chat:created', {
            chat: serializeChatForUser(newChat, memberId),
            activate: memberId === userId,
          });
        }
        return;
      }

      // Group or Channel creation
      const title = String(payload.title || '').trim().slice(0, 80);
      if (!title) {
        send(ws, 'error', { message: 'Nom kiritilishi shart' });
        return;
      }

      const memberIds = new Set([userId]);
      if (Array.isArray(payload.memberIds)) {
        for (const id of payload.memberIds) {
          if (users.has(id)) memberIds.add(id);
        }
      }

      const newChat = {
        id: crypto.randomUUID(),
        type: chatType,
        title,
        description: String(payload.description || '').trim().slice(0, 200),
        memberIds,
        messages: [],
        createdAt: Date.now(),
      };
      chats.set(newChat.id, newChat);

      for (const memberId of newChat.memberIds) {
        sendToUser(memberId, 'chat:created', {
          chat: serializeChatForUser(newChat, memberId),
          activate: memberId === userId,
        });
      }
      broadcastDirectory();
      return;
    }

    // 4. Join an existing group or channel
    if (type === 'chat:join') {
      const chat = chats.get(String(payload.chatId || ''));
      if (!chat || chat.type === 'personal') {
        send(ws, 'error', { message: 'Suhbat topilmadi' });
        return;
      }

      chat.memberIds.add(userId);
      sendToUser(userId, 'chat:created', {
        chat: serializeChatForUser(chat, userId),
        activate: true,
      });

      for (const memberId of chat.memberIds) {
        if (memberId !== userId) {
          sendToUser(memberId, 'chat:updated', {
            chat: serializeChatForUser(chat, memberId),
          });
        }
      }
      broadcastDirectory();
      return;
    }

    // 5. Send a real-time message (text, image, voice, optional reply quote)
    if (type === 'message:send') {
      const chat = chats.get(String(payload.chatId || ''));
      if (!chat || !chat.memberIds.has(userId)) {
        send(ws, 'error', { message: 'Ushbu chatga xabar yuborish huquqi yo‘q' });
        return;
      }

      const kind = ['text', 'image', 'voice'].includes(payload.kind) ? payload.kind : 'text';
      const text = String(payload.text || '').trim().slice(0, 4000);
      const attachment = payload.attachment || null;

      if (kind === 'text' && !text) return;
      if ((kind === 'image' || kind === 'voice') && !attachment?.dataUrl) return;

      const message = {
        id: crypto.randomUUID(),
        chatId: chat.id,
        senderId: userId,
        senderName: getDisplayName(currentUser),
        kind,
        text,
        replyTo: payload.replyTo
          ? {
              id: String(payload.replyTo.id || ''),
              senderName: String(payload.replyTo.senderName || ''),
              text: String(payload.replyTo.text || '').slice(0, 140),
            }
          : null,
        attachment: attachment
          ? {
              name: String(attachment.name || ''),
              mimeType: String(attachment.mimeType || ''),
              dataUrl: String(attachment.dataUrl || ''),
              duration: Number(attachment.duration || 0),
              peaks: Array.isArray(attachment.peaks) ? attachment.peaks.slice(0, 40) : [],
            }
          : null,
        createdAt: Date.now(),
        readBy: [userId],
      };

      chat.messages.push(message);

      sendToUser(userId, 'message:ack', {
        tempId: payload.tempId || null,
        message,
      });
      broadcastToChat(chat, 'message:new', { message }, userId);
      return;
    }

    // 6. Typing indicator events
    if (type === 'typing:start' || type === 'typing:stop') {
      const chat = chats.get(String(payload.chatId || ''));
      if (!chat || !chat.memberIds.has(userId)) return;

      broadcastToChat(
        chat,
        'typing:update',
        {
          chatId: chat.id,
          userId,
          userName: getDisplayName(currentUser),
          isTyping: type === 'typing:start',
        },
        userId
      );
      return;
    }

    // 7. Read receipts
    if (type === 'message:read') {
      const chat = chats.get(String(payload.chatId || ''));
      if (!chat || !chat.memberIds.has(userId)) return;

      const ids = new Set(Array.isArray(payload.messageIds) ? payload.messageIds : []);
      const updatedIds = [];

      for (const msg of chat.messages) {
        if ((ids.size === 0 || ids.has(msg.id)) && msg.senderId !== userId) {
          if (!msg.readBy.includes(userId)) {
            msg.readBy.push(userId);
            updatedIds.push(msg.id);
          }
        }
      }

      if (updatedIds.length > 0) {
        broadcastToChat(chat, 'message:read_receipt', {
          chatId: chat.id,
          messageIds: updatedIds,
          readerId: userId,
        });
      }
    }
  });

  ws.on('close', () => {
    const userId = socketToUser.get(ws);
    socketToUser.delete(ws);
    if (!userId) return;

    const sockets = userSockets.get(userId);
    if (sockets) {
      sockets.delete(ws);
      if (sockets.size === 0) {
        userSockets.delete(userId);
        const user = users.get(userId);
        if (user) {
          user.online = false;
          const now = new Date();
          user.lastSeen = `oxirgi faollik ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          broadcastAll('user:updated', { user: serializeUser(user) });
          broadcastDirectory();
        }
      }
    }
  });
});

// Periodic WebSocket heartbeat to prune stale connections
const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

wss.on('close', () => clearInterval(heartbeatInterval));

server.listen(PORT, () => {
  console.log(`Suhbat server running at http://localhost:${PORT}`);
});
