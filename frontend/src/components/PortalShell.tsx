import React, { useState, useEffect, useRef } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  Menu,
  X,
  LucideIcon,
} from 'lucide-react';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';
import { NotificationBell } from './NotificationBell';
import { ParticleBackground } from './ParticleBackground';

export interface PortalNavItem {
  label: string;
  path: string;
  icon: LucideIcon;
}

interface PortalShellProps {
  portalName: string;
  userLabel: string;
  userInitials: string;
  homePath: string;
  navItems: PortalNavItem[];
  headerTitle?: string;
  activePathOverride?: string;
  banner?: React.ReactNode;
  onSignOut?: () => void;
  children: React.ReactNode;
}

export function PortalShell({
  portalName,
  userLabel,
  userInitials,
  homePath,
  navItems,
  headerTitle,
  activePathOverride,
  banner,
  onSignOut,
  children,
}: PortalShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpenForPath, setMobileOpenForPath] = useState<string | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const mobileDrawerRef = useRef<HTMLElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileCloseButtonRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpenRef = useRef(false);

  const mobileOpen = mobileOpenForPath === location.pathname;
  const setMobileOpen = (open: boolean) =>
    setMobileOpenForPath(open ? location.pathname : null);

  useEffect(() => {
    if (!mobileOpen) {
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        mobileMenuButtonRef.current?.focus();
      }
      return;
    }
    wasMobileOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      mobileCloseButtonRef.current?.focus();
    }, 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileOpenForPath(null);
        return;
      }
      if (e.key === 'Tab' && mobileDrawerRef.current) {
        const focusable = Array.from(
          mobileDrawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const currentNav =
    navItems.find(
      (item) =>
        location.pathname === item.path ||
        location.pathname.startsWith(`${item.path}/`)
    ) || navItems[0];

  return (
    <div className="min-h-screen bg-bg text-text-main flex relative">
      <ParticleBackground />
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen bg-surface border-r border-border transition-[width] duration-200 z-30 ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        <div
          className={`h-16 border-b border-border flex items-center shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <Link
            to={homePath}
            className="flex items-center gap-2.5 min-w-0 overflow-hidden"
            title="NEXTGEN-RECRUIT"
          >
            <Logo className="h-7 w-auto shrink-0" />
            {!collapsed && (
              <span className="text-sm font-bold tracking-tight text-text-main whitespace-nowrap truncate">
                NEXTGEN<span className="text-primary">-RECRUIT</span>
              </span>
            )}
          </Link>
        </div>

        <nav
          className="flex-1 overflow-y-auto py-4 px-3 space-y-1"
          aria-label={`${portalName} navigation`}
        >
          {!collapsed && (
            <div className="px-3 pb-2 text-xs font-medium text-text-muted">
              {portalName}
            </div>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    collapsed ? 'justify-center p-2.5' : 'px-3 py-2'
                  } ${
                    isActive || activePathOverride === item.path
                      ? 'bg-primary/10 text-primary'
                      : 'text-text-muted hover:text-text-main hover:bg-surface-hover'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border space-y-1 shrink-0">
          <button
            type="button"
            onClick={() => (onSignOut ? onSignOut() : navigate('/login'))}
            title={collapsed ? 'Sign out' : undefined}
            className={`w-full flex items-center gap-3 rounded-lg text-sm font-medium text-text-muted hover:text-danger hover:bg-danger/10 transition-colors cursor-pointer whitespace-nowrap ${
              collapsed ? 'justify-center p-2.5' : 'px-3 py-2'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`w-full flex items-center gap-3 rounded-lg text-sm font-medium text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap ${
              collapsed ? 'justify-center p-2.5' : 'px-3 py-2'
            }`}
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={`${portalName} navigation menu`}
            className="relative w-[264px] max-w-[85vw] bg-surface border-r border-border h-full flex flex-col z-10"
          >
            <div className="h-16 px-4 border-b border-border flex items-center justify-between">
              <Link to={homePath} className="flex items-center gap-2.5 min-w-0">
                <Logo className="h-7 w-auto shrink-0" />
                <span className="text-sm font-bold tracking-tight text-text-main whitespace-nowrap truncate">
                  NEXTGEN<span className="text-primary">-RECRUIT</span>
                </span>
              </Link>
              <button
                ref={mobileCloseButtonRef}
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="w-8 h-8 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav
              className="flex-1 overflow-y-auto py-4 px-3 space-y-1"
              aria-label={`${portalName} mobile navigation`}
            >
              <div className="px-3 pb-2 text-xs font-medium text-text-muted">
                {portalName}
              </div>
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        isActive || activePathOverride === item.path
                          ? 'bg-primary/10 text-primary'
                          : 'text-text-muted hover:text-text-main hover:bg-surface-hover'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-border">
              <button
                type="button"
                onClick={() => (onSignOut ? onSignOut() : navigate('/login'))}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-text-muted hover:text-danger hover:bg-danger/10 transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        <header className="sticky top-0 z-20 h-16 bg-surface/95 backdrop-blur-sm border-b border-border px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={mobileMenuButtonRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="lg:hidden w-9 h-9 rounded-lg border border-border bg-surface text-text-main flex items-center justify-center hover:bg-surface-hover shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-text-main truncate">
                {headerTitle || currentNav?.label || portalName}
              </div>
              <div className="text-xs text-text-muted truncate hidden sm:block">
                {portalName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <NotificationBell />
            <ThemeToggle />
            <div className="h-6 w-px bg-border hidden sm:block" aria-hidden="true" />
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-surface-subtle border border-border text-xs font-semibold text-text-main flex items-center justify-center shrink-0">
                {userInitials}
              </div>
              <span className="hidden sm:block text-sm font-medium text-text-main whitespace-nowrap">
                {userLabel}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {banner}
          {children}
        </main>
      </div>
    </div>
  );
}
