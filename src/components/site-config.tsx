'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { PublicSiteConfig } from '@/lib/site-config';

/**
 * 站点品牌配置 Context：由根布局（服务端）读取环境变量后传入，
 * 供 Header / 首页 / 页脚 / 关于页 / 播放器等客户端组件使用。
 */

const DEFAULT_CONFIG: PublicSiteConfig = {
  name: 'LibreTV',
  logo: '/icons/icon-512.png',
  accentColor: null,
};

const SiteConfigContext = createContext<PublicSiteConfig>(DEFAULT_CONFIG);

export function SiteConfigProvider({
  config,
  children,
}: {
  config: PublicSiteConfig;
  children: ReactNode;
}) {
  return <SiteConfigContext.Provider value={config}>{children}</SiteConfigContext.Provider>;
}

export function useSiteConfig(): PublicSiteConfig {
  return useContext(SiteConfigContext);
}
