'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, onUnauthorized, STATUS_QUERY_KEY } from '@/lib/client-api';
import type { AuthUserProfile } from '@/lib/types';
import { useToast } from './toast';
import { useSiteConfig } from './site-config';
import { LoginGate } from './login-gate';

/**
 * 认证上下文：
 * - 服务端根布局已完成首道登录门禁（未登录不会渲染应用页面）；
 * - 客户端在会话过期 / 接口返回 401 / 退出登录时卸载页面内容，显示不可关闭的全屏 ShyID 登录界面；
 * - 任何 API 返回 401/503 时由客户端 API 层统一触发事件，不再散落检查。
 */

interface AuthContextValue {
  checked: boolean;
  verified: boolean;
  /** 当前登录的 ShyID 用户展示信息；未登录时为 null */
  user: AuthUserProfile | null;
  /** 服务器未配置 ShyID 登录，需要管理员配置环境变量 */
  setupRequired: boolean;
  /** /api/status 返回的应用版本（构建时从 package.json 注入） */
  version: string | null;
  openLogin: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  checked: false,
  verified: false,
  user: null,
  setupRequired: false,
  version: null,
  openLogin: () => {},
  logout: async () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

export function AuthProvider({
  children,
  initialVerified = false,
}: {
  children: ReactNode;
  initialVerified?: boolean;
}) {
  const [checked, setChecked] = useState(initialVerified);
  const [verified, setVerified] = useState(initialVerified);
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const siteConfig = useSiteConfig();

  // 与 Providers 共用同一 query key 与缓存，避免 /api/status 被请求两次
  useEffect(() => {
    let cancelled = false;
    queryClient
      .fetchQuery({ queryKey: STATUS_QUERY_KEY, queryFn: () => api.status() })
      .then((s) => {
        if (cancelled) return;
        setVerified(s.verified);
        setUser(s.user ?? null);
        setSetupRequired(!s.authConfigured);
        setVersion(s.version);
        setChecked(true);
      })
      .catch(() => {
        if (!cancelled) setChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [queryClient]);

  useEffect(
    () =>
      onUnauthorized((event) => {
        const setup = (event as CustomEvent).detail === 'setup';
        setSetupRequired(setup);
        setVerified(false);
        setUser(null);
      }),
    []
  );

  const openLogin = useCallback(() => setVerified(false), []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setVerified(false);
      setUser(null);
      toast('已退出登录', 'info');
      queryClient.clear();
    }
  }, [toast, queryClient]);

  return (
    <AuthContext.Provider value={{ checked, verified, user, setupRequired, version, openLogin, logout }}>
      {verified ? (
        children
      ) : (
        <LoginGate siteConfig={siteConfig} setupRequired={setupRequired} fullPage />
      )}
    </AuthContext.Provider>
  );
}
