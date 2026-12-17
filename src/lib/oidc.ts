import * as client from 'openid-client';
import {
  getOidcScopes,
  getShyidIssuer,
  isAuthConfigured,
  isInsecureOidcAllowed,
  saveOidcFlow,
  SessionRefreshError,
  type AuthTokens,
  type AuthUser,
  type OidcFlow,
  type RefreshedTokens,
} from './auth';

/**
 * ShyID OIDC 协议封装（Web BFF，Authorization Code + PKCE S256）。
 *
 * 使用 openid-client 完成 Discovery、ID Token 验签（iss/aud/exp/nonce）以及
 * UserInfo 的 sub 校验；这里不手写任何 JWT 验签逻辑。
 */

interface OidcConfigCache {
  key: string;
  promise: Promise<client.Configuration>;
}

/**
 * 只在当前模块实例内缓存 Configuration（不能放到 globalThis）：
 * Next.js 会把每个 Route 各自打包成独立 bundle，各 bundle 的 openid-client
 * 是不同模块实例，`Configuration` 的 instanceof 校验会拒绝其他 bundle 创建的对象。
 */
let cachedConfig: OidcConfigCache | undefined;

async function discoveryConfig(): Promise<client.Configuration> {
  if (process.env.NODE_ENV === 'production' && process.env.OIDC_ALLOW_INSECURE === 'true') {
    throw new Error('生产环境禁止设置 OIDC_ALLOW_INSECURE=true');
  }
  const clientId = process.env.OIDC_CLIENT_ID as string;
  const clientSecret = process.env.OIDC_CLIENT_SECRET as string;
  // ShyID 的 WEB 客户端注册的是 client_secret_basic，显式指定 Basic 认证方式
  return client.discovery(
    new URL(getShyidIssuer()),
    clientId,
    clientSecret,
    client.ClientSecretBasic(clientSecret),
    isInsecureOidcAllowed() ? { execute: [client.allowInsecureRequests] } : {}
  );
}

/** 懒加载并缓存 OIDC Discovery；失败时不缓存，下次请求重试 */
export function getOidcConfig(): Promise<client.Configuration> {
  if (!isAuthConfigured()) {
    return Promise.reject(new Error('ShyID 登录未配置'));
  }
  const key = `${getShyidIssuer()}|${process.env.OIDC_CLIENT_ID}|${isInsecureOidcAllowed() ? 'insecure' : 'secure'}`;
  if (cachedConfig && cachedConfig.key === key) return cachedConfig.promise;

  let promise: Promise<client.Configuration>;
  promise = discoveryConfig().catch((err) => {
    if (cachedConfig?.promise === promise) cachedConfig = undefined;
    throw err;
  });
  cachedConfig = { key, promise };
  return promise;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

export interface StartLoginResult {
  /** 浏览器需要跳转的 ShyID 授权地址 */
  url: string;
  state: string;
}

/** 生成本次登录的一次性 state / nonce / PKCE，并构造授权跳转地址 */
export async function startOidcLogin(redirectUri: string): Promise<StartLoginResult> {
  const config = await getOidcConfig();
  const state = client.randomState();
  const nonce = client.randomNonce();
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);

  saveOidcFlow({ state, nonce, codeVerifier, redirectUri, createdAt: Date.now() });

  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: getOidcScopes(),
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return { url: url.href, state };
}

export interface CompletedLogin {
  user: AuthUser;
  tokens: AuthTokens;
}

/** 校验授权回调、换取 Token、调用 UserInfo 并校验 sub 一致 */
export async function completeOidcLogin(currentUrl: URL, flow: OidcFlow): Promise<CompletedLogin> {
  const config = await getOidcConfig();
  // openid-client 会把 currentUrl 去掉查询串后作为 token 请求的 redirect_uri；
  // 反向代理后 req.url 的协议/主机不一定等于对外地址，这里用发起登录时保存的
  // redirectUri 重建回调 URL，保证与授权请求中的 redirect_uri 完全一致。
  const callbackUrl = new URL(flow.redirectUri);
  callbackUrl.search = currentUrl.search;
  const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
    pkceCodeVerifier: flow.codeVerifier,
    expectedState: flow.state,
    expectedNonce: flow.nonce,
    idTokenExpected: true,
  });

  const idClaims = tokens.claims();
  if (!idClaims?.sub) {
    throw new Error('响应中缺少有效的 ID Token / sub');
  }
  const sub = String(idClaims.sub);

  // fetchUserInfo 会校验 UserInfo 的 sub 与 ID Token 一致
  const profile = (await client.fetchUserInfo(config, tokens.access_token, sub)) as Record<string, unknown>;
  const profileSub = asString(profile.sub);
  if (!profileSub || profileSub !== sub) {
    throw new Error('UserInfo 的 sub 与 ID Token 不一致');
  }

  const claims = idClaims as unknown as Record<string, unknown>;
  return {
    user: {
      sub,
      username: asString(profile.preferred_username),
      name: asString(profile.name),
      avatar: asString(profile.picture),
      email: asString(profile.email),
      emailVerified: asBoolean(profile.email_verified),
      appId: asString(claims.app_id),
      role: asString(profile.role),
      identityScope: asString(profile.identity_scope),
    },
    tokens: {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: Date.now() + (tokens.expiresIn() ?? 900) * 1000,
    },
  };
}

/** 刷新 Token：区分永久失败（需要重新登录）与临时失败（网络等） */
export async function refreshOidcTokens(refreshToken: string): Promise<RefreshedTokens> {
  let config: client.Configuration;
  try {
    config = await getOidcConfig();
  } catch {
    throw new SessionRefreshError('OIDC 配置或 Discovery 暂不可用', false);
  }

  try {
    const refreshed = await client.refreshTokenGrant(config, refreshToken);
    const claims = refreshed.claims();
    return {
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token ?? null,
      expiresAt: Date.now() + (refreshed.expiresIn() ?? 900) * 1000,
      sub: claims?.sub != null ? String(claims.sub) : null,
    };
  } catch (err) {
    if (err instanceof client.ResponseBodyError) {
      const permanent = ['invalid_grant', 'invalid_token', 'invalid_client', 'unauthorized_client'].includes(err.error);
      throw new SessionRefreshError(err.error_description || err.error, permanent);
    }
    throw new SessionRefreshError('刷新 Token 失败', false);
  }
}

/** 登出时尽量撤销 Refresh Token 与 Access Token；失败不影响本地会话销毁 */
export async function revokeOidcTokens(tokens: Pick<AuthTokens, 'accessToken' | 'refreshToken'>): Promise<void> {
  if (!isAuthConfigured()) return;
  let config: client.Configuration;
  try {
    config = await getOidcConfig();
  } catch {
    return;
  }

  const revocations: Promise<unknown>[] = [];
  if (tokens.refreshToken) {
    revocations.push(
      client.tokenRevocation(config, tokens.refreshToken, { token_type_hint: 'refresh_token' })
    );
  }
  if (tokens.accessToken) {
    revocations.push(
      client.tokenRevocation(config, tokens.accessToken, { token_type_hint: 'access_token' })
    );
  }

  const results = await Promise.allSettled(revocations);
  for (const result of results) {
    if (result.status === 'rejected') {
      // 只记录事件，不记录 Token 内容
      console.error('撤销 ShyID Token 失败');
    }
  }
}

/** 把 OIDC 错误转换为可展示的简短信息（不包含 Token / 授权码） */
export function describeOidcError(err: unknown): string {
  if (err instanceof client.AuthorizationResponseError) {
    return err.error_description || err.error || '授权服务器返回错误';
  }
  if (err instanceof client.ResponseBodyError) {
    return err.error_description || err.error || 'Token 请求失败';
  }
  if (err instanceof Error && err.message) return err.message;
  return '登录处理失败';
}
