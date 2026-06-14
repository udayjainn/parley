import type { Ack, Citation } from '@parley/shared';
import { oid, uuid } from './ids';
import {
  cannedAnswer,
  extractCitations,
  extractDecisions,
  hybridRetrieve,
  packToBudget,
  type DecisionLine,
  type LocalSource,
} from './mock-ai';
import * as store from './store';

// A drop-in for the socket.io-client Socket, backed entirely by the in-browser
// store. It implements only the surface the chat-store uses: on/emit/connected/
// disconnect plus an `io.on` for reconnect events. Client→server events resolve
// through their ack; server→client events (message:new, presence, ai streams)
// are delivered by invoking the registered listeners.

type Listener = (...args: unknown[]) => void;

const STREAM_DELAY_MS = 28;
const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function lookupSender(senderId: string): { displayName: string } | null {
  const user = store.findUserById(senderId);
  return user ? { displayName: user.displayName } : null;
}

class FakeSocket {
  connected = false;
  private handlers = new Map<string, Listener>();
  private ioHandlers = new Map<string, Listener>();

  readonly io = {
    on: (event: string, handler: Listener): void => {
      this.ioHandlers.set(event, handler);
    },
  };

  constructor() {
    // Connect on the next tick, after the chat-store has registered its
    // handlers synchronously following construction.
    setTimeout(() => {
      this.connected = true;
      this.fire('connect');
      this.fire('presence:state', { online: store.onlineUserIds() });
    }, 0);
  }

  on(event: string, handler: Listener): this {
    this.handlers.set(event, handler);
    return this;
  }

  off(event: string): this {
    this.handlers.delete(event);
    return this;
  }

  disconnect(): this {
    this.connected = false;
    this.fire('disconnect');
    return this;
  }

  /** Deliver a server→client event to the registered listener. */
  private fire(event: string, payload?: unknown): void {
    this.handlers.get(event)?.(payload);
  }

  emit(event: string, payload: unknown, ack?: (response: Ack<unknown>) => void): this {
    void this.handle(event, payload).then((response) => ack?.(response));
    return this;
  }

  private async handle(event: string, payload: unknown): Promise<Ack<unknown>> {
    const me = store.currentUser();
    if (!me) return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } };
    const p = (payload ?? {}) as Record<string, unknown>;

    try {
      switch (event) {
        case 'room:join': {
          const roomId = p.roomId as string;
          const room = store.findRoom(roomId);
          if (!room) throw new WsErr('NOT_FOUND', 'Room not found');
          store.joinRoom(me.id, roomId);
          return ok({ room: store.toRoomWire(room, me.id) });
        }
        case 'room:leave': {
          store.leaveRoom(me.id, p.roomId as string);
          return ok({ left: true });
        }
        case 'message:send':
          return this.handleSend(me.id, p);
        case 'message:delivered':
          return ok({ recorded: true });
        case 'room:read': {
          store.markRead(me.id, p.roomId as string, p.lastReadMessageId as string);
          return ok({ recorded: true });
        }
        case 'typing:start':
        case 'typing:stop':
          return ok({ recorded: true });
        case 'sync:since':
          // Single browser: nothing happens while disconnected.
          return ok({ rooms: [] });
        case 'ai:ask': {
          const streamId = uuid();
          void this.runGlobalAsk(streamId, me.id, p.question as string);
          return ok({ streamId });
        }
        case 'ai:catchup': {
          const streamId = uuid();
          void this.runCatchup(streamId, me.id, p.roomId as string, p.sinceMessageId as string | undefined);
          return ok({ streamId });
        }
        case 'ai:decisions':
          return ok(this.runDecisions(me.id, p.roomId as string));
        case 'ai:feedback':
          return ok({ recorded: true });
        default:
          return { ok: false, error: { code: 'UNKNOWN_EVENT', message: `Unhandled ${event}` } };
      }
    } catch (err) {
      if (err instanceof WsErr) return { ok: false, error: { code: err.code, message: err.message } };
      return { ok: false, error: { code: 'AI_FAILED', message: 'Something went wrong' } };
    }
  }

  // --- message:send, with the @recall path ---------------------------------

  private handleSend(userId: string, p: Record<string, unknown>): Ack<unknown> {
    const roomId = p.roomId as string;
    const clientMsgId = p.clientMsgId as string;
    const body = (p.body as string).trim();

    if (!store.isMember(userId, roomId)) {
      throw new WsErr('FORBIDDEN', 'You are not a member of this room');
    }
    const existing = store.findMessageByClientId(userId, clientMsgId);
    if (existing) return ok({ message: store.toMessageWire(existing) });

    const message = {
      id: oid(),
      roomId,
      senderId: userId,
      body,
      clientMsgId,
      kind: 'user' as const,
      createdAt: new Date().toISOString(),
    };
    store.insertMessage(message);

    if (body.startsWith('@recall ')) {
      const question = body.slice('@recall '.length).trim();
      const room = store.findRoom(roomId);
      if (question.length >= 3 && question.length <= 600 && room?.aiEnabled) {
        void this.runRoomRecall(uuid(), userId, roomId, question);
      }
    }
    return ok({ message: store.toMessageWire(message) });
  }

  // --- AI runs (server→client streams) -------------------------------------

  private async stream(streamId: string, answer: string): Promise<void> {
    for (let i = 0; i < answer.length; i += 24) {
      this.fire('ai:stream:delta', { streamId, delta: answer.slice(i, i + 24) });
      await delay(STREAM_DELAY_MS);
    }
  }

  private async runGlobalAsk(streamId: string, userId: string, question: string): Promise<void> {
    await delay(0);
    const me = store.findUserById(userId);
    this.fire('ai:stream:start', {
      streamId,
      scope: 'global',
      question,
      askedBy: me?.displayName ?? 'someone',
    });
    const roomIds = store.memberRoomIdsWithAi(userId);
    const sources = packToBudget(hybridRetrieve(question, store.retrievalCandidates(roomIds), 12));
    const answer = cannedAnswer(sources.length);
    await this.stream(streamId, answer);
    const citations = extractCitations(answer, sources, lookupSender);
    this.fire('ai:stream:done', { streamId, answer, citations, cached: false });
  }

  private async runRoomRecall(
    streamId: string,
    userId: string,
    roomId: string,
    question: string,
  ): Promise<void> {
    await delay(0);
    const me = store.findUserById(userId);
    this.fire('ai:stream:start', {
      streamId,
      scope: 'room',
      roomId,
      question,
      askedBy: me?.displayName ?? 'someone',
    });
    const sources = packToBudget(hybridRetrieve(question, store.retrievalCandidates([roomId]), 12));
    const answer = cannedAnswer(sources.length);
    await this.stream(streamId, answer);
    const citations = extractCitations(answer, sources, lookupSender);

    const aiMessage = {
      id: oid(),
      roomId,
      senderId: userId,
      body: answer.slice(0, 8000),
      clientMsgId: `ai-${streamId}`,
      kind: 'ai' as const,
      createdAt: new Date().toISOString(),
      citations,
      aiQuestion: question,
    };
    store.insertMessage(aiMessage);
    this.fire('message:new', store.toMessageWire(aiMessage));
    this.fire('ai:stream:done', {
      streamId,
      answer,
      citations,
      cached: false,
      messageId: aiMessage.id,
    });
  }

  private async runCatchup(
    streamId: string,
    userId: string,
    roomId: string,
    sinceMessageId?: string,
  ): Promise<void> {
    await delay(0);
    const me = store.findUserById(userId);
    this.fire('ai:stream:start', {
      streamId,
      scope: 'catchup',
      roomId,
      question: 'Catch me up',
      askedBy: me?.displayName ?? 'someone',
    });

    const cursor = sinceMessageId ?? store.membership(userId, roomId)?.lastReadMessageId ?? null;
    const missed = store
      .roomMessages(roomId)
      .filter(
        (m) =>
          m.kind !== 'ai' &&
          !m.body.startsWith('@recall ') &&
          m.senderId !== userId &&
          (cursor === null || m.id > cursor),
      )
      .slice(0, 200);

    if (missed.length === 0) {
      this.fire('ai:stream:done', {
        streamId,
        answer: 'Nothing new since you last read this room.',
        citations: [],
        cached: false,
      });
      return;
    }

    const sources = packToBudget(
      missed.map<LocalSource>((m) => ({
        key: `message:${m.id}`,
        kind: 'message',
        roomId: m.roomId,
        text: m.body,
        createdAt: m.createdAt,
        score: 0,
        messageId: m.id,
        senderId: m.senderId,
      })),
    );
    const answer = cannedAnswer(sources.length);
    await this.stream(streamId, answer);
    const citations: Citation[] = extractCitations(answer, sources, lookupSender);
    this.fire('ai:stream:done', { streamId, answer, citations, cached: false });
  }

  private runDecisions(userId: string, roomId: string): { decisions: unknown[] } {
    if (!store.isMember(userId, roomId)) throw new WsErr('FORBIDDEN', 'Not a member');
    const recent = store
      .roomMessages(roomId)
      .filter((m) => m.kind !== 'ai' && !m.body.startsWith('@recall '))
      .slice(-200);
    const validIds = new Set(recent.map((m) => m.id));
    const lines: DecisionLine[] = recent.map((m) => ({
      id: m.id,
      date: m.createdAt.slice(0, 10),
      sender: lookupSender(m.senderId)?.displayName ?? 'unknown',
      text: m.body.replace(/\n/g, ' '),
    }));
    const decisions = extractDecisions(lines)
      .map((d) => ({ ...d, sourceMessageIds: d.sourceMessageIds.filter((id) => validIds.has(id)) }))
      .filter((d) => d.sourceMessageIds.length > 0);
    return { decisions };
  }
}

class WsErr extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function ok<T>(data: T): Ack<T> {
  return { ok: true, data };
}

export function createFakeSocket(): FakeSocket {
  return new FakeSocket();
}
