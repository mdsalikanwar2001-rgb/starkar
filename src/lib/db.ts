import { ensureSupabase, getSupabaseSync } from './supabase';

export {
  BOOTSTRAPPED_ADMIN_EMAIL,
  BOOTSTRAPPED_ADMIN_EMAILS,
  authFetch,
  ensureSupabase,
} from './supabase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Supabase Data Error [${operationType}] (${path || 'unknown'}):`, message);
  throw new Error(message);
}

// Sentinel marker used purely to identify the Supabase Postgres handle in call sites
export const db = { __provider: 'supabase' as const };

export function testConnection(): Promise<void> {
  return ensureSupabase()
    .then(() => undefined)
    .catch((err) => {
      console.error('Supabase connection error:', err);
    });
}

// ─── Timestamp compatibility helper backed by ISO UTC strings in Postgres ──
export class Timestamp {
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds: number) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1_000_000);
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  toJSON(): string {
    return this.toDate().toISOString();
  }

  valueOf(): number {
    return this.toMillis();
  }

  static now(): Timestamp {
    return Timestamp.fromMillis(Date.now());
  }

  static fromMillis(ms: number): Timestamp {
    const secs = Math.floor(ms / 1000);
    const nanos = (ms - secs * 1000) * 1_000_000;
    return new Timestamp(secs, nanos);
  }

  static fromDate(date: Date): Timestamp {
    return Timestamp.fromMillis(date.getTime());
  }
}

function hydrateTimestamps<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
      const ms = Date.parse(value);
      if (Number.isFinite(ms)) return Timestamp.fromMillis(ms) as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => hydrateTimestamps(item)) as unknown as T;
  }
  if (typeof value === 'object' && !(value instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = hydrateTimestamps(v);
    }
    return out as T;
  }
  return value;
}

// ─── Field Value Sentinels ─────────────────────────────────────────────────
const SERVER_TIMESTAMP_TOKEN = { __starkarOp: 'serverTimestamp' as const };
type FieldOp =
  | { __starkarOp: 'serverTimestamp' }
  | { __starkarOp: 'increment'; amount: number }
  | { __starkarOp: 'arrayUnion'; values: unknown[] }
  | { __starkarOp: 'arrayRemove'; values: unknown[] };

function isFieldOp(val: unknown): val is FieldOp {
  return Boolean(
    val &&
      typeof val === 'object' &&
      '__starkarOp' in (val as Record<string, unknown>),
  );
}

export function serverTimestamp(): FieldOp {
  return SERVER_TIMESTAMP_TOKEN;
}

export function increment(amount: number): FieldOp {
  return { __starkarOp: 'increment', amount };
}

export function arrayUnion(...values: unknown[]): FieldOp {
  return { __starkarOp: 'arrayUnion', values };
}

export function arrayRemove(...values: unknown[]): FieldOp {
  return { __starkarOp: 'arrayRemove', values };
}

function serializePlain(value: unknown, nowIso: string): unknown {
  if (isFieldOp(value)) {
    if (value.__starkarOp === 'serverTimestamp') return nowIso;
    if (value.__starkarOp === 'increment') return value.amount;
    if (value.__starkarOp === 'arrayUnion') return value.values;
    return [];
  }
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => serializePlain(v, nowIso));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = serializePlain(v, nowIso);
    }
    return out;
  }
  return value;
}

function applyPatchToObject(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
  nowIso: string,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...base };
  for (const [rawKey, rawVal] of Object.entries(patch)) {
    if (rawVal === undefined) continue;
    const parts = rawKey.split('.');
    let cursor: Record<string, unknown> = next;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const existing = cursor[seg];
      cursor[seg] =
        existing && typeof existing === 'object' && !Array.isArray(existing)
          ? { ...(existing as Record<string, unknown>) }
          : {};
      cursor = cursor[seg] as Record<string, unknown>;
    }
    const leaf = parts[parts.length - 1];
    const current = cursor[leaf];
    if (isFieldOp(rawVal)) {
      if (rawVal.__starkarOp === 'serverTimestamp') {
        cursor[leaf] = nowIso;
      } else if (rawVal.__starkarOp === 'increment') {
        const prev = typeof current === 'number' && Number.isFinite(current) ? current : 0;
        cursor[leaf] = prev + rawVal.amount;
      } else if (rawVal.__starkarOp === 'arrayUnion') {
        const arr = Array.isArray(current) ? [...current] : [];
        for (const item of rawVal.values) {
          const serialized = serializePlain(item, nowIso);
          const key = JSON.stringify(serialized);
          if (!arr.some((x) => JSON.stringify(x) === key)) {
            arr.push(serialized);
          }
        }
        cursor[leaf] = arr;
      } else if (rawVal.__starkarOp === 'arrayRemove') {
        const arr = Array.isArray(current) ? current : [];
        const removeKeys = new Set(
          rawVal.values.map((item) => JSON.stringify(serializePlain(item, nowIso))),
        );
        cursor[leaf] = arr.filter((x) => !removeKeys.has(JSON.stringify(x)));
      }
    } else {
      cursor[leaf] = serializePlain(rawVal, nowIso);
    }
  }
  return next;
}

// ─── References & Query Constraints ────────────────────────────────────────
export interface CollectionReference {
  type: 'collection';
  path: string;
}

export interface DocumentReference {
  type: 'doc';
  collection: string;
  id: string;
  path: string;
}

export type WhereFilterOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'in';

export type QueryConstraint =
  | { kind: 'where'; field: string; op: WhereFilterOp; value: unknown }
  | { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { kind: 'limit'; count: number };

export interface QueryRef {
  type: 'query';
  path: string;
  constraints: QueryConstraint[];
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function joinPath(segments: string[]): string {
  return segments
    .flatMap((s) => String(s).split('/'))
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
}

export function collection(
  parent: typeof db | DocumentReference | CollectionReference,
  ...segments: string[]
): CollectionReference {
  const base =
    'path' in parent ? [parent.path, ...segments] : segments;
  return { type: 'collection', path: joinPath(base) };
}

export function doc(
  parent: typeof db | CollectionReference | DocumentReference,
  ...segments: string[]
): DocumentReference {
  const base = 'path' in parent ? [parent.path, ...segments] : segments;
  const parts = joinPath(base).split('/');
  if (parts.length % 2 === 1) {
    parts.push(generateId());
  }
  const id = parts.pop()!;
  const col = parts.join('/');
  return { type: 'doc', collection: col, id, path: `${col}/${id}` };
}

export function where(field: string, op: WhereFilterOp, value: unknown): QueryConstraint {
  return { kind: 'where', field, op, value };
}

export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { kind: 'orderBy', field, dir };
}

export function limit(count: number): QueryConstraint {
  return { kind: 'limit', count };
}

export function query(
  ref: CollectionReference | QueryRef,
  ...constraints: QueryConstraint[]
): QueryRef {
  const prev = ref.type === 'query' ? ref.constraints : [];
  return { type: 'query', path: ref.path, constraints: [...prev, ...constraints] };
}

// ─── Snapshot Classes ──────────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocumentData = Record<string, any>;

export interface DocumentSnapshot<T = DocumentData> {
  id: string;
  ref: DocumentReference;
  exists: () => boolean;
  data: () => T | undefined;
}

export interface QueryDocumentSnapshot<T = DocumentData> {
  id: string;
  ref: DocumentReference;
  exists: () => true;
  data: () => T;
}

export interface DocumentChange<T = DocumentData> {
  type: 'added' | 'modified' | 'removed';
  doc: QueryDocumentSnapshot<T>;
  oldIndex: number;
  newIndex: number;
}

export interface QuerySnapshot<T = DocumentData> {
  docs: QueryDocumentSnapshot<T>[];
  empty: boolean;
  size: number;
  forEach: (cb: (snap: QueryDocumentSnapshot<T>) => void) => void;
  docChanges: () => DocumentChange<T>[];
}

interface RawRow {
  collection: string;
  id: string;
  data: Record<string, unknown> | null;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
}

function rowToDocSnap<T = DocumentData>(
  ref: DocumentReference,
  row: RawRow | null,
): DocumentSnapshot<T> {
  const existsVal = Boolean(row && row.data);
  const hydrated = existsVal
    ? (hydrateTimestamps({
        ...(row!.data || {}),
        ...(row!.data && 'createdAt' in row!.data ? {} : { createdAt: row!.created_at }),
        ...(row!.data && 'updatedAt' in row!.data ? {} : { updatedAt: row!.updated_at }),
      }) as T)
    : undefined;
  return {
    id: ref.id,
    ref,
    exists: () => existsVal,
    data: () => hydrated,
  };
}

function comparableValue(val: unknown): string | number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    if (Number.isFinite(ms) && /^\d{4}-\d{2}-\d{2}T/.test(val)) return ms;
    return val;
  }
  if (typeof val === 'boolean') return val ? 1 : 0;
  return '';
}

function getField(obj: Record<string, unknown>, field: string): unknown {
  return field.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

function matchesConstraint(data: Record<string, unknown>, c: QueryConstraint): boolean {
  if (c.kind !== 'where') return true;
  const actual = getField(data, c.field);
  switch (c.op) {
    case '==':
      return actual === c.value;
    case '!=':
      return actual !== c.value;
    case 'array-contains':
      return Array.isArray(actual) && actual.includes(c.value);
    case 'in':
      return Array.isArray(c.value) && c.value.includes(actual);
    case '<':
      return comparableValue(actual) < comparableValue(c.value);
    case '<=':
      return comparableValue(actual) <= comparableValue(c.value);
    case '>':
      return comparableValue(actual) > comparableValue(c.value);
    case '>=':
      return comparableValue(actual) >= comparableValue(c.value);
    default:
      return true;
  }
}

function applyConstraints(rows: RawRow[], constraints: QueryConstraint[]): RawRow[] {
  const wheres = constraints.filter((c) => c.kind === 'where');
  const orders = constraints.filter((c) => c.kind === 'orderBy');
  const lim = constraints.find((c) => c.kind === 'limit');

  let filtered = rows.filter((row) => {
    const d = {
      ...(row.data || {}),
      createdAt: row.data?.createdAt ?? row.created_at,
      updatedAt: row.data?.updatedAt ?? row.updated_at,
    };
    return wheres.every((w) => matchesConstraint(d, w));
  });

  if (orders.length > 0) {
    filtered = [...filtered].sort((a, b) => {
      for (const ord of orders) {
        if (ord.kind !== 'orderBy') continue;
        const da = {
          ...(a.data || {}),
          createdAt: a.data?.createdAt ?? a.created_at,
          updatedAt: a.data?.updatedAt ?? a.updated_at,
        };
        const dbObj = {
          ...(b.data || {}),
          createdAt: b.data?.createdAt ?? b.created_at,
          updatedAt: b.data?.updatedAt ?? b.updated_at,
        };
        const va = comparableValue(getField(da, ord.field));
        const vb = comparableValue(getField(dbObj, ord.field));
        if (va === vb) continue;
        return ord.dir === 'desc' ? (va > vb ? -1 : 1) : va < vb ? -1 : 1;
      }
      return 0;
    });
  }

  if (lim && lim.kind === 'limit' && lim.count >= 0) {
    filtered = filtered.slice(0, lim.count);
  }
  return filtered;
}

function rowsToQuerySnap<T = DocumentData>(
  colPath: string,
  rows: RawRow[],
): QuerySnapshot<T> {
  const docs: QueryDocumentSnapshot<T>[] = rows.map((row) => {
    const ref: DocumentReference = {
      type: 'doc',
      collection: colPath,
      id: row.id,
      path: `${colPath}/${row.id}`,
    };
    const hydrated = hydrateTimestamps({
      ...(row.data || {}),
      ...(row.data && 'createdAt' in row.data ? {} : { createdAt: row.created_at }),
      ...(row.data && 'updatedAt' in row.data ? {} : { updatedAt: row.updated_at }),
    }) as T;
    return {
      id: row.id,
      ref,
      exists: () => true,
      data: () => hydrated,
    };
  });
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb) => docs.forEach(cb),
    docChanges: () =>
      docs.map((docSnap, idx) => ({
        type: 'added' as const,
        doc: docSnap,
        oldIndex: -1,
        newIndex: idx,
      })),
  };
}

// ─── CRUD Operations ───────────────────────────────────────────────────────
const TABLE = 'app_documents';

async function inferOwnerId(data: Record<string, unknown>): Promise<string | null> {
  const candidate =
    data.ownerId ?? data.authorId ?? data.userId ?? data.uid ?? data.followerId ?? data.reporterId;
  if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  const sb = getSupabaseSync();
  if (!sb) return null;
  const { data: sessionData } = await sb.auth.getSession();
  return sessionData.session?.user?.id || null;
}

function assertNoForbiddenMediaUrls(collection: string, payload: Record<string, unknown>): void {
  if (collection === 'audio_tracks') {
    const audioUrl = payload.audioUrl;
    if (typeof audioUrl === 'string' && audioUrl.trim()) {
      const clean = audioUrl.trim().toLowerCase();
      if (clean.startsWith('blob:') || clean.startsWith('data:')) {
        throw new Error('Upload Failed: Local or Base64 audio URL cannot be saved.');
      }
    }
  }
}

export async function getDoc<T = DocumentData>(
  ref: DocumentReference,
): Promise<DocumentSnapshot<T>> {
  const sb = await ensureSupabase();
  const { data, error } = await sb
    .from(TABLE)
    .select('collection,id,data,owner_id,created_at,updated_at')
    .eq('collection', ref.collection)
    .eq('id', ref.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return rowToDocSnap<T>(ref, (data as RawRow | null) ?? null);
}

export const getDocFromServer = getDoc;

export async function getDocs<T = DocumentData>(
  ref: CollectionReference | QueryRef,
): Promise<QuerySnapshot<T>> {
  const sb = await ensureSupabase();
  const constraints = ref.type === 'query' ? ref.constraints : [];
  const { data, error } = await sb
    .from(TABLE)
    .select('collection,id,data,owner_id,created_at,updated_at')
    .eq('collection', ref.path);
  if (error) throw new Error(error.message);
  const rows = applyConstraints((data as RawRow[]) || [], constraints);
  return rowsToQuerySnap<T>(ref.path, rows);
}

// Local broadcast bus so tabs & components in the same page update instantaneously
const localListeners = new Map<string, Set<() => void>>();

function notifyCollectionChange(colPath: string): void {
  const set = localListeners.get(colPath);
  if (!set) return;
  set.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

function subscribeLocal(colPath: string, cb: () => void): () => void {
  let set = localListeners.get(colPath);
  if (!set) {
    set = new Set();
    localListeners.set(colPath, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
    if (set && set.size === 0) localListeners.delete(colPath);
  };
}

async function mirrorProfileRow(
  sb: Awaited<ReturnType<typeof ensureSupabase>>,
  id: string,
  data: Record<string, unknown>,
  nowIso: string,
): Promise<void> {
  try {
    await sb.from('profiles').upsert(
      {
        id,
        uid: String(data.uid || id),
        username: String(data.username || `user_${id.slice(0, 6)}`),
        displayName: String(data.displayName || 'STARKAR Member'),
        email: String(data.email || ''),
        avatarUrl: String(data.avatarUrl || ''),
        bio: String(data.bio || ''),
        website: String(data.website || ''),
        location: String(data.location || ''),
        isPrivate: Boolean(data.isPrivate),
        followersCount: typeof data.followersCount === 'number' ? data.followersCount : 0,
        followingCount: typeof data.followingCount === 'number' ? data.followingCount : 0,
        postsCount: typeof data.postsCount === 'number' ? data.postsCount : 0,
        reelsCount: typeof data.reelsCount === 'number' ? data.reelsCount : 0,
        status: String(data.status || 'active'),
        updated_at: nowIso,
      },
      { onConflict: 'id' },
    );
  } catch {
    // Non-blocking mirror if standalone public.profiles table is not created yet
  }
}

export async function setDoc(
  ref: DocumentReference,
  rawData: Record<string, unknown>,
  options?: { merge?: boolean },
): Promise<void> {
  const sb = await ensureSupabase();
  const nowIso = new Date().toISOString();
  let nextData: Record<string, unknown>;
  let createdAt = nowIso;

  if (options?.merge) {
    const existing = await sb
      .from(TABLE)
      .select('data,created_at')
      .eq('collection', ref.collection)
      .eq('id', ref.id)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    const base = ((existing.data?.data as Record<string, unknown>) || {});
    if (existing.data?.created_at) createdAt = existing.data.created_at as string;
    nextData = applyPatchToObject(base, rawData, nowIso);
  } else {
    nextData = applyPatchToObject({}, rawData, nowIso);
  }

  assertNoForbiddenMediaUrls(ref.collection, nextData);
  const ownerId = await inferOwnerId(nextData);

  const { error } = await sb.from(TABLE).upsert(
    {
      collection: ref.collection,
      id: ref.id,
      data: nextData,
      owner_id: ownerId,
      created_at: createdAt,
      updated_at: nowIso,
    },
    { onConflict: 'collection,id' },
  );
  if (error) throw new Error(error.message);
  if (ref.collection === 'profiles') {
    void mirrorProfileRow(sb, ref.id, nextData, nowIso);
  }
  notifyCollectionChange(ref.collection);
}

export async function updateDoc(
  ref: DocumentReference,
  patch: Record<string, unknown>,
): Promise<void> {
  const sb = await ensureSupabase();
  const nowIso = new Date().toISOString();
  const existing = await sb
    .from(TABLE)
    .select('data,owner_id,created_at')
    .eq('collection', ref.collection)
    .eq('id', ref.id)
    .maybeSingle();
  if (existing.error) throw new Error(existing.error.message);
  const base = ((existing.data?.data as Record<string, unknown>) || {});
  const nextData = applyPatchToObject(base, patch, nowIso);
  assertNoForbiddenMediaUrls(ref.collection, nextData);
  const ownerId = (existing.data?.owner_id as string | null) ?? (await inferOwnerId(nextData));
  const createdAt = (existing.data?.created_at as string | undefined) || nowIso;

  const { error } = await sb.from(TABLE).upsert(
    {
      collection: ref.collection,
      id: ref.id,
      data: nextData,
      owner_id: ownerId,
      created_at: createdAt,
      updated_at: nowIso,
    },
    { onConflict: 'collection,id' },
  );
  if (error) throw new Error(error.message);
  if (ref.collection === 'profiles') {
    void mirrorProfileRow(sb, ref.id, nextData, nowIso);
  }
  notifyCollectionChange(ref.collection);
}

export async function addDoc(
  colRef: CollectionReference,
  rawData: Record<string, unknown>,
): Promise<DocumentReference> {
  const ref = doc(colRef, generateId());
  await setDoc(ref, rawData, { merge: false });
  return ref;
}

export async function deleteDoc(ref: DocumentReference): Promise<void> {
  const sb = await ensureSupabase();
  const { error } = await sb
    .from(TABLE)
    .delete()
    .eq('collection', ref.collection)
    .eq('id', ref.id);
  if (error) throw new Error(error.message);
  notifyCollectionChange(ref.collection);
}

// ─── Batch Writer ──────────────────────────────────────────────────────────
export interface WriteBatch {
  set: (
    ref: DocumentReference,
    data: Record<string, unknown>,
    options?: { merge?: boolean },
  ) => WriteBatch;
  update: (ref: DocumentReference, data: Record<string, unknown>) => WriteBatch;
  delete: (ref: DocumentReference) => WriteBatch;
  commit: () => Promise<void>;
}

export function writeBatch(_dbRef: typeof db): WriteBatch {
  const ops: Array<() => Promise<void>> = [];
  const batch: WriteBatch = {
    set(ref, data, options) {
      ops.push(() => setDoc(ref, data, options));
      return batch;
    },
    update(ref, data) {
      ops.push(() => updateDoc(ref, data));
      return batch;
    },
    delete(ref) {
      ops.push(() => deleteDoc(ref));
      return batch;
    },
    async commit() {
      for (const op of ops) {
        await op();
      }
    },
  };
  return batch;
}

// ─── Real-Time Subscriptions via Supabase Realtime ─────────────────────────
export function onSnapshot<T = DocumentData>(
  ref: DocumentReference,
  onNext: (snap: DocumentSnapshot<T>) => void,
  onError?: (err: Error) => void,
): () => void;
export function onSnapshot<T = DocumentData>(
  ref: CollectionReference | QueryRef,
  onNext: (snap: QuerySnapshot<T>) => void,
  onError?: (err: Error) => void,
): () => void;
export function onSnapshot<T = DocumentData>(
  ref: DocumentReference | CollectionReference | QueryRef,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onNext: (snap: any) => void,
  onError?: (err: Error) => void,
): () => void {
  let cancelled = false;
  let unsubscribeRealtime: (() => void) | null = null;
  const colPath = ref.type === 'doc' ? ref.collection : ref.path;

  const fetchLatest = async () => {
    if (cancelled) return;
    try {
      if (ref.type === 'doc') {
        const snap = await getDoc<T>(ref);
        if (!cancelled) onNext(snap);
      } else {
        const snap = await getDocs<T>(ref);
        if (!cancelled) onNext(snap);
      }
    } catch (err) {
      if (!cancelled) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  void fetchLatest();
  const unsubLocal = subscribeLocal(colPath, () => {
    void fetchLatest();
  });

  void ensureSupabase()
    .then((sb) => {
      if (cancelled) return;
      const channelName = `starkar:${colPath}:${Math.random().toString(36).slice(2, 8)}`;
      const channel = sb
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: TABLE,
            filter: `collection=eq.${colPath}`,
          },
          () => {
            void fetchLatest();
          },
        )
        .subscribe();
      unsubscribeRealtime = () => {
        void sb.removeChannel(channel);
      };
    })
    .catch((err) => {
      if (!cancelled) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    });

  return () => {
    cancelled = true;
    unsubLocal();
    unsubscribeRealtime?.();
  };
}
