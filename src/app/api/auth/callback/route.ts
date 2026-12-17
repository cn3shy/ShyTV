import { NextResponse } from 'next/server';
import {
  OIDC_STATE_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  isAuthConfigured,
  isSecureRequest,
  readCookie,
  resolveBaseUrl,
  safeEqual,
  takeOidcFlow,
} from '@/lib/auth';
import { completeOidcLogin, describeOidcError } from '@/lib/oidc';

export const runtime = 'nodejs';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string;
  });
}

function clearStateCookie(res: NextResponse, req: Request): void {
  res.cookies.set(OIDC_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: 0,
    path: '/api/auth',
  });
}

function errorPage(req: Request, message: string, status: number): NextResponse {
  const safe = escapeHtml(message);
  const res = new NextResponse(
    `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>登录失败</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.7;">
  <h1 style="font-size: 1.25rem;">ShyID 登录失败</h1>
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
  clearStateCookie(res, req);
  return res;
}

/** ShyID 授权回调：校验 state、换取 Token、获取用户资料并建立本地会话 */
export async function GET(req: Request) {
  if (!isAuthConfigured()) {
    return errorPage(req, '服务器未配置 ShyID 登录，请联系管理员。', 503);
  }

  let currentUrl: URL;
  try {
    currentUrl = new URL(req.url);
  } catch {
    return errorPage(req, '回调地址格式错误。', 400);
  }

  const state = currentUrl.searchParams.get('state');
  const stateCookie = readCookie(req.headers.get('cookie'), OIDC_STATE_COOKIE);

  // state 既要与浏览器绑定的 Cookie 一致，也要能在服务端找到未过期的登录流程
  if (!state || !stateCookie || !safeEqual(state, stateCookie)) {
    return errorPage(req, '登录请求已过期，或 state 校验失败，请重新登录。', 400);
  }
  const flow = takeOidcFlow(state);
  if (!flow) {
    return errorPage(req, '登录请求已过期或已使用，请重新登录。', 400);
  }

  const oauthError = currentUrl.searchParams.get('error');
  if (oauthError) {
    const description = currentUrl.searchParams.get('error_description');
    return errorPage(req, `授权未通过：${description || oauthError}`, 400);
  }
  if (!currentUrl.searchParams.get('code')) {
    return errorPage(req, '缺少授权码，请重新登录。', 400);
  }

  try {
    const { user, tokens } = await completeOidcLogin(currentUrl, flow);
    const session = createSession({ user, tokens });

    const res = NextResponse.redirect(new URL('/', `${resolveBaseUrl(req)}/`));
    res.headers.set('cache-control', 'no-store');
    res.cookies.set(SESSION_COOKIE, session.id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecureRequest(req),
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
      path: '/',
    });
    clearStateCookie(res, req);
    return res;
  } catch (err) {
    console.error('ShyID 登录回调处理失败：', describeOidcError(err));
    return errorPage(req, `登录处理失败，请稍后重试。（${describeOidcError(err)}）`, 500);
  }
}
