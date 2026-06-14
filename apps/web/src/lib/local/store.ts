import type {
  DocumentWire,
  MemberWire,
  MessageWire,
  PublicUser,
  RoomWire,
  Citation,
} from '@parley/shared';
import { oid, uuid } from './ids';
import type { LocalSource } from './mock-ai';

// In-browser datastore for the no-backend build. Everything the server kept in
// MongoDB lives here in memory and is persisted to localStorage. Seeded once
// with the same demo workspace the server's `pnpm seed:demo` produces.

export const DEMO_PASSWORD = 'demo-password-1';
const STORAGE_KEY = 'parley-local-db-v2';

export interface LocalUser {
  id: string;
  username: string;
  displayName: string;
  avatarSeed: string;
  lastSeenAt: string | null;
  password: string;
}

export interface LocalRoom {
  id: string;
  name: string;
  slug: string;
  isDM: boolean;
  aiEnabled: boolean;
  creatorId: string;
}

export interface LocalMembership {
  userId: string;
  roomId: string;
  lastReadMessageId: string | null;
  lastReadAt: string | null;
}

export interface LocalMessage {
  id: string;
  roomId: string;
  senderId: string;
  body: string;
  clientMsgId: string;
  kind: 'user' | 'ai';
  createdAt: string;
  citations?: Citation[];
  aiQuestion?: string;
}

export interface LocalDocument {
  id: string;
  roomId: string;
  uploaderId: string;
  filename: string;
  mimetype: string;
  size: number;
  status: 'processing' | 'ready' | 'failed';
  chunkCount: number;
  text: string;
  error: string | null;
  createdAt: string;
}

export interface LocalToken {
  id: string;
  name: string;
  value: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
}

export interface LocalInvite {
  token: string;
  roomId: string;
  expiresAt: string;
  maxRedemptions: number;
}

interface DB {
  users: LocalUser[];
  rooms: LocalRoom[];
  memberships: LocalMembership[];
  messages: LocalMessage[];
  documents: LocalDocument[];
  tokens: LocalToken[];
  invites: LocalInvite[];
  sessionUserId: string | null;
}

// ---------------------------------------------------------------------------
// Seed data (ported verbatim from apps/server/src/seed-demo.ts)
// ---------------------------------------------------------------------------

const SEED_USERS = [
  { username: 'demo', displayName: 'Demo Reviewer' },
  { username: 'mira', displayName: 'Mira Chen' },
  { username: 'jonas', displayName: 'Jonas Webb' },
  { username: 'priya', displayName: 'Priya Nair' },
];

const SEED_ROOMS = [
  { slug: 'launch-week', name: 'launch-week' },
  { slug: 'design-crit', name: 'design-crit' },
  { slug: 'ops-incidents', name: 'ops-incidents' },
];

interface SeedMessage {
  room: string;
  by: string;
  d: number;
  h: number;
  m?: number;
  text: string;
}

const SEED_MESSAGES: SeedMessage[] = [
  { room: 'launch-week', by: 'mira', d: 5, h: 9, text: 'Kicking off launch week planning for Atlas 2.0. Open items: final date, pricing page copy, the demo video, and the changelog.' },
  { room: 'launch-week', by: 'jonas', d: 5, h: 9, m: 12, text: 'Demo video script is drafted. Recording booth is booked for Wednesday morning.' },
  { room: 'launch-week', by: 'priya', d: 5, h: 10, text: 'Heads up: the billing migration has to finish before we flip pricing live. It is at 80 percent, done by Monday night at the latest.' },
  { room: 'launch-week', by: 'mira', d: 4, h: 11, text: 'Decision: we are moving the launch from Tuesday to Thursday the 18th, so the changelog, demo video, and pricing page land together instead of dribbling out.' },
  { room: 'launch-week', by: 'jonas', d: 4, h: 11, m: 20, text: 'Makes sense. That gives QA a full extra day on the upgrade path.' },
  { room: 'launch-week', by: 'mira', d: 4, h: 14, text: 'Pricing call after talking to the first twelve design partners: we are going with 12 dollars per seat per month for the team plan, annual billing only at launch. Monthly billing follows in Q3.' },
  { room: 'launch-week', by: 'priya', d: 4, h: 14, m: 30, text: 'Agreed on 12 per seat. The unit economics work as long as embedding costs stay under 4 percent of revenue, which the cache should guarantee.' },
  { room: 'launch-week', by: 'jonas', d: 3, h: 10, text: 'Mira owns the pricing page copy, I own the changelog, Priya owns the upgrade runbook. Deadline for all three: Wednesday noon.' },
  { room: 'launch-week', by: 'mira', d: 2, h: 16, text: 'Pricing page copy is in the doc and reviewed. One open question for legal on the refund window wording, answer expected tomorrow.' },
  { room: 'launch-week', by: 'priya', d: 1, h: 9, text: 'Upgrade runbook done and rehearsed against staging twice. Rollback takes 4 minutes end to end.' },
  { room: 'launch-week', by: 'jonas', d: 1, h: 15, text: 'Changelog is live behind a draft flag. 41 entries, grouped by surface. The memory section reads genuinely well.' },
  { room: 'launch-week', by: 'mira', d: 0, h: 9, text: 'T minus one day. Demo video uploaded, captions checked, thumbnail approved. We are green across the board.' },

  { room: 'design-crit', by: 'jonas', d: 4, h: 13, text: 'Crit thread for the onboarding flow. Five screens in the Figma, focus on the empty workspace state and the first-run checklist.' },
  { room: 'design-crit', by: 'mira', d: 4, h: 13, m: 25, text: 'The empty state headline reads like an apology. It should state what to do next, not how empty the room is.' },
  { room: 'design-crit', by: 'priya', d: 4, h: 13, m: 40, text: 'Strong agree. Suggest: a one-line product truth, then three suggested questions that always work against the seeded history.' },
  { room: 'design-crit', by: 'jonas', d: 4, h: 15, text: 'Agreed: empty states get a short headline, one sentence of direction, and three working suggestion chips. No illustrations, no mascots.' },
  { room: 'design-crit', by: 'mira', d: 3, h: 11, text: 'Theme question: paper or ink as the default? Paper photographs better in the readme and reads calmer in daylight demos.' },
  { room: 'design-crit', by: 'jonas', d: 3, h: 11, m: 30, text: 'Decision: paper ships as the default theme, ink stays one toggle away in the user footer. Revisit only if onboarding completion drops.' },
  { room: 'design-crit', by: 'priya', d: 2, h: 10, text: 'Checklist motion review: the highlight sweep on citation jump is the only motion that survives reduced-motion as an opacity change. Everything else is instant. Approved from my side.' },
  { room: 'design-crit', by: 'mira', d: 2, h: 17, text: 'Final crit note: the unread chip contrast in ink theme was 4.1 to 1, below AA. Bumped the wash alpha and re-measured at 9.5 to 1 with the contrast script.' },

  { room: 'ops-incidents', by: 'priya', d: 5, h: 8, text: 'Incident INC-219: checkout was down 22 minutes on May 28 between 14:03 and 14:25 UTC. Postmortem thread here.' },
  { room: 'ops-incidents', by: 'priya', d: 5, h: 8, m: 15, text: 'Root cause: connection pool exhaustion in the payments service. A retry storm from the mobile client after a deploy consumed every pool slot, and checkout requests queued until timeout.' },
  { room: 'ops-incidents', by: 'jonas', d: 5, h: 8, m: 40, text: 'Contributing factor: the payments client had no backoff jitter, so 40 thousand clients retried on the same second boundaries.' },
  { room: 'ops-incidents', by: 'mira', d: 5, h: 9, text: 'Customer impact: 1,830 failed checkouts, 312 support tickets, no double charges confirmed after reconciliation.' },
  { room: 'ops-incidents', by: 'priya', d: 4, h: 10, text: 'Decision from the postmortem: every external service call gets a circuit breaker and jittered exponential backoff by end of month. I own the rollout, tracked in OPS-512.' },
  { room: 'ops-incidents', by: 'jonas', d: 3, h: 16, text: 'Breaker rollout is 6 of 11 services done. Payments, search, and email are migrated. Webhooks next.' },
  { room: 'ops-incidents', by: 'priya', d: 1, h: 12, text: 'Game day rerun of the INC-219 scenario against staging: the breaker tripped in 800 milliseconds and checkout degraded to the queue path instead of failing. Exactly the behavior we wanted.' },
];

const PDF_TEXT =
  'Atlas 2.0 launch plan. Owner: Mira Chen. Launch date: Thursday the 18th, moved from Tuesday so all assets land together. ' +
  'Pricing: team plan at 12 dollars per seat per month, annual billing only at launch, monthly billing planned for Q3. ' +
  'Workstreams: pricing page copy owned by Mira, changelog owned by Jonas, upgrade runbook owned by Priya, all due Wednesday noon. ' +
  'Risk register: billing migration must complete before pricing goes live, rollback rehearsed at 4 minutes. ' +
  'Success metric: 200 team plan signups in the first two weeks.';

function buildSeed(): DB {
  const users: LocalUser[] = SEED_USERS.map((u) => ({
    id: oid(new Date(Date.now() - 1000 * 60 * 60 * 24 * 30)),
    username: u.username,
    displayName: u.displayName,
    avatarSeed: `demo-${u.username}`,
    lastSeenAt: new Date().toISOString(),
    password: DEMO_PASSWORD,
  }));
  const userId = (username: string): string =>
    users.find((u) => u.username === username)?.id ?? '';

  const rooms: LocalRoom[] = SEED_ROOMS.map((r) => ({
    id: oid(new Date(Date.now() - 1000 * 60 * 60 * 24 * 20)),
    name: r.name,
    slug: r.slug,
    isDM: false,
    aiEnabled: true,
    creatorId: userId('mira'),
  }));
  const roomId = (slug: string): string => rooms.find((r) => r.slug === slug)?.id ?? '';

  const memberships: LocalMembership[] = [];
  for (const r of rooms) {
    for (const u of users) {
      memberships.push({ userId: u.id, roomId: r.id, lastReadMessageId: null, lastReadAt: null });
    }
  }

  // Build messages with realistic timestamps, sorted by time, then assign
  // chronologically-ordered ids (so read cursors compare correctly).
  const now = new Date();
  const withDates = SEED_MESSAGES.map((m, i) => {
    const createdAt = new Date(now);
    createdAt.setDate(createdAt.getDate() - m.d);
    createdAt.setHours(m.h, m.m ?? 0, (i * 7) % 50, 0);
    return { m, createdAt };
  }).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const messages: LocalMessage[] = withDates.map(({ m, createdAt }) => ({
    id: oid(createdAt),
    roomId: roomId(m.room),
    senderId: userId(m.by),
    body: m.text,
    clientMsgId: uuid(),
    kind: 'user' as const,
    createdAt: createdAt.toISOString(),
  }));

  // Read cursors: demo has read nothing in launch-week (Catch me up appears),
  // everyone else and every other room is read up to the latest message.
  for (const r of rooms) {
    const roomMsgs = messages.filter((msg) => msg.roomId === r.id);
    const latest = roomMsgs[roomMsgs.length - 1];
    const earliest = roomMsgs[0];
    for (const u of users) {
      const cursor = u.username === 'demo' && r.slug === 'launch-week' ? earliest : latest;
      const membership = memberships.find((mem) => mem.userId === u.id && mem.roomId === r.id);
      if (membership && cursor) {
        membership.lastReadMessageId = cursor.id;
        membership.lastReadAt = new Date().toISOString();
      }
    }
  }

  const launchRoomId = roomId('launch-week');
  const docDate = new Date(now);
  docDate.setDate(docDate.getDate() - 5);
  const documents: LocalDocument[] = [
    {
      id: oid(docDate),
      roomId: launchRoomId,
      uploaderId: userId('mira'),
      filename: 'atlas-2.0-launch-plan.pdf',
      mimetype: 'application/pdf',
      size: PDF_TEXT.length,
      status: 'ready',
      chunkCount: 1,
      text: PDF_TEXT,
      error: null,
      createdAt: docDate.toISOString(),
    },
  ];

  return {
    users,
    rooms,
    memberships,
    messages,
    documents,
    tokens: [],
    invites: [],
    sessionUserId: null,
  };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

function load(): DB {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as DB;
  } catch {
    // Corrupt or unavailable storage: fall through to a fresh seed.
  }
  const seeded = buildSeed();
  persist(seeded);
  return seeded;
}

let db: DB = load();

function persist(next: DB = db): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked (private mode): the app still works in-memory.
  }
}

export function save(): void {
  persist();
}

export function resetWorkspace(): void {
  db = buildSeed();
  persist();
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export function currentUser(): LocalUser | null {
  return db.users.find((u) => u.id === db.sessionUserId) ?? null;
}

export function setSession(userId: string | null): void {
  db.sessionUserId = userId;
  save();
}

// ---------------------------------------------------------------------------
// Lookups + serializers
// ---------------------------------------------------------------------------

export function findUserById(id: string): LocalUser | null {
  return db.users.find((u) => u.id === id) ?? null;
}

export function findUserByName(username: string): LocalUser | null {
  return db.users.find((u) => u.username.toLowerCase() === username.toLowerCase()) ?? null;
}

export function toPublicUser(u: LocalUser): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarSeed: u.avatarSeed,
    lastSeenAt: u.lastSeenAt,
  };
}

export function isMember(userId: string, roomId: string): boolean {
  return db.memberships.some((m) => m.userId === userId && m.roomId === roomId);
}

function unreadCount(room: LocalRoom, userId: string): number {
  const membership = db.memberships.find((m) => m.userId === userId && m.roomId === room.id);
  const cursor = membership?.lastReadMessageId ?? null;
  return db.messages.filter(
    (msg) =>
      msg.roomId === room.id && msg.senderId !== userId && (cursor === null || msg.id > cursor),
  ).length;
}

export function toRoomWire(room: LocalRoom, userId: string): RoomWire {
  return {
    id: room.id,
    name: room.name,
    slug: room.slug,
    isDM: room.isDM,
    isMember: isMember(userId, room.id),
    unreadCount: isMember(userId, room.id) ? unreadCount(room, userId) : 0,
    aiEnabled: room.aiEnabled,
  };
}

export function toMessageWire(msg: LocalMessage): MessageWire {
  const sender = findUserById(msg.senderId);
  return {
    id: msg.id,
    roomId: msg.roomId,
    sender: sender
      ? toPublicUser(sender)
      : {
          id: msg.senderId,
          username: 'unknown',
          displayName: 'unknown',
          avatarSeed: msg.senderId,
          lastSeenAt: null,
        },
    body: msg.body,
    clientMsgId: msg.clientMsgId,
    createdAt: msg.createdAt,
    kind: msg.kind,
    ...(msg.citations ? { citations: msg.citations } : {}),
    ...(msg.aiQuestion ? { aiQuestion: msg.aiQuestion } : {}),
  };
}

export function toDocumentWire(doc: LocalDocument): DocumentWire {
  return {
    id: doc.id,
    roomId: doc.roomId,
    filename: doc.filename,
    size: doc.size,
    status: doc.status,
    chunkCount: doc.chunkCount,
    error: doc.error,
    createdAt: doc.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Queries used by the API + socket layers
// ---------------------------------------------------------------------------

export function listRoomsFor(userId: string): RoomWire[] {
  // Member rooms first (sidebar order), then any other rooms for discovery.
  const member = db.rooms.filter((r) => isMember(userId, r.id));
  return member.map((r) => toRoomWire(r, userId));
}

export function findRoom(roomId: string): LocalRoom | null {
  return db.rooms.find((r) => r.id === roomId) ?? null;
}

export function roomMessages(roomId: string): LocalMessage[] {
  return db.messages.filter((m) => m.roomId === roomId).sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function members(roomId: string): MemberWire[] {
  return db.memberships
    .filter((m) => m.roomId === roomId)
    .flatMap((m) => {
      const user = findUserById(m.userId);
      if (!user) return [];
      return [
        {
          user: toPublicUser(user),
          lastReadMessageId: m.lastReadMessageId,
          lastReadAt: m.lastReadAt,
        },
      ];
    });
}

export function documentsFor(roomId: string): LocalDocument[] {
  return db.documents.filter((d) => d.roomId === roomId);
}

export function onlineUserIds(): string[] {
  // Everyone in the seeded workspace reads as online, so presence dots and the
  // roster look alive in the single-user demo.
  return db.users.map((u) => u.id);
}

export function addUser(username: string, password: string, displayName: string): LocalUser {
  const user: LocalUser = {
    id: oid(),
    username,
    displayName,
    avatarSeed: `user-${username}`,
    lastSeenAt: new Date().toISOString(),
    password,
  };
  db.users.push(user);
  save();
  return user;
}

export function createRoom(name: string, userId: string): LocalRoom {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const room: LocalRoom = {
    id: oid(),
    name,
    slug: slug || 'room',
    isDM: false,
    aiEnabled: true,
    creatorId: userId,
  };
  db.rooms.push(room);
  db.memberships.push({ userId, roomId: room.id, lastReadMessageId: null, lastReadAt: null });
  save();
  return room;
}

export function joinRoom(userId: string, roomId: string): void {
  if (!isMember(userId, roomId)) {
    db.memberships.push({ userId, roomId, lastReadMessageId: null, lastReadAt: null });
    save();
  }
}

export function leaveRoom(userId: string, roomId: string): void {
  db.memberships = db.memberships.filter((m) => !(m.userId === userId && m.roomId === roomId));
  save();
}

export function setRoomAi(roomId: string, aiEnabled: boolean): LocalRoom | null {
  const room = findRoom(roomId);
  if (room) {
    room.aiEnabled = aiEnabled;
    save();
  }
  return room;
}

export function findMessageByClientId(senderId: string, clientMsgId: string): LocalMessage | null {
  return db.messages.find((m) => m.senderId === senderId && m.clientMsgId === clientMsgId) ?? null;
}

export function insertMessage(msg: LocalMessage): void {
  db.messages.push(msg);
  save();
}

export function markRead(userId: string, roomId: string, lastReadMessageId: string): void {
  const membership = db.memberships.find((m) => m.userId === userId && m.roomId === roomId);
  if (membership && (membership.lastReadMessageId === null || membership.lastReadMessageId < lastReadMessageId)) {
    membership.lastReadMessageId = lastReadMessageId;
    membership.lastReadAt = new Date().toISOString();
    save();
  }
}

export function membership(userId: string, roomId: string): LocalMembership | null {
  return db.memberships.find((m) => m.userId === userId && m.roomId === roomId) ?? null;
}

export function addDocument(doc: LocalDocument): void {
  db.documents.push(doc);
  save();
}

// Tokens (personal access tokens — cosmetic in browser-only mode) ----------

export function createToken(name: string): LocalToken {
  const token: LocalToken = {
    id: oid(),
    name,
    value: `parley_local_${uuid().replace(/-/g, '')}`,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revoked: false,
  };
  db.tokens.push(token);
  save();
  return token;
}

export function listTokens(): LocalToken[] {
  return db.tokens;
}

export function revokeToken(id: string): void {
  const token = db.tokens.find((t) => t.id === id);
  if (token) {
    token.revoked = true;
    save();
  }
}

// Invites -------------------------------------------------------------------

export function createInvite(roomId: string): LocalInvite {
  const invite: LocalInvite = {
    token: uuid().replace(/-/g, ''),
    roomId,
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString(),
    maxRedemptions: 100,
  };
  db.invites.push(invite);
  save();
  return invite;
}

export function findInvite(token: string): LocalInvite | null {
  return db.invites.find((i) => i.token === token) ?? null;
}

// Retrieval candidates: every message + document chunk in the given rooms,
// shaped as sources for the mock retrieval pipeline.
export function retrievalCandidates(roomIds: string[]): LocalSource[] {
  const set = new Set(roomIds);
  const fromMessages: LocalSource[] = db.messages
    .filter((m) => set.has(m.roomId) && m.kind !== 'ai')
    .map((m) => ({
      key: `message:${m.id}`,
      kind: 'message' as const,
      roomId: m.roomId,
      text: m.body,
      createdAt: m.createdAt,
      score: 0,
      messageId: m.id,
      senderId: m.senderId,
    }));
  const fromDocs: LocalSource[] = db.documents
    .filter((d) => set.has(d.roomId) && d.status === 'ready')
    .map((d) => ({
      key: `doc:${d.id}:0`,
      kind: 'doc' as const,
      roomId: d.roomId,
      text: d.text,
      createdAt: d.createdAt,
      score: 0,
      docId: d.id,
      chunkIndex: 0,
      page: 1,
      filename: d.filename,
    }));
  return [...fromMessages, ...fromDocs];
}

export function memberRoomIdsWithAi(userId: string): string[] {
  return db.memberships
    .filter((m) => m.userId === userId)
    .map((m) => m.roomId)
    .filter((roomId) => findRoom(roomId)?.aiEnabled);
}
