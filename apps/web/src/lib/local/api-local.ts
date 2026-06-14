import type {
  AuthResponse,
  DocumentWire,
  LoginRequest,
  MemberWire,
  MessageWire,
  PublicUser,
  RegisterRequest,
  RoomWire,
} from '@parley/shared';
import { ApiError, setAccessToken } from '../api';
import { oid } from './ids';
import * as store from './store';

// Local, in-browser implementation of the REST surface in lib/api.ts. Every
// method resolves against the localStorage-backed store; no network at all.

const FAKE_TOKEN = 'local-access-token';

function requireUser(): PublicUser {
  const user = store.currentUser();
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Not signed in');
  return store.toPublicUser(user);
}

function page50(messages: MessageWire[], cursor?: string): {
  messages: MessageWire[];
  nextCursor: string | null;
} {
  const older = cursor ? messages.filter((m) => m.id < cursor) : messages;
  const slice = older.slice(-50);
  const nextCursor = older.length > 50 && slice[0] ? slice[0].id : null;
  return { messages: slice, nextCursor };
}

export const localApi = {
  register: (body: RegisterRequest): Promise<AuthResponse> => {
    if (store.findUserByName(body.username)) {
      throw new ApiError(409, 'USERNAME_TAKEN', 'That username is taken');
    }
    const user = store.addUser(body.username, body.password, body.displayName);
    store.setSession(user.id);
    setAccessToken(FAKE_TOKEN);
    return Promise.resolve({ accessToken: FAKE_TOKEN, user: store.toPublicUser(user) });
  },

  login: (body: LoginRequest): Promise<AuthResponse> => {
    const user = store.findUserByName(body.username);
    if (!user || user.password !== body.password) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
    }
    store.setSession(user.id);
    setAccessToken(FAKE_TOKEN);
    return Promise.resolve({ accessToken: FAKE_TOKEN, user: store.toPublicUser(user) });
  },

  logout: (): Promise<void> => {
    store.setSession(null);
    setAccessToken(null);
    return Promise.resolve();
  },

  me: (): Promise<{ user: PublicUser }> => Promise.resolve({ user: requireUser() }),

  listRooms: (): Promise<{ rooms: RoomWire[]; nextCursor: string | null }> => {
    const me = requireUser();
    return Promise.resolve({ rooms: store.listRoomsFor(me.id), nextCursor: null });
  },

  createRoom: (name: string): Promise<{ room: RoomWire }> => {
    const me = requireUser();
    const room = store.createRoom(name, me.id);
    return Promise.resolve({ room: store.toRoomWire(room, me.id) });
  },

  getMessages: (
    roomId: string,
    cursor?: string,
  ): Promise<{ messages: MessageWire[]; nextCursor: string | null }> => {
    requireUser();
    const all = store.roomMessages(roomId).map((m) => store.toMessageWire(m));
    return Promise.resolve(page50(all, cursor));
  },

  getMembers: (roomId: string): Promise<{ members: MemberWire[]; nextCursor: string | null }> => {
    requireUser();
    return Promise.resolve({ members: store.members(roomId), nextCursor: null });
  },

  patchRoomSettings: (roomId: string, aiEnabled: boolean): Promise<{ room: RoomWire }> => {
    const me = requireUser();
    const room = store.setRoomAi(roomId, aiEnabled);
    if (!room) throw new ApiError(404, 'NOT_FOUND', 'Room not found');
    return Promise.resolve({ room: store.toRoomWire(room, me.id) });
  },

  listDocuments: (
    roomId: string,
  ): Promise<{ documents: DocumentWire[]; nextCursor: string | null }> => {
    requireUser();
    return Promise.resolve({
      documents: store.documentsFor(roomId).map((d) => store.toDocumentWire(d)),
      nextCursor: null,
    });
  },

  createToken: (
    name: string,
  ): Promise<{ token: string; id: string; name: string; createdAt: string }> => {
    requireUser();
    const token = store.createToken(name);
    return Promise.resolve({
      token: token.value,
      id: token.id,
      name: token.name,
      createdAt: token.createdAt,
    });
  },

  listTokens: (): Promise<{
    tokens: {
      id: string;
      name: string;
      createdAt: string;
      lastUsedAt: string | null;
      revoked: boolean;
    }[];
  }> => {
    requireUser();
    return Promise.resolve({
      tokens: store.listTokens().map((t) => ({
        id: t.id,
        name: t.name,
        createdAt: t.createdAt,
        lastUsedAt: t.lastUsedAt,
        revoked: t.revoked,
      })),
    });
  },

  revokeToken: (id: string): Promise<{ revoked: true }> => {
    requireUser();
    store.revokeToken(id);
    return Promise.resolve({ revoked: true });
  },

  getInvitePreview: (token: string): Promise<{ valid: boolean; roomName?: string }> => {
    const invite = store.findInvite(token);
    if (!invite) return Promise.resolve({ valid: false });
    const room = store.findRoom(invite.roomId);
    return Promise.resolve({ valid: !!room, roomName: room?.name });
  },

  redeemInvite: (token: string): Promise<{ room: RoomWire }> => {
    const me = requireUser();
    const invite = store.findInvite(token);
    if (!invite) throw new ApiError(404, 'INVALID_INVITE', 'This invite is no longer valid');
    const room = store.findRoom(invite.roomId);
    if (!room) throw new ApiError(404, 'NOT_FOUND', 'Room not found');
    store.joinRoom(me.id, room.id);
    return Promise.resolve({ room: store.toRoomWire(room, me.id) });
  },

  createInvite: (
    roomId: string,
  ): Promise<{ id: string; url: string; expiresAt: string; maxRedemptions: number }> => {
    requireUser();
    const invite = store.createInvite(roomId);
    const origin = typeof location !== 'undefined' ? location.origin : '';
    return Promise.resolve({
      id: invite.token,
      url: `${origin}/?invite=${invite.token}`,
      expiresAt: invite.expiresAt,
      maxRedemptions: invite.maxRedemptions,
    });
  },
};

export function localTryRefresh(): Promise<boolean> {
  const user = store.currentUser();
  if (user) {
    setAccessToken(FAKE_TOKEN);
    return Promise.resolve(true);
  }
  return Promise.resolve(false);
}

export async function localUploadDocument(roomId: string, file: File): Promise<DocumentWire> {
  requireUser();
  // Read text-like files so they become retrievable; everything else is stored
  // by name only (no PDF parser in the browser-only build).
  let text = file.name;
  if (file.type.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(file.name)) {
    text = await file.text().catch(() => file.name);
  }
  const me = store.currentUser();
  const doc = {
    id: oid(),
    roomId,
    uploaderId: me?.id ?? '',
    filename: file.name,
    mimetype: file.type || 'application/octet-stream',
    size: file.size,
    status: 'ready' as const,
    chunkCount: 1,
    text,
    error: null,
    createdAt: new Date().toISOString(),
  };
  store.addDocument(doc);
  return store.toDocumentWire(doc);
}
