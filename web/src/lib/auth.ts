import { reactive } from 'vue';
import type { Context, SessionInfo, User } from '../types';
import { apiPost, clearStoredToken, readToken, request, writeToken } from './api';

interface ContextAuthState {
  token: string | null;
  session: SessionInfo | null;
  ready: boolean;
  error: string | null;
}

const CONTEXTS: Context[] = ['shiyue', 'zhoubao', 'shengyu', 'admin'];

export const authStore = reactive({
  contexts: Object.fromEntries(
    CONTEXTS.map((context) => [context, { token: null, session: null, ready: false, error: null }]),
  ) as Record<Context, ContextAuthState>,
  epoch: 0,
});

const initializing = new Map<Context, Promise<ContextAuthState>>();
const listeners = new Set<(context: Context) => void>();

function stateFor(context: Context): ContextAuthState {
  if (!authStore.contexts[context]) {
    authStore.contexts[context] = { token: null, session: null, ready: false, error: null };
  }
  return authStore.contexts[context];
}

export function setSession(context: Context, token: string | null, session: SessionInfo | null): void {
  const state = stateFor(context);
  state.token = token;
  state.session = session;
  state.error = null;
  state.ready = true;
}

function notify(context: Context): void {
  authStore.epoch += 1;
  for (const listener of listeners) listener(context);
}

export function onAuthChange(listener: (context: Context) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function loadMe(context: Context): Promise<SessionInfo | null> {
  const token = readToken(context);
  if (!token) return null;
  try {
    const response = await request<{ session: SessionInfo | null }>('/api/auth/me', { context });
    if (!response?.session || response.session.context !== context) return null;
    return response.session;
  } catch {
    return null;
  }
}

/**
 * Ensure the content site has an independent session. A logged-in user token
 * is reused when valid; otherwise a fresh site-scoped guest session is created.
 * The management console never creates guest sessions.
 */
export function ensureContext(context: Context, options: { createGuest?: boolean } = {}): Promise<ContextAuthState> {
  const createGuest = options.createGuest ?? context !== 'admin';
  const state = stateFor(context);
  if (state.ready) return Promise.resolve(state);
  if (initializing.has(context)) return initializing.get(context)!;
  const task = (async () => {
    try {
      let token = readToken(context);
      let session = await loadMe(context);
      if (!session) {
        clearStoredToken(context);
        token = null;
        if (createGuest) {
          const guest = await apiPost<{ token: string; session: SessionInfo }>(null, '/api/auth/guest', { site: context });
          writeToken(context, guest.token);
          token = guest.token;
          session = guest.session;
        }
      }
      setSession(context, token, session);
      return state;
    } catch (error) {
      state.error = error instanceof Error ? error.message : '会话初始化失败';
      state.ready = true;
      throw error;
    } finally {
      initializing.delete(context);
    }
  })();
  initializing.set(context, task);
  return task;
}

export async function refreshContext(context: Context): Promise<ContextAuthState> {
  const state = stateFor(context);
  const session = await loadMe(context);
  state.session = session;
  if (!session) {
    state.token = null;
    state.ready = false;
  }
  return state;
}

export async function login(context: Context, username: string, password: string): Promise<SessionInfo> {
  const result = await apiPost<{ token: string; session: SessionInfo }>(null, '/api/auth/login', {
    site: context,
    username,
    password,
  });
  writeToken(context, result.token);
  setSession(context, result.token, result.session);
  notify(context);
  return result.session;
}

export async function logout(context: Context): Promise<void> {
  try {
    await apiPost(context, '/api/auth/logout', {});
  } catch {
    // Clearing the local session is still the right outcome if the server session already expired.
  }
  clearStoredToken(context);
  if (context === 'admin') {
    setSession('admin', null, null);
  } else {
    try {
      const guest = await apiPost<{ token: string; session: SessionInfo }>(null, '/api/auth/guest', { site: context });
      writeToken(context, guest.token);
      setSession(context, guest.token, guest.session);
    } catch {
      setSession(context, null, null);
    }
  }
  notify(context);
}

export async function becomeGuest(context: Context): Promise<void> {
  await logout(context);
}

export function currentSession(context: Context): SessionInfo | null {
  return stateFor(context).session;
}

export function currentUser(context: Context): User | null {
  return stateFor(context).session?.user || null;
}

export function updateUserForContext(context: Context, user: User): void {
  const state = stateFor(context);
  if (!state.session || state.session.kind !== 'user') return;
  state.session = { ...state.session, user };
  // Personalization is account-wide. Update already-logged-in sessions for the same account on other sites.
  for (const other of CONTEXTS) {
    if (other === context || other === 'admin') continue;
    const otherState = stateFor(other);
    if (otherState.session?.kind === 'user' && otherState.session.user?.id === user.id) {
      otherState.session = { ...otherState.session, user: { ...otherState.session.user, ...user } };
    }
  }
  notify(context);
}

export function isBackofficeRole(role?: string | null): boolean {
  return role === 'admin' || role === 'advertiser' || role === 'publisher';
}

export function resetAuthForTests(): void {
  for (const context of CONTEXTS) {
    const state = stateFor(context);
    state.token = null;
    state.session = null;
    state.ready = false;
    state.error = null;
    clearStoredToken(context);
  }
}
