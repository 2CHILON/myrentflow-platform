import { Navigate, Route, Routes } from 'react-router';
import { ErrorMessage, Loading } from './components/feedback';
import { AppLayout } from './layout/app-layout';
import { isTenant } from './lib/format';
import { ForgotPasswordPage } from './pages/auth/password-page';
import { LoginPage } from './pages/auth/login-page';
import { SignupPage, VerifyEmailPage } from './pages/auth/signup-page';
import { ChooseWorkspacePage } from './pages/choose-workspace-page';
import { HomePage } from './pages/home-page';
import { BillsPage } from './pages/tenant/bills-page';
import { MovingOutPage } from './pages/tenant/moving-out-page';
import { PayPage } from './pages/tenant/pay-page';
import { PaymentPage } from './pages/tenant/payment-page';
import { NewRepairPage, RepairPage, RepairsPage } from './pages/tenant/repairs-page';
import { NotificationsPage } from './pages/notifications-page';
import { SettingsPage } from './pages/settings-page';
import { useSession } from './session/session';
import { useWorkspace, WorkspaceProvider } from './session/workspace';

export function App() {
  const { status, retry } = useSession();
  if (status === 'checking') return <Loading />;
  if (status === 'offline') {
    return (
      <main className="mx-auto max-w-md p-4 py-16">
        <ErrorMessage error={new Error('We cannot reach MyRentFlow right now.')} retry={retry} />
      </main>
    );
  }
  if (status === 'signed-out') {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return (
    <WorkspaceProvider>
      <SignedIn />
    </WorkspaceProvider>
  );
}

function SignedIn() {
  const { current } = useWorkspace();
  if (!current) return <ChooseWorkspacePage />;
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        {isTenant(current.role) && (
          <>
            <Route path="/bills" element={<BillsPage />} />
            <Route path="/pay" element={<PayPage />} />
            <Route path="/payments/:paymentId" element={<PaymentPage />} />
            <Route path="/repairs" element={<RepairsPage />} />
            <Route path="/repairs/new" element={<NewRepairPage />} />
            <Route path="/repairs/:repairId" element={<RepairPage />} />
            <Route path="/moving-out" element={<MovingOutPage />} />
          </>
        )}
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
