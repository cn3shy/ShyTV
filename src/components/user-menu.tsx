'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { AuthUserProfile } from '@/lib/types';
import { useAuth } from './auth';
import { Icon } from './icon';

/**
 * 右上角 ShyID 用户菜单：头像 + 昵称，展开显示用户资料与退出登录。
 * 未登录或服务器未配置 ShyID 登录时不渲染。
 */
export function UserMenu() {
  const { verified, user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!verified || !user) return null;

  const displayName = user.name || user.username || user.sub;
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      setOpen(false);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="账号菜单"
        title={displayName}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex items-center gap-1.5 rounded-md p-1 sm:px-2 sm:py-1 text-muted hover:text-content hover:bg-hover transition-colors',
          open && 'bg-hover text-content'
        )}
      >
        <Avatar user={user} size="sm" />
        <span className="hidden md:block max-w-[7rem] truncate text-sm">{displayName}</span>
        <Icon
          name="chevronDown"
          className={cn(
            'hidden sm:block w-3.5 h-3.5 shrink-0 text-faint transition-transform duration-200',
            open && 'rotate-180 text-accent'
          )}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="账号菜单"
          className="absolute right-0 top-full z-50 mt-1.5 w-60 overflow-hidden rounded-xl border border-line bg-surface-raised shadow-xl animate-fade-in"
        >
          <div className="flex items-center gap-3 px-3 py-3">
            <Avatar user={user} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-content" title={displayName}>
                {displayName}
              </p>
              {user.username && (
                <p className="truncate text-xs text-muted" title={user.username}>
                  @{user.username}
                </p>
              )}
              {user.email && (
                <p className="truncate text-xs text-faint" title={user.email}>
                  {user.email}
                </p>
              )}
            </div>
          </div>
          <div className="border-t border-line p-1">
            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              disabled={loggingOut}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-danger hover:bg-danger/10 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Icon name="logout" className="w-4 h-4 shrink-0" />
              <span>{loggingOut ? '正在退出...' : '退出登录'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Avatar({ user, size }: { user: AuthUserProfile; size: 'sm' | 'lg' }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [user.avatar]);

  const dimension = size === 'sm' ? 'w-7 h-7 text-xs' : 'w-10 h-10 text-sm';
  const label = user.name || user.username || user.sub || '?';
  const initial = Array.from(label.trim())[0]?.toUpperCase() ?? '?';

  if (user.avatar && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.avatar}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn(dimension, 'shrink-0 rounded-full object-cover bg-hover ring-1 ring-line')}
      />
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        dimension,
        'flex shrink-0 items-center justify-center rounded-full bg-accent/15 font-medium text-accent ring-1 ring-line select-none'
      )}
    >
      {initial}
    </span>
  );
}
