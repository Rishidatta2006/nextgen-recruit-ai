import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { Logo } from './Logo';
import { isPublicPortfolioDemoEnabled } from '../lib/demoMode';

const navLinks = [
  { id: 'overview', label: 'Overview', href: '#overview' },
  { id: 'workflow', label: 'Workflow', href: '#workflow' },
  { id: 'portals', label: 'Portals', href: '#portals' },
];

export function Navigation() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeId, setActiveId] = useState<string>('overview');

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const sections = navLinks
      .map((link) => document.getElementById(link.id))
      .filter((el): el is HTMLElement => el !== null);

    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-25% 0px -55% 0px',
        threshold: [0.1, 0.3, 0.6],
      }
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 h-16 transition-colors duration-200 ${
        scrolled || mobileOpen
          ? 'bg-surface/95 backdrop-blur-md border-b border-border'
          : 'bg-bg/80 backdrop-blur-sm border-b border-border/50'
      }`}
    >
      <div className="max-w-7xl mx-auto h-full px-6 flex items-center justify-between gap-6">
        <Link
          to="/"
          onClick={() => setActiveId('overview')}
          className="flex items-center gap-2.5 shrink-0 whitespace-nowrap rounded-md"
        >
          <Logo className="h-8 w-auto shrink-0" />
          <span className="text-[15px] font-bold tracking-tight text-text-main">
            NEXTGEN<span className="text-primary">-RECRUIT</span>
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-7" aria-label="Primary">
          {navLinks.map((item) => {
            const isActive = activeId === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                onClick={() => setActiveId(item.id)}
                aria-current={isActive ? 'true' : undefined}
                className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 rounded-sm ${
                  isActive
                    ? 'text-text-main'
                    : 'text-text-muted hover:text-text-main'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-primary"
                    aria-hidden="true"
                  />
                )}
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <ThemeToggle />
          <Link
            to={isPublicPortfolioDemoEnabled() ? '/__preview' : '/login'}
            className="hidden sm:inline-flex items-center justify-center h-9 px-4 text-sm font-semibold bg-primary text-primary-fg hover:bg-primary-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isPublicPortfolioDemoEnabled() ? 'Interactive Demo' : 'Get started'}
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            className="md:hidden w-9 h-9 rounded-lg border border-border bg-surface text-text-main flex items-center justify-center hover:bg-surface-hover transition-colors"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-surface border-b border-border px-6 py-4 space-y-3">
          <nav className="flex flex-col gap-1" aria-label="Mobile">
            {navLinks.map((item) => {
              const isActive = activeId === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  onClick={() => {
                    setActiveId(item.id);
                    setMobileOpen(false);
                  }}
                  aria-current={isActive ? 'true' : undefined}
                  className={`py-2.5 px-3 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-text-muted hover:text-text-main hover:bg-surface-hover'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
          <div className="pt-3 border-t border-border">
            <Link
              to={isPublicPortfolioDemoEnabled() ? '/__preview' : '/login'}
              onClick={() => setMobileOpen(false)}
              className="w-full flex items-center justify-center h-10 text-sm font-semibold bg-primary text-primary-fg rounded-lg hover:bg-primary-hover transition-colors"
            >
              {isPublicPortfolioDemoEnabled() ? 'Interactive Demo' : 'Get started'}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
