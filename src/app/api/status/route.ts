import { NextResponse } from 'next/server';
import { getSession, getSessionIdFromCookieHeader, isAuthConfigured } from '@/lib/auth';
import { getEnvSources } from '@/lib/env-sources';
import { getEnvLiveSources } from '@/lib/env-live-sources';
import { getEnvSubscriptions } from '@/lib/env-subscriptions';
import { getEnvRecommendSource, isRecommendDisabled } from '@/lib/env-recommend-source';
import { getEnvImageMode } from '@/lib/env-image-mode';

export const runtime = 'nodejs';

/** 站点状态：客户端据此判断登录状态 / 显示用户信息；未登录时不下发任何预置数据 */
export async function GET(req: Request) {
  const authConfigured = isAuthConfigured();
  const session = authConfigured
    ? getSession(getSessionIdFromCookieHeader(req.headers.get('cookie')))
    : null;
  const verified = session !== null;
  const user = session
    ? {
        sub: session.user.sub,
        name: session.user.name,
        username: session.user.username,
        avatar: session.user.avatar,
        email: session.user.email,
      }
    : null;
  return NextResponse.json({
    authConfigured,
    verified,
    user,
    // 构建时由 next.config.ts 从 package.json 注入
    version: process.env.APP_VERSION || 'dev',
    // 未登录时不下发部署者预置配置（登录后才可见）
    defaultSources: verified ? getEnvSources() : [],
    defaultLiveSources: verified ? getEnvLiveSources() : [],
    defaultSubscriptions: verified ? getEnvSubscriptions() : [],
    defaultRecommendSource: verified ? (getEnvRecommendSource() ?? null) : null,
    defaultImageMode: verified ? (getEnvImageMode() ?? null) : null,
    recommendDisabled: verified ? isRecommendDisabled() : false,
  });
}
