import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { Providers } from '@/components/providers';
import { SiteConfigProvider } from '@/components/site-config';
import { LoginGate } from '@/components/login-gate';
import { sessionFromCookieHeader, isAuthConfigured } from '@/lib/auth';
import { getSiteConfig, toPublicSiteConfig } from '@/lib/site-config';

// 站点配置（站点名/Logo/主题）来自运行时环境变量，根布局按请求动态渲染
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const config = getSiteConfig();
  return {
    title: {
      default: `${config.name} - 免费在线视频搜索与观看平台`,
      template: `%s - ${config.name}`,
    },
    description: `${config.name} 是一个免费的在线视频搜索平台，无广告、安全，提供来自多个视频源的内容搜索与观看服务，无需注册即可使用。`,
    manifest: '/manifest.webmanifest',
    // 图标与门户站（LibreTV-portal）同一套：同一张 artwork 导出的多尺寸 + 根目录 favicon.ico 兜底。
    // 只声明单张 512 时，抓取端只能拿大图缩放，小尺寸下易糊、看起来「没填满」。
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: '48x48' },
        { url: '/icons/icon-96.png', sizes: '96x96', type: 'image/png' },
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const config = getSiteConfig();
  return {
    themeColor: config.themeColor,
    width: 'device-width',
    initialScale: 1,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const siteConfig = getSiteConfig();
  const authConfigured = isAuthConfigured();
  let verified = false;
  if (authConfigured) {
    const cookieStore = await cookies();
    verified = sessionFromCookieHeader(cookieStore.toString());
  }

  const themeScript =
    "(function(){try{var t=localStorage.getItem('libretv-theme')||'dark';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})()";

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* 首屏前同步主题，避免亮暗闪烁 */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {siteConfig.themeCss && (
          <style id="site-theme-overrides" dangerouslySetInnerHTML={{ __html: siteConfig.themeCss }} />
        )}
      </head>
      <body>
        {verified ? (
          <SiteConfigProvider config={toPublicSiteConfig(siteConfig)}>
            <Providers initialVerified>{children}</Providers>
          </SiteConfigProvider>
        ) : (
          <LoginGate siteConfig={siteConfig} setupRequired={!authConfigured} fullPage />
        )}
      </body>
    </html>
  );
}
