import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { isStraightHost } from './modules/reddit/lib/path';
import { ToastProvider } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RouteMeta } from './components/RouteMeta';

// Pages
import { Landing } from './pages/Landing';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { ForgotPassword } from './pages/ForgotPassword';
import { ResetPassword } from './pages/ResetPassword';
import { Onboarding } from './pages/Onboarding';
import { Tasks } from './pages/Tasks';
import { TaskDetail } from './pages/TaskDetail';
import { TaskHistory } from './pages/TaskHistory';
import { Account } from './pages/Account';
import { Earnings } from './pages/Earnings';
import { RedditArmy } from './pages/RedditArmy';
import { Privacy } from './pages/Privacy';
import { Terms } from './pages/Terms';
import { Help } from './pages/Help';
import { UpdatePassword } from './pages/UpdatePassword';
import { ResetWhatsApp } from './pages/ResetWhatsApp';
import { NotFound } from './pages/NotFound';

// Reddit Upvotes Pages
import { RedditLanding } from './modules/reddit/pages/RedditLanding';
import { RedditDashboard } from './modules/reddit/pages/RedditDashboard';
import { RedditNewOrder } from './modules/reddit/pages/RedditNewOrder';
import { RedditOrders } from './modules/reddit/pages/RedditOrders';
import { RedditOrderDetail } from './modules/reddit/pages/RedditOrderDetail';
import { RedditTopup } from './modules/reddit/pages/RedditTopup';
import { RedditSignup } from './modules/reddit/pages/RedditSignup';
import { RedditLogin } from './modules/reddit/pages/RedditLogin';
import { RedditReviews } from './modules/reddit/pages/RedditReviews';
import { RedditFeatureRequests } from './modules/reddit/pages/RedditFeatureRequests';
import { RankingForumPage } from './modules/reddit/pages/RankingForumPage';
import { WaitlistPage } from './modules/reddit/pages/WaitlistPage';
import { AiVisibilityPage } from './modules/reddit/pages/AiVisibilityPage';
import { McpConnectPage } from './modules/reddit/pages/McpConnectPage';
import { TermsPage } from './modules/reddit/pages/TermsPage';
import { PrivacyPage } from './modules/reddit/pages/PrivacyPage';
import { RefundsPage } from './modules/reddit/pages/RefundsPage';
import { ContactPage } from './modules/reddit/pages/ContactPage';
import { RedditForgotPassword } from './modules/reddit/pages/RedditForgotPassword';
import { RedditResetPassword } from './modules/reddit/pages/RedditResetPassword';
import { AdminOverview } from './modules/reddit/pages/admin/AdminOverview';
import { AdminOrders as RedditAdminOrders } from './modules/reddit/pages/admin/AdminOrders';
import { AdminServices as RedditAdminServices } from './modules/reddit/pages/admin/AdminServices';
import { AdminTickets as RedditAdminTickets } from './modules/reddit/pages/admin/AdminTickets';
import { AdminClients as RedditAdminClients } from './modules/reddit/pages/admin/AdminClients';
import { AdminFinance as RedditAdminFinance } from './modules/reddit/pages/admin/AdminFinance';
import { AdminReviews as RedditAdminReviews } from './modules/reddit/pages/admin/AdminReviews';
import { AdminFeatureRequests as RedditAdminFeatureRequests } from './modules/reddit/pages/admin/AdminFeatureRequests';
import { AdminSettings as RedditAdminSettings } from './modules/reddit/pages/admin/AdminSettings';
import { AdminRetention as RedditAdminRetention } from './modules/reddit/pages/admin/AdminRetention';
import { AdminWaitlist } from './modules/reddit/pages/admin/AdminWaitlist';

// Admin Pages
import { AdminDashboard } from './pages/admin/Dashboard';
import { AdminGrowth } from './pages/admin/Growth';
import { AdminRedditAccounts } from './pages/admin/RedditAccounts';
import { AdminTaskQueue } from './pages/admin/TaskQueue';
import { AdminApprovalQueue } from './pages/admin/ApprovalQueue';
import { AdminTeam } from './pages/admin/Team';
import { AdminRedditArmy } from './pages/admin/RedditArmy';
import { AdminPayroll } from './pages/admin/Payroll';
import { AdminBroadcast } from './pages/admin/Broadcast';
import { AdminInbox } from './pages/admin/Inbox';
import { AdminSecrets } from './pages/admin/Secrets';
import { AdminWaBot } from './pages/admin/WaBot';
import { AdminYouTubeAccounts } from './pages/admin/YouTubeAccounts';
import { AdminGuard } from './components/AdminGuard';
import { AdminRouteWrapper } from './components/AdminRouteWrapper';
import { RequireAuth } from './components/RequireAuth';

import './App.css';
import './index.css';

// QueryClient defaults tuned to reduce Vercel Edge Request volume.
// Before: every page navigation refetched all queries from scratch +
// window-focus triggered another round. With ~100 army users polling
// 4 queries every 30s, this hit 2.6M edge requests / month on Hobby
// tier (3x over limit).
//
// New defaults:
// - staleTime 60s: same query across pages dedupes for 1min
// - gcTime 5min: keep cache alive across navigation
// - refetchOnWindowFocus false: stop spurious refetches on tab switch
// - retry 2: keep retries low to avoid amplification on outage
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: 'always',
      retry: 2,
    },
  },
});

// Hostname-based home page.
// straight.ltd is the Straight Ltd product → / renders the Straight landing
// directly (no redirect). penghasilantambahan.com (and localhost) → / renders
// the PeTa landing.
function HomePage() {
  if (typeof window !== 'undefined' && /(^|\.)straight\.ltd$/i.test(window.location.hostname)) {
    return <RedditLanding />;
  }
  return <Landing />;
}

// Renders children only on straight.ltd hosts; elsewhere bounces to that
// host's home. Used for clean Straight paths with no PeTa equivalent
// (/signup, /dashboard, /admin/orders, ...).
function StraightOnly({ children }: { children: ReactNode }) {
  if (isStraightHost()) return <>{children}</>;
  return <Navigate to="/" replace />;
}

// Host-switching route element for paths that exist on BOTH products
// (/login, /admin, ...): straight.ltd renders the Straight page, other hosts
// render the PeTa page — or redirect home when PeTa has no such page.
function HostRoute({ straight, peta }: { straight: ReactNode; peta?: ReactNode }) {
  if (isStraightHost()) return <>{straight}</>;
  return peta ? <>{peta}</> : <Navigate to="/" replace />;
}

// On straight.ltd, strip /reddit prefix and bounce to clean route directly
// (e.g. /reddit/admin -> /admin, /reddit/orders/1 -> /orders/1).
// On PeTa domain, render the fallback legacy component.
function LegacyRedditRedirect({ fallback }: { fallback: ReactNode }) {
  const location = useLocation();
  if (isStraightHost()) {
    const clean = location.pathname.replace(/^\/reddit/, '') || '/';
    return <Navigate to={`${clean}${location.search}`} replace />;
  }
  return <>{fallback}</>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider />
      <BrowserRouter>
        <RouteMeta />
        <ErrorBoundary>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<HostRoute straight={<RedditLogin />} peta={<Login />} />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<HostRoute straight={<RedditForgotPassword />} peta={<ForgotPassword />} />} />
          <Route path="/update-password" element={<UpdatePassword />} />
          <Route path="/reset-whatsapp" element={<ResetWhatsApp />} />
          <Route path="/reset-password" element={<HostRoute straight={<RedditResetPassword />} peta={<ResetPassword />} />} />
          <Route path="/onboarding" element={<Onboarding />} />

          {/* Straight clean routes (straight.ltd only).
              Same pages as the legacy /reddit/* tree below — that tree stays
              mounted so old links (emails, DB notification links, bookmarks)
              keep working on every host. */}
          <Route path="/reddit" element={<Navigate to="/" replace />} />
          <Route path="/signup" element={<StraightOnly><RedditSignup /></StraightOnly>} />
          <Route path="/waitlist" element={<StraightOnly><WaitlistPage /></StraightOnly>} />
          <Route path="/dashboard" element={<StraightOnly><RequireAuth loginPath="/login"><RedditDashboard /></RequireAuth></StraightOnly>} />
          <Route path="/new-order" element={<StraightOnly><RequireAuth loginPath="/login"><RedditNewOrder /></RequireAuth></StraightOnly>} />
          <Route path="/orders" element={<StraightOnly><RequireAuth loginPath="/login"><RedditOrders /></RequireAuth></StraightOnly>} />
          <Route path="/orders/:orderId" element={<StraightOnly><RequireAuth loginPath="/login"><RedditOrderDetail /></RequireAuth></StraightOnly>} />
          <Route path="/topup" element={<StraightOnly><RequireAuth loginPath="/login"><RedditTopup /></RequireAuth></StraightOnly>} />
          <Route path="/reviews" element={<StraightOnly><RequireAuth loginPath="/login"><RedditReviews /></RequireAuth></StraightOnly>} />
          <Route path="/feature-requests" element={<StraightOnly><RequireAuth loginPath="/login"><RedditFeatureRequests /></RequireAuth></StraightOnly>} />
          <Route path="/ranking-forum" element={<StraightOnly><RequireAuth loginPath="/login"><RankingForumPage /></RequireAuth></StraightOnly>} />
          <Route path="/ai-visibility" element={<StraightOnly><RequireAuth loginPath="/login"><AiVisibilityPage /></RequireAuth></StraightOnly>} />
          <Route path="/mcp" element={<StraightOnly><RequireAuth loginPath="/login"><McpConnectPage /></RequireAuth></StraightOnly>} />
          <Route path="/terms" element={<HostRoute straight={<TermsPage />} peta={<Terms />} />} />
          <Route path="/privacy" element={<HostRoute straight={<PrivacyPage />} peta={<Privacy />} />} />
          <Route path="/refunds" element={<StraightOnly><RefundsPage /></StraightOnly>} />
          <Route path="/contact" element={<StraightOnly><ContactPage /></StraightOnly>} />
          <Route path="/admin" element={<HostRoute straight={<AdminGuard><AdminOverview /></AdminGuard>} peta={<AdminRouteWrapper><AdminGuard><AdminDashboard /></AdminGuard></AdminRouteWrapper>} />} />
          <Route path="/admin/orders" element={<StraightOnly><AdminGuard><RedditAdminOrders /></AdminGuard></StraightOnly>} />
          <Route path="/admin/services" element={<StraightOnly><AdminGuard><RedditAdminServices /></AdminGuard></StraightOnly>} />
          <Route path="/admin/tickets" element={<StraightOnly><AdminGuard><RedditAdminTickets /></AdminGuard></StraightOnly>} />
          <Route path="/admin/tickets/:ticketId" element={<StraightOnly><AdminGuard><RedditAdminTickets /></AdminGuard></StraightOnly>} />
          <Route path="/admin/clients" element={<StraightOnly><AdminGuard><RedditAdminClients /></AdminGuard></StraightOnly>} />
          <Route path="/admin/clients/:userId" element={<StraightOnly><AdminGuard><RedditAdminClients /></AdminGuard></StraightOnly>} />
          <Route path="/admin/reviews" element={<StraightOnly><AdminGuard><RedditAdminReviews /></AdminGuard></StraightOnly>} />
          <Route path="/admin/feature-requests" element={<StraightOnly><AdminGuard><RedditAdminFeatureRequests /></AdminGuard></StraightOnly>} />
          <Route path="/admin/finance" element={<StraightOnly><AdminGuard><RedditAdminFinance /></AdminGuard></StraightOnly>} />
          <Route path="/admin/settings" element={<StraightOnly><AdminGuard><RedditAdminSettings /></AdminGuard></StraightOnly>} />
          <Route path="/admin/retention" element={<StraightOnly><AdminGuard><RedditAdminRetention /></AdminGuard></StraightOnly>} />
          <Route path="/admin/waitlist" element={<StraightOnly><AdminGuard><AdminWaitlist /></AdminGuard></StraightOnly>} />

          {/* Army Routes */}
          <Route path="/tasks" element={<RequireAuth><Tasks /></RequireAuth>} />
          <Route path="/task/:taskId" element={<RequireAuth><TaskDetail /></RequireAuth>} />
          <Route path="/task-history" element={<RequireAuth><TaskHistory /></RequireAuth>} />
          <Route path="/reddit-army" element={<RequireAuth><RedditArmy /></RequireAuth>} />
          <Route path="/karma-mission" element={<Navigate to="/reddit-army" replace />} />
          <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
          <Route path="/earnings" element={<RequireAuth><Earnings /></RequireAuth>} />

          {/* Reddit Upvotes Routes — LEGACY /reddit/* tree, kept for old links */}
          <Route path="/reddit/waitlist" element={<LegacyRedditRedirect fallback={<WaitlistPage />} />} />
          <Route path="/reddit/signup" element={<LegacyRedditRedirect fallback={<RedditSignup />} />} />
          <Route path="/reddit/login" element={<LegacyRedditRedirect fallback={<RedditLogin />} />} />
          <Route path="/reddit/dashboard" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditDashboard /></RequireAuth>} />} />
          <Route path="/reddit/new-order" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditNewOrder /></RequireAuth>} />} />
          <Route path="/reddit/orders" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditOrders /></RequireAuth>} />} />
          <Route path="/reddit/orders/:orderId" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditOrderDetail /></RequireAuth>} />} />
          <Route path="/reddit/topup" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditTopup /></RequireAuth>} />} />
          <Route path="/reddit/reviews" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditReviews /></RequireAuth>} />} />
          <Route path="/reddit/feature-requests" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RedditFeatureRequests /></RequireAuth>} />} />
          <Route path="/reddit/ranking-forum" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><RankingForumPage /></RequireAuth>} />} />
          <Route path="/reddit/ai-visibility" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><AiVisibilityPage /></RequireAuth>} />} />
          <Route path="/reddit/mcp" element={<LegacyRedditRedirect fallback={<RequireAuth loginPath="/reddit/login"><McpConnectPage /></RequireAuth>} />} />
          <Route path="/reddit/terms" element={<LegacyRedditRedirect fallback={<TermsPage />} />} />
          <Route path="/reddit/privacy" element={<LegacyRedditRedirect fallback={<PrivacyPage />} />} />
          <Route path="/reddit/refunds" element={<LegacyRedditRedirect fallback={<RefundsPage />} />} />
          <Route path="/reddit/contact" element={<LegacyRedditRedirect fallback={<ContactPage />} />} />
          <Route path="/reddit/forgot-password" element={<LegacyRedditRedirect fallback={<RedditForgotPassword />} />} />
          <Route path="/reddit/reset-password" element={<LegacyRedditRedirect fallback={<RedditResetPassword />} />} />
          {/* Reddit Admin Routes */}
          <Route path="/reddit/admin" element={<LegacyRedditRedirect fallback={<AdminGuard><AdminOverview /></AdminGuard>} />} />
          <Route path="/reddit/admin/orders" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminOrders /></AdminGuard>} />} />
          <Route path="/reddit/admin/services" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminServices /></AdminGuard>} />} />
          <Route path="/reddit/admin/tickets" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminTickets /></AdminGuard>} />} />
          <Route path="/reddit/admin/tickets/:ticketId" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminTickets /></AdminGuard>} />} />
          <Route path="/reddit/admin/clients" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminClients /></AdminGuard>} />} />
          <Route path="/reddit/admin/clients/:userId" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminClients /></AdminGuard>} />} />
          <Route path="/reddit/admin/reviews" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminReviews /></AdminGuard>} />} />
          <Route path="/reddit/admin/feature-requests" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminFeatureRequests /></AdminGuard>} />} />
          <Route path="/reddit/admin/finance" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminFinance /></AdminGuard>} />} />
          <Route path="/reddit/admin/settings" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminSettings /></AdminGuard>} />} />
          <Route path="/reddit/admin/retention" element={<LegacyRedditRedirect fallback={<AdminGuard><RedditAdminRetention /></AdminGuard>} />} />
          <Route path="/reddit/admin/waitlist" element={<LegacyRedditRedirect fallback={<AdminGuard><AdminWaitlist /></AdminGuard>} />} />

		          {/* Admin Routes (guarded) */}
		          <Route path="/admin/growth" element={<AdminRouteWrapper><AdminGuard><AdminGrowth /></AdminGuard></AdminRouteWrapper>} />
		          <Route path="/admin/accounts" element={<AdminRouteWrapper><AdminGuard><AdminRedditAccounts /></AdminGuard></AdminRouteWrapper>} />
	          <Route path="/admin/youtube-accounts" element={<AdminRouteWrapper><AdminGuard><AdminYouTubeAccounts /></AdminGuard></AdminRouteWrapper>} />
	          <Route path="/admin/tasks" element={<AdminRouteWrapper><AdminGuard><AdminTaskQueue /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/approval" element={<AdminRouteWrapper><AdminGuard><AdminApprovalQueue /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/team" element={<AdminRouteWrapper><AdminGuard><AdminTeam /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/payroll" element={<AdminRouteWrapper><AdminGuard><AdminPayroll /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/reddit-army" element={<AdminRouteWrapper><AdminGuard><AdminRedditArmy /></AdminGuard></AdminRouteWrapper>} />

          {/* Privacy & Terms & Help (clean paths defined above via HostRoute) */}
          <Route path="/help" element={<Help />} />
          <Route path="/admin/broadcast" element={<AdminRouteWrapper><AdminGuard><AdminBroadcast /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/inbox" element={<AdminRouteWrapper><AdminGuard><AdminInbox /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/secrets" element={<AdminRouteWrapper><AdminGuard><AdminSecrets /></AdminGuard></AdminRouteWrapper>} />
          <Route path="/admin/wa-bot" element={<AdminRouteWrapper><AdminGuard><AdminWaBot /></AdminGuard></AdminRouteWrapper>} />

          {/* Catch all — QA3 FIX 6: human 404 page, not a silent redirect */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
