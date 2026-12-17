import type { MetadataRoute } from 'next';
import { getSiteConfig } from '@/lib/site-config';

// PWA 名称 / 图标 / 主题色来自运行时环境变量
export const dynamic = 'force-dynamic';

export default function manifest(): MetadataRoute.Manifest {
  const config = getSiteConfig();
  return {
    name: `${config.name} - 免费在线视频搜索与观看平台`,
    short_name: config.name,
    description: '免费在线视频搜索与观看平台',
    start_url: '/',
    display: 'standalone',
    background_color: '#111111',
    theme_color: config.themeColor,
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
