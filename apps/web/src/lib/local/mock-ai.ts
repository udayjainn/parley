import type { Citation } from '@parley/shared';

// Client-side port of the server's deterministic "mock" AI provider and
// retrieval pipeline (apps/server/src/ai/*). No model, no network: identical
// input yields identical output. This is what makes the browser-only build
// answer with real citations against the seeded history.

export interface LocalSource {
  key: string;
  kind: 'message' | 'doc';
  roomId: string;
  text: string;
  createdAt: string;
  score: number;
  messageId?: string;
  senderId?: string;
  docId?: string;
  chunkIndex?: number;
  page?: number;
  filename?: string;
}

// --- tokenization + hashing (deterministic, dependency-free) ---------------

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
}

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  // mulberry32, matching the server's mock embedder.
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIMS = 64;
const embedCache = new Map<string, number[]>();

function embedOne(text: string): number[] {
  const cached = embedCache.get(text);
  if (cached) return cached;
  const vector = new Array<number>(DIMS).fill(0);
  const tokens = tokenize(text);
  const parts = tokens.length > 0 ? tokens : [text];
  for (const token of parts) {
    const rand = seededRandom(fnv1a(token));
    for (let i = 0; i < DIMS; i += 1) {
      vector[i] = (vector[i] ?? 0) + (rand() * 2 - 1);
    }
  }
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  const unit = vector.map((v) => v / norm);
  embedCache.set(text, unit);
  return unit;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}

function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// --- retrieval: vector leg + lexical leg, fused with RRF -------------------

const RRF_K = 60;
const LEG_LIMIT = 20;
const CONTEXT_TOKEN_BUDGET = 4000;

export function hybridRetrieve(
  question: string,
  candidates: LocalSource[],
  limit = 12,
): LocalSource[] {
  if (candidates.length === 0) return [];

  const queryVec = embedOne(question);
  const vectorHits = [...candidates]
    .map((s) => ({ s, score: cosine(queryVec, embedOne(s.text)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, LEG_LIMIT)
    .map((x) => x.s);

  const queryTokens = new Set(tokenize(question));
  const lexicalHits = [...candidates]
    .map((s) => {
      const overlap = tokenize(s.text).filter((t) => queryTokens.has(t)).length;
      return { s, overlap };
    })
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, LEG_LIMIT)
    .map((x) => x.s);

  const fused = new Map<string, LocalSource>();
  const addLeg = (sources: LocalSource[]): void => {
    sources.forEach((source, rank) => {
      const contribution = 1 / (RRF_K + rank + 1);
      const existing = fused.get(source.key);
      if (existing) existing.score += contribution;
      else fused.set(source.key, { ...source, score: contribution });
    });
  };
  addLeg(vectorHits);
  addLeg(lexicalHits);

  const ranked = [...fused.values()].sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const deduped: LocalSource[] = [];
  for (const source of ranked) {
    if (source.text.startsWith('@recall ')) continue;
    const normalized = source.text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 300);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    deduped.push(source);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

export function packToBudget(
  sources: LocalSource[],
  budgetTokens = CONTEXT_TOKEN_BUDGET,
): LocalSource[] {
  const packed: LocalSource[] = [];
  let used = 0;
  for (const source of sources) {
    const cost = approxTokens(source.text) + 30;
    if (used + cost > budgetTokens) continue;
    packed.push(source);
    used += cost;
  }
  return packed;
}

// --- answer generation (mirrors MockLLMClient.cannedAnswer) ----------------

export function cannedAnswer(sourceCount: number): string {
  if (sourceCount === 0) {
    return 'The history I can see does not contain an answer to this question.';
  }
  const lastRef = sourceCount > 1 ? ` and confirmed later [${sourceCount}]` : '';
  return `Based on the room history, the relevant point was raised [1]${lastRef}. This is a deterministic mock answer used in keyless, browser-only mode.`;
}

export interface SenderLookup {
  (senderId: string): { displayName: string } | null;
}

export function extractCitations(
  answer: string,
  sources: LocalSource[],
  lookupSender: SenderLookup,
): Citation[] {
  const cited = new Set<number>();
  for (const match of answer.matchAll(/\[(\d{1,2})\]/g)) {
    const n = Number(match[1]);
    if (n >= 1 && n <= sources.length) cited.add(n);
  }
  const citations: Citation[] = [];
  for (const n of [...cited].sort((a, b) => a - b)) {
    const source = sources[n - 1];
    if (!source) continue;
    const sender = source.senderId ? lookupSender(source.senderId) : null;
    citations.push({
      index: n,
      kind: source.kind,
      roomId: source.roomId,
      messageId: source.messageId,
      docId: source.docId,
      chunkIndex: source.chunkIndex,
      page: source.page,
      snippet: source.text.slice(0, 180),
      senderName: sender?.displayName ?? (source.kind === 'doc' ? source.filename : undefined),
      createdAt: source.createdAt,
    });
  }
  return citations;
}

// --- decision extraction (mirrors MockLLMClient.extractMockDecisions) ------

export interface DecisionLine {
  id: string;
  date: string;
  sender: string;
  text: string;
}

export function extractDecisions(lines: DecisionLine[]): {
  decision: string;
  decidedBy: string;
  date: string;
  sourceMessageIds: string[];
}[] {
  const decisions = [];
  const pattern = /\b(decided|decision|agreed|approved|we are going with|shipping on|locked)\b/i;
  for (const line of lines) {
    if (pattern.test(line.text)) {
      decisions.push({
        decision: line.text.slice(0, 160),
        decidedBy: line.sender.trim(),
        date: line.date,
        sourceMessageIds: [line.id],
      });
    }
  }
  return decisions.slice(0, 10);
}
