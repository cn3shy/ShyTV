import { NextResponse } from 'next/server';
import {
  OIDC_FLOW_TTL_MS,
  OIDC_STATE_COOKIE,
  isAuthConfigured,
  isSecureRequest,
  resolveBaseUrl,
} from '@/lib/auth';
import { describeOidcError, startOidcLogin } from '@/lib/oidc';

export const runtime = 'nodejs';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string;
  });
}

function errorPage(message: string, status: number): NextResponse {
  const safe = escapeHtml(message);
  return new NextResponse(
    `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>登录失败</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.7;">
  <h1 style="font-size: 1.25rem;">无法发起 ShyID 登录</h1>
  <p>${safe}</p>
  <p><a href="/">返回首页重试</a></p>
</body>
</html>`,
    {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      },
    }
  );
}

/** 发起 ShyID 登录：生成 state / nonce / PKCE 并 302 跳转到授权端点 */
export async function GET(req: Request) {
  if (!isAuthConfigured()) {
    return errorPage('服务器未配置 ShyID 登录（OIDC_CLIENT_ID / OIDC_CLIENT_SECRET），请联系管理员。', 503);
  }

  const baseUrl = resolveBaseUrl(req);
  const redirectUri = `${baseUrl}/api/auth/callback`;

  try {
    const { url, state } = await startOidcLogin(redirectUri);
    const res = NextResponse.redirect(url);
    res.headers.set('cache-control', 'no-store');
    res.cookies.set(OIDC_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      maxAge: Math.floor(OIDC_FLOW_TTL_MS / 1000),
      path: '/api/auth',
    });
    return res;
  } catch (err) {
    console.error('发起 ShyID 登录失败：', describeOidcError(err));
    return errorPage(`连接 ShyID 失败：${describeOidcError(err)}`, 502);
  }
}
