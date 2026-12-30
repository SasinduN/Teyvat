import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';

import { lazyPage } from '@/lib/lazyPage';
import { queryClient } from '@/lib/queryClient';
import { ScrollRestorer } from '@/lib/ScrollRestorer';
import { PublicLayout } from '@/pages/PublicLayout';
import { LEGACY_HOME_SECTIONS, paths } from '@shared/site-paths';

/**
 * The admin panel is code-split: a traveller visiting the marketing site never
 * downloads the CMS. Its `AuthProvider` lives inside it too, so the public page
 * makes no `/api/auth` calls.
 */
const AdminApp = lazy(() => import('@/admin/AdminApp'));

/**
 * Each page is its own chunk. Only the home page's (the interactive map) and
 * the tour page's (its route map) contain map code; Leaflet itself loads when
 * a map is about to render (`src/lib/leaflet.ts`). Navigations run in a
 * transition, so the current page stays on screen while the next one's code
 * arrives.
 */
// Loadable before it renders: the server sends home's first screen (`preloadFirstScreen`).
const HomePage = lazyPage(() => import('@/pages/HomePage').then((m) => m.HomePage));
const DestinationsPage = lazy(() => import('@/pages/DestinationsPage').then((m) => ({ default: m.DestinationsPage })));
const DestinationPage = lazy(() => import('@/pages/DestinationPage').then((m) => ({ default: m.DestinationPage })));
const ExperiencesPage = lazy(() => import('@/pages/ExperiencesPage').then((m) => ({ default: m.ExperiencesPage })));
const ExperiencePage = lazy(() => import('@/pages/ExperiencePage').then((m) => ({ default: m.ExperiencePage })));
const ToursPage = lazy(() => import('@/pages/ToursPage').then((m) => ({ default: m.ToursPage })));
const TourPage = lazy(() => import('@/pages/TourPage').then((m) => ({ default: m.TourPage })));
const TourCategoryPage = lazy(() => import('@/pages/TourCategoryPage').then((m) => ({ default: m.TourCategoryPage })));
const ArticlePage = lazy(() => import('@/pages/ArticlePage').then((m) => ({ default: m.ArticlePage })));
const AboutPage = lazy(() => import('@/pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ExplorePage = lazy(() => import('@/pages/ExplorePage').then((m) => ({ default: m.ExplorePage })));
const WhenToGoPage = lazy(() => import('@/pages/WhenToGoPage').then((m) => ({ default: m.WhenToGoPage })));
const PlanPage = lazy(() => import('@/pages/PlanPage').then((m) => ({ default: m.PlanPage })));
const BookingPage = lazy(() => import('@/pages/BookingPage').then((m) => ({ default: m.BookingPage })));
const JournalPage = lazy(() => import('@/pages/JournalPage').then((m) => ({ default: m.JournalPage })));
const PhotoCreditsPage = lazy(() => import('@/pages/PhotoCreditsPage').then((m) => ({ default: m.PhotoCreditsPage })));
const LegalPage = lazy(() => import('@/pages/LegalPage').then((m) => ({ default: m.LegalPage })));
const WishlistPage = lazy(() => import('@/pages/WishlistPage').then((m) => ({ default: m.WishlistPage })));
const UnsubscribePage = lazy(() => import('@/pages/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

/**
 * The page whose first screen the server rendered at `pathname` (`src/ssr/first-screen.tsx`):
 * its chunk, to load before React's first render. Home only for now (PR 1 of
 * `docs/plans/server-rendered-headers.md`); every other page renders in the browser.
 */
export function firstScreenPage(pathname: string): (() => Promise<unknown>) | null {
  return pathname === paths.home ? HomePage.preload : null;
}

/**
 * The home page, unless the URL is an old link: `/?tour=<id>` and
 * `/?destination=<id>` (the WhatsApp messages sent before phase 8) go to the
 * page, replacing the history entry. Phase 8b adds the same redirect on the
 * server, as a 301.
 */
function HomeRoute() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const section = LEGACY_HOME_SECTIONS[hash.slice(1)];
  if (section) return <Navigate to={section} replace />;
  const tour = params.get('tour');
  if (tour) return <Navigate to={paths.tour(tour)} replace />;
  const destination = params.get('destination');
  if (destination) return <Navigate to={paths.destination(destination)} replace />;
  return <HomePage />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollRestorer />
        <Routes>
          {/* --------------------------------------------------- admin */}
          <Route
            path="/admin/*"
            element={
              <Suspense fallback={<div className="min-h-screen bg-[var(--background)]" />}>
                <AdminApp />
              </Suspense>
            }
          />

          {/* -------------------------------------------------- public */}
          <Route element={<PublicLayout />}>
            <Route index element={<HomeRoute />} />
            <Route path="explore" element={<ExplorePage />} />
            <Route path="plan" element={<PlanPage />} />
            <Route path="when-to-go" element={<WhenToGoPage />} />
            {/* A 404 unless bookings are on (BookingPage, and the server). */}
            <Route path="booking" element={<BookingPage />} />
            <Route path="destinations" element={<DestinationsPage />} />
            <Route path="destinations/:slug" element={<DestinationPage />} />
            <Route path="experiences" element={<ExperiencesPage />} />
            <Route path="experiences/:slug" element={<ExperiencePage />} />
            <Route path="tours" element={<ToursPage />} />
            {/* /tours/category is no page of its own: the server 301s it; this is for in-app links. */}
            <Route path="tours/category" element={<Navigate to={paths.tours} replace />} />
            <Route path="tours/category/:slug" element={<TourCategoryPage />} />
            <Route path="tours/:slug" element={<TourPage />} />
            <Route path="journal" element={<JournalPage />} />
            <Route path="journal/:slug" element={<ArticlePage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="photo-credits" element={<PhotoCreditsPage />} />
            {/* A 404 in production until the text is finished (LegalPage, and the server). Keyed: two pages, one component. */}
            <Route path="privacy" element={<LegalPage key="privacy" page="privacy" />} />
            <Route path="terms" element={<LegalPage key="terms" page="terms" />} />
            <Route path="wishlist" element={<WishlistPage />} />
            <Route path="unsubscribe" element={<UnsubscribePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
