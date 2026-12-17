import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  OIDC_FLOW_TTL_MS,
  OIDC_STATE_COOKIE,
  SESSION_COOKIE,
  SessionRefreshError,
  createSession,
  destroySession,
  ensureFreshAccessToken,
  getSession,
  isAuthConfigured,
  isSecureRequest,
  readCookie,
  resolveBaseUrl,
  safeEqual,
  saveOidcFlow,
  sessionFromCookieHeader,
  takeOidcFlow,
  takeSession,
  type AuthUser,
} from './auth';

/**
 * 会话鉴权单测：服务端会话存储、Cookie 解析、OIDC 登录流程一次性消费、
 * Access Token 刷新合并与 Refresh Token 轮换、配置检测。
 */

const USER: AuthUser = {
  sub: 'u_test',
  username: 'alice',
  name: 'Alice',
  avatar: null,
  email: null,
  emailVerified: null,
  appId: null,
  role: null,
  identityScope: null,
};

function newSession(over?: { expiresAt?: number; refreshToken?: string | null; ttlMs?: number }) {
  return createSession({
    user: USER,
    tokens: {
      accessToken: 'access-1',
      refreshToken: over && 'refreshToken' in over ? (over.refreshToken ?? null) : 'refresh-1',
      expiresAt: over?.expiresAt ?? Date.now() + 3_600_000,
    },
    ttlMs: over?.ttlMs,
  });
}

beforeAll(() => {
  process.env.OIDC_CLIENT_ID = 'test-client-id';
  process.env.OIDC_CLIENT_SECRET = 'test-client-secret';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('isAuthConfigured', () => {
  it('需要同时配置 OIDC_CLIENT_ID 与 OIDC_CLIENT_SECRET', () => {
    expect(isAuthConfigured()).toBe(true);
    const savedId = process.env.OIDC_CLIENT_ID;
    const savedSecret = process.env.OIDC_CLIENT_SECRET;
    try {
      delete process.env.OIDC_CLIENT_ID;
      expect(isAuthConfigured()).toBe(false);
      process.env.OIDC_CLIENT_ID = savedId;
      delete process.env.OIDC_CLIENT_SECRET;
      expect(isAuthConfigured()).toBe(false);
    } finally {
      process.env.OIDC_CLIENT_ID = savedId;
      process.env.OIDC_CLIENT_SECRET = savedSecret;
    }
  });
});

describe('会话存储', () => {
  it('新会话可通过 Cookie 校验，销毁后失效', () => {
    const session = newSession();
    expect(getSession(session.id)?.user.sub).toBe(USER.sub);
    expect(sessionFromCookieHeader(`${SESSION_COOKIE}=${session.id}`)).toBe(true);
    expect(sessionFromCookieHeader(`other=1; ${SESSION_COOKIE}=${session.id}; x=2`)).toBe(true);

    destroySession(session.id);
    expect(getSession(session.id)).toBeNull();
    expect(sessionFromCookieHeader(`${SESSION_COOKIE}=${session.id}`)).toBe(false);
  });

  it('缺失 / 未知 / 无关 Cookie 一律拒绝', () => {
    expect(sessionFromCookieHeader(null)).toBe(false);
    expect(sessionFromCookieHeader('')).toBe(false);
    expect(sessionFromCookieHeader('other=1')).toBe(false);
    expect(sessionFromCookieHeader(`${SESSION_COOKIE}=not-a-real-session`)).toBe(false);
    expect(getSession(undefined)).toBeNull();
  });

  it('过期会话被拒绝', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const session = newSession({ ttlMs: 1000 });
    vi.setSystemTime(new Date('2026-01-01T00:00:02Z'));
    expect(getSession(session.id)).toBeNull();
    expect(sessionFromCookieHeader(`${SESSION_COOKIE}=${session.id}`)).toBe(false);
  });

  it('takeSession 取出并删除会话（即使已过期也返回 Token 用于撤销）', () => {
    const session = newSession();
    const taken = takeSession(session.id);
    expect(taken?.id).toBe(session.id);
    expect(takeSession(session.id)).toBeNull();
  });
});

describe('readCookie / safeEqual', () => {
  it('解析指定 Cookie 并兼容无值 / 编码值', () => {
    expect(readCookie(`${OIDC_STATE_COOKIE}=abc.def; ${SESSION_COOKIE}=xyz`, OIDC_STATE_COOKIE)).toBe('abc.def');
    expect(readCookie('foo=a%20b', 'foo')).toBe('a b');
    expect(readCookie('foo=%E0%A4%A', 'foo')).toBe('%E0%A4%A');
    expect(readCookie(null, 'foo')).toBeNull();
    expect(readCookie('bar=1', 'foo')).toBeNull();
  });

  it('safeEqual 仅在完全相同且非空时返回 true', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(false);
  });
});

describe('OIDC 登录流程存储', () => {
  it('state 只能被消费一次', () => {
    const flow = { state: 'state-1', nonce: 'n', codeVerifier: 'v', redirectUri: 'http://localhost/cb', createdAt: Date.now() };
    saveOidcFlow(flow);
    expect(takeOidcFlow('state-1')?.state).toBe('state-1');
    expect(takeOidcFlow('state-1')).toBeNull();
    expect(takeOidcFlow(null)).toBeNull();
    expect(takeOidcFlow('unknown')).toBeNull();
  });

  it('超过 10 分钟的登录流程过期', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    saveOidcFlow({ state: 'state-expired', nonce: 'n', codeVerifier: 'v', redirectUri: 'http://localhost/cb', createdAt: Date.now() });
    vi.setSystemTime(new Date(Date.now() + OIDC_FLOW_TTL_MS + 1));
    expect(takeOidcFlow('state-expired')).toBeNull();
  });
});

describe('resolveBaseUrl / isSecureRequest', () => {
  it('优先使用 APP_BASE_URL，否则按代理头或请求地址推导', () => {
    const saved = process.env.APP_BASE_URL;
    try {
      process.env.APP_BASE_URL = 'https://tv.3shy.cn/';
      expect(resolveBaseUrl(new Request('http://localhost:8090/api/auth/login'))).toBe('https://tv.3shy.cn');

      delete process.env.APP_BASE_URL;
      const proxied = new Request('http://localhost:8090/api/auth/login', {
        headers: { 'x-forwarded-proto': 'https,http', 'x-forwarded-host': 'tv.3shy.cn,localhost' },
      });
      expect(resolveBaseUrl(proxied)).toBe('https://tv.3shy.cn');
      expect(resolveBaseUrl(new Request('http://localhost:8090/api/auth/login'))).toBe('http://localhost:8090');
    } finally {
      if (saved === undefined) delete process.env.APP_BASE_URL;
      else process.env.APP_BASE_URL = saved;
    }
  });

  it('Cookie Secure 策略可按 COOKIE_SECURE 覆盖，否则按协议推导', () => {
    const saved = process.env.COOKIE_SECURE;
    try {
      delete process.env.COOKIE_SECURE;
      expect(isSecureRequest(new Request('http://localhost:8090/'))).toBe(false);
      expect(isSecureRequest(new Request('https://tv.3shy.cn/'))).toBe(true);
      expect(
        isSecureRequest(new Request('http://localhost:8090/', { headers: { 'x-forwarded-proto': 'https' } }))
      ).toBe(true);
      process.env.COOKIE_SECURE = 'true';
      expect(isSecureRequest(new Request('http://localhost:8090/'))).toBe(true);
      process.env.COOKIE_SECURE = 'false';
      expect(isSecureRequest(new Request('https://tv.3shy.cn/'))).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.COOKIE_SECURE;
      else process.env.COOKIE_SECURE = saved;
    }
  });
});

describe('ensureFreshAccessToken', () => {
  it('Access Token 未临近过期时不刷新', async () => {
    const session = newSession();
    const refreshTokens = vi.fn();
    const result = await ensureFreshAccessToken(session.id, refreshTokens);
    expect(result?.id).toBe(session.id);
    expect(refreshTokens).not.toHaveBeenCalled();
  });

  it('过期时并发刷新只调用一次，并保存轮换后的 Refresh Token', async () => {
    const session = newSession({ expiresAt: Date.now() + 1000 });
    let resolveRefresh!: (value: { accessToken: string; refreshToken: string | null; expiresAt: number; sub: string | null }) => void;
    const refreshTokens = vi.fn(
      () =>
        new Promise<{ accessToken: string; refreshToken: string | null; expiresAt: number; sub: string | null }>((resolve) => {
          resolveRefresh = resolve;
        })
    );

    const first = ensureFreshAccessToken(session.id, refreshTokens);
    const second = ensureFreshAccessToken(session.id, refreshTokens);
    expect(refreshTokens).toHaveBeenCalledTimes(1);
    expect(refreshTokens).toHaveBeenCalledWith('refresh-1');

    resolveRefresh({ accessToken: 'access-2', refreshToken: 'refresh-2', expiresAt: Date.now() + 900_000, sub: USER.sub });
    const [a, b] = await Promise.all([first, second]);
    expect(a?.tokens.accessToken).toBe('access-2');
    expect(b?.tokens.refreshToken).toBe('refresh-2');
    expect(getSession(session.id)?.tokens.expiresAt).toBeGreaterThan(Date.now());
  });

  it('没有 Refresh Token 时销毁会话并返回 null', async () => {
    const session = newSession({ expiresAt: Date.now() + 1000, refreshToken: null });
    expect(await ensureFreshAccessToken(session.id, vi.fn())).toBeNull();
    expect(getSession(session.id)).toBeNull();
  });

  it('永久性刷新失败（invalid_grant）销毁会话', async () => {
    const session = newSession({ expiresAt: Date.now() + 1000 });
    const refreshTokens = vi.fn(async () => {
      throw new SessionRefreshError('invalid_grant', true);
    });
    await expect(ensureFreshAccessToken(session.id, refreshTokens)).rejects.toBeInstanceOf(SessionRefreshError);
    expect(getSession(session.id)).toBeNull();
  });

  it('刷新返回的 sub 与当前会话不一致时销毁会话', async () => {
    const session = newSession({ expiresAt: Date.now() + 1000 });
    const refreshTokens = vi.fn(async () => ({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      expiresAt: Date.now() + 900_000,
      sub: 'u_other',
    }));
    await expect(ensureFreshAccessToken(session.id, refreshTokens)).rejects.toBeInstanceOf(SessionRefreshError);
    expect(getSession(session.id)).toBeNull();
  });

  it('临时性刷新失败保留会话', async () => {
    const session = newSession({ expiresAt: Date.now() + 1000 });
    const refreshTokens = vi.fn(async () => {
      throw new SessionRefreshError('network', false);
    });
    await expect(ensureFreshAccessToken(session.id, refreshTokens)).rejects.toBeInstanceOf(SessionRefreshError);
    expect(getSession(session.id)?.id).toBe(session.id);
  });
});
