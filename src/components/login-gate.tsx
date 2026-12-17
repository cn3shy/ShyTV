import type { SiteConfig } from '@/lib/site-config';

/**
 * 全站登录门禁：未通过 ShyID 登录时展示的整页界面（服务端与客户端共用样式）。
 * 不渲染任何业务页面内容；未配置 ShyID 时展示管理员配置提示。
 */
export function LoginGate({
  siteConfig,
  setupRequired,
  fullPage = false,
}: {
  siteConfig: Pick<SiteConfig, 'name' | 'logo'>;
  setupRequired: boolean;
  /** 服务端根布局渲染时占满整个 body 高度 */
  fullPage?: boolean;
}) {
  return (
    <div
      className={
        'flex flex-col items-center justify-center px-4 ' +
        (fullPage ? 'min-h-screen' : 'fixed inset-0 z-[95] bg-page')
      }
    >
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface-raised p-6 shadow-2xl text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={siteConfig.logo}
          alt={siteConfig.name}
          className="mx-auto mb-3 h-14 w-14 rounded-xl object-cover"
        />
        <h1 className="mb-1 text-lg font-bold brand-gradient">{siteConfig.name}</h1>
        {setupRequired ? (
          <>
            <p className="mb-3 text-sm font-medium text-content">需要配置 ShyID 登录</p>
            <p className="text-sm text-muted leading-relaxed text-left">
              为确保安全，必须在服务端设置{' '}
              <code className="text-accent">OIDC_CLIENT_ID</code>、{' '}
              <code className="text-accent">OIDC_CLIENT_SECRET</code>（可选{' '}
              <code className="text-accent">APP_BASE_URL</code>）后才能使用本服务。
              请联系管理员在部署配置中添加这些变量后重启服务。
            </p>
          </>
        ) : (
          <>
            <p className="mb-4 text-sm text-muted">请先使用 ShyID 登录后继续访问</p>
            <a href="/api/auth/login" className="btn-primary w-full inline-flex items-center justify-center">
              使用 ShyID 登录
            </a>
            <p className="mt-3 text-xs text-faint">
              将跳转到 ShyID 完成登录，本服务不会接触你的 ShyID 密码
            </p>
          </>
        )}
      </div>
    </div>
  );
}
