import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive,
  Clock,
  FileText,
  Film,
  Home,
  Image as ImageIcon,
  Lock,
  Menu,
  Music,
  Settings,
  X,
} from 'lucide-react';
import { RouteId } from '../types/conversion';
import {
  ARCHIVE_CONVERSION_PAGES,
  IMAGE_CONVERSION_PAGES,
  PDF_CONVERSION_PAGES,
  getCanonicalPathForRoute,
} from '../data/seoRoutes';
import { EASE_OUT_EXPO, PAGE_TRANSITION, SPRING_CONTROL } from '../utils/motion';
import { ConvertlyLogoMark } from '../components/ConvertlyLogoMark';

interface NavItem {
  id: RouteId;
  label: string;
  href: string;
  icon: React.FC<{ size?: number; strokeWidth?: number; className?: string }>;
  comingSoon?: boolean;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'home', label: 'Home', href: '/', icon: Home },
  { id: 'images', label: 'Image Converter', href: '/images', icon: ImageIcon },
  { id: 'pdf', label: 'PDF Tools', href: '/pdf', icon: FileText },
  { id: 'archives', label: 'Archive Tools', href: '/archives', icon: Archive },
];

const UPCOMING_NAV: NavItem[] = [
  { id: 'documents', label: 'Document Converter', href: '/documents', icon: FileText, comingSoon: true },
  { id: 'audio', label: 'Audio Converter', href: '/audio', icon: Music, comingSoon: true },
  { id: 'video', label: 'Video Converter', href: '/video', icon: Film, comingSoon: true },
];

const SECONDARY_NAV: NavItem[] = [
  { id: 'history', label: 'Conversion History', href: '/history', icon: Clock },
  { id: 'settings', label: 'Settings', href: '/settings', icon: Settings },
  { id: 'privacy', label: 'Privacy Policy', href: '/privacy-policy', icon: Lock },
];

const ROUTE_TITLES: Record<RouteId, string> = {
  home: 'Home',
  images: 'Image Converter',
  pdf: 'PDF Tools',
  documents: 'Document Converter',
  audio: 'Audio Converter',
  video: 'Video Converter',
  archives: 'Archive Tools',
  history: 'Conversion History',
  settings: 'Settings',
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
  'not-found': 'Page Not Found',
};

interface AppLayoutProps {
  activeRoute: RouteId;
  activePath: string;
  headerTitle?: string;
  onNavigate: (route: RouteId) => void;
  onNavigatePath: (path: string) => void;
  historyCount: number;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  activeRoute,
  activePath,
  headerTitle,
  onNavigate,
  onNavigatePath,
  historyCount,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    path: string,
    closeDrawer = false
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigatePath(path);
    if (closeDrawer) setMobileOpen(false);
  };

  const renderNavItem = (item: NavItem, scope: 'desktop' | 'mobile') => {
    const Icon = item.icon;
    const active = activeRoute === item.id;
    return (
      <a
        key={item.id}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onNavigate(item.id);
          setMobileOpen(false);
        }}
        className={[
          'relative w-full flex items-center justify-between gap-2 px-3 rounded-[9px] text-[13px] transition-colors duration-150 whitespace-nowrap',
          scope === 'mobile' ? 'min-h-[44px]' : 'py-[7.5px]',
          active
            ? 'text-[#111113] font-semibold'
            : item.comingSoon
            ? 'text-[#7C7C85] hover:text-[#111113] hover:bg-black/[0.03] font-medium'
            : 'text-[#44444C] hover:text-[#111113] hover:bg-black/[0.035] font-medium',
        ].join(' ')}
      >
        {active && (
          <motion.span
            layoutId={`sidebar-active-pill-${scope}`}
            transition={SPRING_CONTROL}
            className="absolute inset-0 rounded-[9px] bg-white shadow-[0_1px_3px_rgba(17,17,19,0.06),0_0_0_0.5px_rgba(17,17,19,0.07)]"
            aria-hidden="true"
          />
        )}

        <span className="relative z-10 flex items-center gap-2.5 min-w-0">
          <Icon
            size={15.5}
            strokeWidth={active ? 2.1 : 1.7}
            className={`shrink-0 transition-colors ${
              active
                ? 'text-[#0057FF]'
                : item.comingSoon
                ? 'text-[#A0A0A8]'
                : 'text-[#6A6A73]'
            }`}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {item.comingSoon && (
          <span className="relative z-10 text-[10.5px] font-medium text-[#8E8E97] shrink-0">
            Soon
          </span>
        )}
        {item.id === 'history' && historyCount > 0 && (
          <span className="relative z-10 font-mono text-[11px] font-medium text-[#7C7C85] tabular-nums shrink-0">
            {historyCount}
          </span>
        )}
      </a>
    );
  };

  const renderSidebarContent = (scope: 'desktop' | 'mobile') => (
    <div className="flex flex-col h-full bg-[#F3F2EF] border-r border-black/[0.065]">
      {/* Brand Lockup */}
      <div className="h-[58px] px-4 flex items-center justify-between shrink-0">
        <a
          href="/"
          onClick={(e) => handleLinkClick(e, '/', true)}
          className="flex items-center gap-2.5 text-left group whitespace-nowrap shrink-0 press-scale"
        >
          <ConvertlyLogoMark
            size={28}
            mode="idle"
            className="group-hover:bg-[#0057FF]"
          />
          <span className="text-[13.5px] font-bold tracking-[0.065em] text-[#111113]">
            CONVERTLY
          </span>
        </a>

        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[9px] text-[#5B5B63] hover:text-[#111113] hover:bg-black/5"
        >
          <X size={18} />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-6" aria-label="Main navigation">
        <div className="space-y-0.5">
          <p className="px-3 pb-1.5 text-[10.5px] font-semibold tracking-[0.06em] uppercase text-[#76767F]">
            Workspace
          </p>
          {PRIMARY_NAV.map((item) => renderNavItem(item, scope))}
        </div>

        <div className="space-y-0.5">
          <p className="px-3 pb-1.5 text-[10.5px] font-semibold tracking-[0.06em] uppercase text-[#76767F]">
            Upcoming
          </p>
          {UPCOMING_NAV.map((item) => renderNavItem(item, scope))}
        </div>

        <div className="space-y-0.5 pt-4 border-t border-black/[0.06]">
          <p className="px-3 pb-1.5 text-[10.5px] font-semibold tracking-[0.06em] uppercase text-[#76767F]">
            Library
          </p>
          {SECONDARY_NAV.map((item) => renderNavItem(item, scope))}
        </div>
      </nav>

      {/* Quiet tagline footer */}
      <div className="px-5 py-4 border-t border-black/[0.06] shrink-0">
        <p className="text-[11.5px] font-medium tracking-[-0.005em] text-[#6B6B74]">
          Your files. Any format.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] text-[#111113] overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:px-4 focus:py-2 focus:rounded-[9px] focus:bg-[#0057FF] focus:text-white focus:text-[13px] focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen">
        {renderSidebarContent('desktop')}
      </aside>

      {/* Mobile spring-animated slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div
            className="fixed inset-0 z-40 lg:hidden flex"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              className="fixed inset-0 bg-[#111113]/28 backdrop-blur-[3px]"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
              className="relative z-50 w-[274px] max-w-[84vw] h-full shadow-2xl"
            >
              {renderSidebarContent('mobile')}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-[56px] bg-[#FAF9F7]/88 backdrop-blur-xl border-b border-black/[0.06] px-4 sm:px-8 lg:px-10 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center -ml-2 rounded-[9px] text-[#111113] hover:bg-black/5 transition-colors shrink-0"
            >
              <Menu size={19} />
            </button>

            <div className="flex items-center gap-2 text-[13px] min-w-0">
              <a
                href="/"
                onClick={(e) => handleLinkClick(e, '/')}
                className="text-[#76767F] hover:text-[#111113] transition-colors whitespace-nowrap shrink-0 hidden sm:inline font-medium"
              >
                CONVERTLY
              </a>
              <span className="text-black/18 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[#111113] tracking-[-0.01em] truncate">
                {headerTitle || ROUTE_TITLES[activeRoute]}
              </span>
            </div>
          </div>

          <a
            href={getCanonicalPathForRoute('privacy')}
            onClick={(e) => handleLinkClick(e, '/privacy-policy')}
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#5B5B63] hover:text-[#111113] transition-colors whitespace-nowrap shrink-0 px-2.5 py-2 -mr-2 rounded-[9px] hover:bg-black/[0.035] min-h-[40px]"
          >
            <Lock size={13} strokeWidth={1.85} className="text-[#0057FF]" />
            <span>Private & local</span>
          </a>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 px-4 sm:px-8 lg:px-12 py-5 sm:py-10 lg:py-12 focus:outline-none"
        >
          <div className="max-w-[1080px] mx-auto w-full">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activePath}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={PAGE_TRANSITION}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Clean SEO & Legal Footer Directory */}
        <footer className="border-t border-black/[0.06] px-4 sm:px-8 lg:px-12 py-10 mt-auto shrink-0 bg-[#F7F6F3]/60">
          <div className="max-w-[1080px] mx-auto w-full space-y-8">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 text-[12.5px]">
              <div className="space-y-2.5">
                <p className="font-semibold text-[#111113] tracking-[-0.01em]">
                  Image converters
                </p>
                <ul className="space-y-1.5 text-[#5B5B63]">
                  {IMAGE_CONVERSION_PAGES.slice(0, 6).map((p) => (
                    <li key={p.slug}>
                      <a
                        href={p.slug}
                        onClick={(e) => handleLinkClick(e, p.slug)}
                        className="hover:text-[#111113] transition-colors inline-block py-0.5"
                      >
                        {p.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2.5">
                <p className="font-semibold text-[#111113] tracking-[-0.01em]">
                  More image tools
                </p>
                <ul className="space-y-1.5 text-[#5B5B63]">
                  {IMAGE_CONVERSION_PAGES.slice(6).map((p) => (
                    <li key={p.slug}>
                      <a
                        href={p.slug}
                        onClick={(e) => handleLinkClick(e, p.slug)}
                        className="hover:text-[#111113] transition-colors inline-block py-0.5"
                      >
                        {p.label}
                      </a>
                    </li>
                  ))}
                  <li>
                    <a
                      href="/images"
                      onClick={(e) => handleLinkClick(e, '/images')}
                      className="text-[#0057FF] hover:text-[#0046D5] font-medium transition-colors inline-block py-0.5"
                    >
                      All image formats →
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <p className="font-semibold text-[#111113] tracking-[-0.01em]">
                  PDF tools
                </p>
                <ul className="space-y-1.5 text-[#5B5B63]">
                  {PDF_CONVERSION_PAGES.map((p) => (
                    <li key={p.slug}>
                      <a
                        href={p.slug}
                        onClick={(e) => handleLinkClick(e, p.slug)}
                        className="hover:text-[#111113] transition-colors inline-block py-0.5"
                      >
                        {p.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2.5">
                <p className="font-semibold text-[#111113] tracking-[-0.01em]">
                  Archives & legal
                </p>
                <ul className="space-y-1.5 text-[#5B5B63]">
                  {ARCHIVE_CONVERSION_PAGES.map((p) => (
                    <li key={p.slug}>
                      <a
                        href={p.slug}
                        onClick={(e) => handleLinkClick(e, p.slug)}
                        className="hover:text-[#111113] transition-colors inline-block py-0.5"
                      >
                        {p.label}
                      </a>
                    </li>
                  ))}
                  <li>
                    <a
                      href="/privacy-policy"
                      onClick={(e) => handleLinkClick(e, '/privacy-policy')}
                      className="hover:text-[#111113] transition-colors inline-block py-0.5"
                    >
                      Privacy Policy
                    </a>
                  </li>
                  <li>
                    <a
                      href="/terms-of-service"
                      onClick={(e) => handleLinkClick(e, '/terms-of-service')}
                      className="hover:text-[#111113] transition-colors inline-block py-0.5"
                    >
                      Terms of Service
                    </a>
                  </li>
                </ul>
              </div>
            </div>

            <div className="pt-5 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12px] text-[#6B6B74]">
              <p>
                <span className="font-semibold tracking-[0.04em] text-[#111113]">CONVERTLY</span>
                <span className="mx-2 text-black/20" aria-hidden="true">·</span>
                <span>Your files. Any format. Processed locally in your browser.</span>
              </p>
              <a
                href="/sitemap.xml"
                className="hover:text-[#111113] transition-colors whitespace-nowrap"
              >
                Sitemap
              </a>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
