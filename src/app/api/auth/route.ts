import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE,
  getSessionIdFromCookieHeader,
  isAuthConfigured,
  isSecureRequest,
  sessionFromCookieHeader,
  takeSession,
} from '@/lib/auth';
import { revokeOidcTokens } from '@/lib/oidc';

export const runtime = 'nodejs';

/** GET：查询当前会话状态 */
export async function GET(req: Request) {
  const configured = isAuthConfigured();
  const verified = configured && sessionFromCookieHeader(req.headers.get('cookie'));
  return NextResponse.json({ success: true, configured, verified });
}

/** DELETE：登出（先尽量撤销 ShyID Token，再销毁本地会话并清除 Cookie） */
export async function DELETE(req: Request) {
  const sessionId = getSessionIdFromCookieHeader(req.headers.get('cookie'));
  const session = takeSession(sessionId);
  if (session) {
    try {
      await revokeOidcTokens(session.tokens);
    } catch {
      // 撤销失败也必须清理本地会话
    }
  }
  const res = NextResponse.json({ success: true });
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: 0,
    path: '/',
  });
  return res;
}
