/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { AppLayout } from './layouts/AppLayout';
import { HomePage } from './pages/HomePage';
import { ToastContainer } from './components/ToastContainer';
import { ConvertlyLogoMark } from './components/ConvertlyLogoMark';
import {
  FileRecognitionEvent,
  FileRecognitionOverlay,
} from './components/FileRecognitionOverlay';
import { useToast } from './hooks/useToast';
import { usePreferences } from './hooks/usePreferences';
import { useConversionHistory } from './hooks/useConversionHistory';
import { useSeoMeta } from './hooks/useSeoMeta';
import {
  getCanonicalPathForRoute,
  normalizePathname,
  resolvePathname,
} from './data/seoRoutes';
import { createId } from './utils/fileUtils';
import { RouteId, RouteLaunchIntent } from './types/conversion';

// Lazy-load heavy converter workspaces so pdf.js, pdf-lib, UTIF, gifenc, and JSZip load only when needed
const ImageConverterPage = lazy(() =>
  import('./pages/ImageConverterPage').then((m) => ({ default: m.ImageConverterPage }))
);
const PdfToolsPage = lazy(() =>
  import('./pages/PdfToolsPage').then((m) => ({ default: m.PdfToolsPage }))
);
const ArchiveToolsPage = lazy(() =>
  import('./pages/ArchiveToolsPage').then((m) => ({ default: m.ArchiveToolsPage }))
);
const FileInspectorPage = lazy(() =>
  import('./pages/FileInspectorPage').then((m) => ({ default: m.FileInspectorPage }))
);
const ConversionLandingPage = lazy(() =>
  import('./pages/ConversionLandingPage').then((m) => ({ default: m.ConversionLandingPage }))
);
const DocumentConverterPage = lazy(() =>
  import('./components/converters/documents/DocumentConverterPage').then((m) => ({
    default: m.DocumentConverterPage,
  }))
);
const AudioConverterPage = lazy(() =>
  import('./components/converters/audio/AudioConverterPage').then((m) => ({
    default: m.AudioConverterPage,
  }))
);
const VideoConverterPage = lazy(() =>
  import('./components/converters/video/VideoConverterPage').then((m) => ({
    default: m.VideoConverterPage,
  }))
);
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const PrivacyPage = lazy(() =>
  import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage }))
);
const TermsPage = lazy(() =>
  import('./pages/TermsPage').then((m) => ({ default: m.TermsPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

function WorkspaceFallback() {
  return (
    <div
      className="min-h-[320px] flex flex-col items-center justify-center gap-3.5 text-[#6B6B74]"
      role="status"
      aria-live="polite"
    >
      <ConvertlyLogoMark size={38} mode="loading" />
      <span className="text-[13px] font-medium tracking-[-0.005em]">Opening workspace...</span>
    </div>
  );
}

function getInitialPathname(): string {
  if (typeof window === 'undefined') return '/';
  return normalizePathname(window.location.pathname);
}

export default function App() {
  const [pathname, setPathname] = useState<string>(getInitialPathname);
  const [launchIntent, setLaunchIntent] = useState<RouteLaunchIntent | null>(null);
  const [consumedConvSlug, setConsumedConvSlug] = useState<string | null>(null);
  const [recognitionEvent, setRecognitionEvent] = useState<FileRecognitionEvent | null>(null);
  const lastRecognitionRef = useRef<{ sig: string; at: number } | null>(null);

  const resolved = useMemo(() => resolvePathname(pathname), [pathname]);
  useSeoMeta(resolved);

  const { toasts, pushToast, dismissToast } = useToast();
  const { preferences, updatePreferences, resetPreferences } = usePreferences();
  const { history, addHistoryEntry, removeHistoryEntry, clearHistory } = useConversionHistory(
    preferences.historyLimit
  );

  // Sync browser Back / Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const next = normalizePathname(window.location.pathname);
      setPathname(next);
      setLaunchIntent(null);
      setConsumedConvSlug(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Build launch intent automatically once per dedicated SEO conversion URL
  const effectiveIntent = useMemo<RouteLaunchIntent | null>(() => {
    if (launchIntent) return launchIntent;
    const conv = resolved.conversionPage;
    if (!conv || consumedConvSlug === conv.slug) return null;
    return {
      imageTargetFormat: conv.imageTargetFormat,
      pdfSubTool: conv.pdfSubTool,
      pdfImageFormat: conv.pdfImageFormat,
      archiveSubTool: conv.archiveSubTool,
      timestamp: 0,
    };
  }, [launchIntent, resolved.conversionPage, consumedConvSlug]);

  const navigatePath = useCallback((rawPath: string, intent?: RouteLaunchIntent) => {
    const target = normalizePathname(rawPath);
    if (typeof window !== 'undefined' && normalizePathname(window.location.pathname) !== target) {
      window.history.pushState({}, '', target);
    }
    setLaunchIntent(intent ?? null);
    setConsumedConvSlug(null);
    setPathname(target);
    window.scrollTo({
      top: 0,
      behavior:
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
    });
  }, []);

  const handleNavigate = useCallback(
    (route: RouteId, intent?: RouteLaunchIntent) => {
      const targetPath = getCanonicalPathForRoute(route);
      navigatePath(targetPath, intent);
    },
    [navigatePath]
  );

  const handleConsumeIntent = useCallback(() => {
    setLaunchIntent(null);
    if (resolved.conversionPage) {
      setConsumedConvSlug(resolved.conversionPage.slug);
    }
  }, [resolved.conversionPage]);

  const handleFileDetected = useCallback((payload: Omit<FileRecognitionEvent, 'id'>) => {
    const sig = `${payload.headline}|${payload.filename}|${payload.totalSize}|${payload.count}`;
    const now = Date.now();
    if (
      lastRecognitionRef.current &&
      lastRecognitionRef.current.sig === sig &&
      now - lastRecognitionRef.current.at < 1800
    ) {
      return;
    }
    lastRecognitionRef.current = { sig, at: now };
    setRecognitionEvent({ ...payload, id: createId('rec') });
  }, []);

  const handleDismissRecognition = useCallback(() => {
    setRecognitionEvent(null);
  }, []);

  const renderWorkspace = () => {
    if (resolved.kind === 'not-found') {
      return (
        <NotFoundPage
          missingPath={pathname}
          onNavigatePath={(path) => navigatePath(path)}
        />
      );
    }

    if (resolved.kind === 'conversion' && resolved.conversionPage) {
      const page = resolved.conversionPage;
      const engineNode =
        page.category === 'images' ? (
          <ImageConverterPage
            key={page.slug}
            preferences={preferences}
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
            hideHeading
          />
        ) : page.category === 'pdf' ? (
          <PdfToolsPage
            key={page.slug}
            preferences={preferences}
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
            hideHeading
          />
        ) : (
          <ArchiveToolsPage
            key={page.slug}
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
            hideHeading
          />
        );

      return (
        <ConversionLandingPage page={page} onNavigatePath={(path) => navigatePath(path)}>
          {engineNode}
        </ConversionLandingPage>
      );
    }

    switch (resolved.route) {
      case 'home':
        return (
          <HomePage
            history={history}
            onNavigate={handleNavigate}
            onNavigatePath={(path) => navigatePath(path)}
            onFileDetected={handleFileDetected}
          />
        );

      case 'images':
        return (
          <ImageConverterPage
            preferences={preferences}
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
          />
        );

      case 'pdf':
        return (
          <PdfToolsPage
            preferences={preferences}
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
          />
        );

      case 'archives':
        return (
          <ArchiveToolsPage
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
          />
        );

      case 'inspector':
        return (
          <FileInspectorPage
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onNavigate={handleNavigate}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
          />
        );

      case 'documents':
        return (
          <DocumentConverterPage
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
            onOpenPdfOptimizer={(file) =>
              handleNavigate('pdf', {
                pdfSubTool: 'compress-pdf',
                files: [file],
                timestamp: Date.now(),
              })
            }
          />
        );

      case 'audio':
        return (
          <AudioConverterPage
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
          />
        );

      case 'video':
        return (
          <VideoConverterPage
            launchIntent={effectiveIntent}
            onConsumeIntent={handleConsumeIntent}
            onAddHistory={addHistoryEntry}
            onNotify={pushToast}
            onFileDetected={handleFileDetected}
          />
        );

      case 'history':
        return (
          <HistoryPage
            history={history}
            onRemoveEntry={removeHistoryEntry}
            onClearHistory={clearHistory}
            onNavigate={handleNavigate}
          />
        );

      case 'settings':
        return (
          <SettingsPage
            preferences={preferences}
            onUpdatePreferences={updatePreferences}
            onResetPreferences={resetPreferences}
            onNotify={pushToast}
          />
        );

      case 'privacy':
        return <PrivacyPage onNavigatePath={(path) => navigatePath(path)} />;

      case 'terms':
        return <TermsPage onNavigatePath={(path) => navigatePath(path)} />;

      default:
        return (
          <NotFoundPage
            missingPath={pathname}
            onNavigatePath={(path) => navigatePath(path)}
          />
        );
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <AppLayout
        activeRoute={resolved.route}
        activePath={resolved.canonicalPath}
        headerTitle={resolved.conversionPage?.label}
        onNavigate={(route) => handleNavigate(route)}
        onNavigatePath={(path) => navigatePath(path)}
        historyCount={history.length}
      >
        <Suspense fallback={<WorkspaceFallback />}>{renderWorkspace()}</Suspense>
      </AppLayout>

      <FileRecognitionOverlay
        event={recognitionEvent}
        onDismiss={handleDismissRecognition}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </MotionConfig>
  );
}
