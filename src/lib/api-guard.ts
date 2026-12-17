import { NextResponse } from 'next/server';
import {
  ensureFreshAccessToken,
  getSession,
  getSessionIdFromCookieHeader,
  isAuthConfigured,
} from './auth';
import { refreshOidcTokens } from './oidc';

/**
 * API Route 共享守卫：
 * - 未配置 ShyID 登录返回 503；
 * - 未登录 / 会话失效返回 401；
 * - 已登录时按需刷新 Access Token（永久性刷新失败会销毁会话并返回 401）。
 */
export async function guardRequest(req: Request): Promise<NextResponse | null> {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: '服务器未配置 ShyID 登录（OIDC_CLIENT_ID / OIDC_CLIENT_SECRET）' },
      { status: 503 }
    );
  }
  const sessionId = getSessionIdFromCookieHeader(req.headers.get('cookie'));
  if (!sessionId || !getSession(sessionId)) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }
  try {
    const session = await ensureFreshAccessToken(sessionId, refreshOidcTokens);
    if (!session) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }
  } catch {
    // 临时性刷新失败（网络等）不清会话；只在会话确实不存在时拒绝
    if (!getSession(sessionId)) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }
  }
  return null;
}

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}
