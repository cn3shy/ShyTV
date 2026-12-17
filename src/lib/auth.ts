import crypto from 'node:crypto';

/**
 * 会话鉴权：ShyID OIDC 登录后的服务端会话。
 *
 * - 浏览器只持有随机 Session ID（httpOnly + SameSite=Lax Cookie），拿不到任何 Token；
 * - 用户资料、Access/Refresh Token 保存在服务端内存（globalThis 单例，Next 各 Route 共享）；
 * - Access Token 临近过期时刷新并轮换 Refresh Token，同一会话的并发刷新会合并为一次；
 * - 单实例内存存储：服务重启后需要重新登录；多实例部署需要换成共享存储。
 */

export const SESSION_COOKIE = 'ltv_session';
export const OIDC_STATE_COOKIE = 'ltv_oidc_state';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天（本地会话）
export const OIDC_FLOW_TTL_MS = 10 * 60 * 1000; // 10 分钟（待完成的登录流程）
const REFRESH_SKEW_MS = 60 * 1000; // Access Token 到期前 60 秒内开始刷新

export const DEFAULT_SHYID_ISSUER = 'https://id.3shy.cn';
export const DEFAULT_OIDC_SCOPES = 'openid profile:nickname profile:avatar';

export interface AuthUser {
  /** ShyID 用户的稳定唯一 ID，本地账号关联主键 */
  sub: string;
  username: string | null;
  name: string | null;
  avatar: string | null;
  email: string | null;
  emailVerified: boolean | null;
  appId: string | null;
  role: string | null;
  identityScope: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Access Token 过期时间戳（毫秒） */
  expiresAt: number;
}

export interface AuthSession {
  id: string;
  user: AuthUser;
  tokens: AuthTokens;
  createdAt: number;
  expiresAt: number;
}

export interface OidcFlow {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

export interface RefreshedTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  /** 刷新响应中的 sub（若存在），用于校验与当前会话一致 */
  sub: string | null;
}

export type RefreshTokensFn = (refreshToken: string) => Promise<RefreshedTokens>;

/** 刷新 Token 失败；permanent=true 表示会话已不可用（如 invalid_grant），需要重新登录 */
export class SessionRefreshError extends Error {
  permanent: boolean;

  constructor(message: string, permanent: boolean) {
    super(message);
    this.name = 'SessionRefreshError';
    this.permanent = permanent;
  }
}

interface AuthStore {
  sessions: Map<string, AuthSession>;
  flows: Map<string, OidcFlow>;
  refreshInFlight: Map<string, Promise<void>>;
}

const globalStore = globalThis as unknown as { __libretvAuthStore?: AuthStore };

function getStore(): AuthStore {
  if (!globalStore.__libretvAuthStore) {
    globalStore.__libretvAuthStore = {
      sessions: new Map(),
      flows: new Map(),
      refreshInFlight: new Map(),
    };
  }
  return globalStore.__libretvAuthStore;
}

function prune(now = Date.now()): void {
  const store = getStore();
  for (const [id, session] of store.sessions) {
    if (now >= session.expiresAt) store.sessions.delete(id);
  }
  for (const [state, flow] of store.flows) {
    if (now - flow.createdAt > OIDC_FLOW_TTL_MS) store.flows.delete(state);
  }
}

// —— 环境配置 ——

export function getShyidIssuer(): string {
  return (process.env.SHYID_ISSUER || DEFAULT_SHYID_ISSUER).replace(/\/+$/, '');
}

export function getOidcScopes(): string {
  return process.env.OIDC_SCOPES || DEFAULT_OIDC_SCOPES;
}

/** WEB（BFF）客户端需要 OIDC_CLIENT_ID 与 OIDC_CLIENT_SECRET */
export function isAuthConfigured(): boolean {
  return Boolean(process.env.OIDC_CLIENT_ID && process.env.OIDC_CLIENT_SECRET);
}

/** 仅本地 HTTP 调试 ShyID 时允许；生产环境一律禁止 */
export function isInsecureOidcAllowed(): boolean {
  return process.env.OIDC_ALLOW_INSECURE === 'true' && process.env.NODE_ENV !== 'production';
}

/** 计算本站对外地址：优先 APP_BASE_URL，否则按代理头 / 请求地址推导 */
export function resolveBaseUrl(req: Request): string {
  const configured = process.env.APP_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const headers = req.headers;
  let url: URL | null = null;
  try {
    url = new URL(req.url);
  } catch {
    url = null;
  }
  const proto =
    headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    (url ? url.protocol.replace(':', '') : 'http');
  const host =
    headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    headers.get('host') ||
    (url ? url.host : '');
  return `${proto}://${host}`;
}

/** Cookie Secure 策略：COOKIE_SECURE 显式覆盖；否则按 x-forwarded-proto / 请求协议推导 */
export function isSecureRequest(req: Request): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (proto) return proto === 'https';
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

// —— Cookie 工具 ——

export function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/** 恒定时间比较字符串 */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

// —— 会话 ——

export function createSession(input: { user: AuthUser; tokens: AuthTokens; ttlMs?: number }): AuthSession {
  prune();
  const id = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const session: AuthSession = {
    id,
    user: input.user,
    tokens: input.tokens,
    createdAt: now,
    expiresAt: now + (input.ttlMs ?? SESSION_TTL_MS),
  };
  getStore().sessions.set(id, session);
  return session;
}

export function getSession(id: string | null | undefined): AuthSession | null {
  if (!id) return null;
  const store = getStore();
  const session = store.sessions.get(id);
  if (!session) return null;
  if (Date.now() >= session.expiresAt) {
    store.sessions.delete(id);
    return null;
  }
  return session;
}

export function destroySession(id: string | null | undefined): void {
  if (id) getStore().sessions.delete(id);
}

/** 取出并删除会话（登出时用，即使会话已过期也返回其 Token 以便撤销） */
export function takeSession(id: string | null | undefined): AuthSession | null {
  if (!id) return null;
  const store = getStore();
  const session = store.sessions.get(id) ?? null;
  store.sessions.delete(id);
  return session;
}

export function getSessionIdFromCookieHeader(cookieHeader: string | null): string | null {
  return readCookie(cookieHeader, SESSION_COOKIE);
}

export function sessionFromCookieHeader(cookieHeader: string | null): boolean {
  return getSession(getSessionIdFromCookieHeader(cookieHeader)) !== null;
}

// —— 待完成的 OIDC 登录流程 ——

export function saveOidcFlow(flow: OidcFlow): void {
  prune();
  getStore().flows.set(flow.state, flow);
}

/** 一次性消费登录流程：无论成功失败，取出即删除 */
export function takeOidcFlow(state: string | null | undefined): OidcFlow | null {
  if (!state) return null;
  const store = getStore();
  const flow = store.flows.get(state);
  if (!flow) return null;
  store.flows.delete(state);
  if (Date.now() - flow.createdAt > OIDC_FLOW_TTL_MS) return null;
  return flow;
}

// —— Access Token 刷新（并发合并 + Refresh Token 轮换） ——

/**
 * 确保会话的 Access Token 新鲜：
 * - 未接近过期：直接返回当前会话；
 * - 接近过期：调用 refreshTokens 刷新（同一会话并发调用只真正刷新一次）；
 * - 刷新失败且永久性（invalid_grant / sub 不一致）：销毁会话并抛出 SessionRefreshError；
 * - 临时性失败（网络等）：保留会话并抛出，由调用方决定是否降级放行。
 */
export async function ensureFreshAccessToken(
  sessionId: string,
  refreshTokens: RefreshTokensFn
): Promise<AuthSession | null> {
  const store = getStore();
  const current = getSession(sessionId);
  if (!current) return null;
  if (Date.now() < current.tokens.expiresAt - REFRESH_SKEW_MS) return current;

  if (!current.tokens.refreshToken) {
    store.sessions.delete(sessionId);
    return null;
  }

  let task = store.refreshInFlight.get(sessionId);
  if (!task) {
    task = (async () => {
      const snapshot = getSession(sessionId);
      if (!snapshot) return;
      if (Date.now() < snapshot.tokens.expiresAt - REFRESH_SKEW_MS) return;
      const oldRefreshToken = snapshot.tokens.refreshToken;
      if (!oldRefreshToken) {
        store.sessions.delete(sessionId);
        return;
      }
      try {
        const refreshed = await refreshTokens(oldRefreshToken);
        const latest = getSession(sessionId);
        if (!latest) return;
        if (refreshed.sub && refreshed.sub !== latest.user.sub) {
          store.sessions.delete(sessionId);
          throw new SessionRefreshError('刷新后的用户 sub 与当前会话不一致', true);
        }
        latest.tokens = {
          accessToken: refreshed.accessToken,
          // Refresh Token 会轮换：必须保存响应中的新值
          refreshToken: refreshed.refreshToken ?? oldRefreshToken,
          expiresAt: refreshed.expiresAt,
        };
      } catch (err) {
        if (err instanceof SessionRefreshError && err.permanent) {
          store.sessions.delete(sessionId);
        }
        throw err;
      }
    })();
    store.refreshInFlight.set(sessionId, task);
    const cleanup = () => {
      if (store.refreshInFlight.get(sessionId) === task) store.refreshInFlight.delete(sessionId);
    };
    // 两个分支都清理，避免未处理的拒绝
    void task.then(cleanup, cleanup);
  }

  await task;
  return getSession(sessionId);
}
