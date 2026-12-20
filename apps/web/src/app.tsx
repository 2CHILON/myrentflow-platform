import { hasPermission } from '@myrentflow/shared';
import type { ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { ErrorMessage, Loading } from './components/feedback';
import { AppLayout } from './layout/app-layout';
import { Logo } from './layout/logo';
import { isTenant } from './lib/format';
import { ForgotPasswordPage } from './pages/auth/password-page';
import { LoginPage } from './pages/auth/login-page';
import { SignupPage, VerifyEmailPage } from './pages/auth/signup-page';
import { CalendarPage } from './pages/calendar-page';
import { ChooseWorkspacePage } from './pages/choose-workspace-page';
import { DeleteAccountPage } from './pages/delete-account-page';
import { HomePage } from './pages/home-page';
import { BillsPage } from './pages/tenant/bills-page';
import { MovingOutPage } from './pages/tenant/moving-out-page';
import { MyMetersPage } from './pages/tenant/my-meters-page';
import { PayPage } from './pages/tenant/pay-page';
import { MorePage } from './pages/more-page';
import { NewNotePage, NotePage } from './pages/note-page';
import { NotificationsPage } from './pages/notifications-page';
import { PaymentPage } from './pages/payment-page';
import { NewRepairPage, RepairPage, RepairsPage } from './pages/repairs-page';
import { SettingsPage } from './pages/settings-page';
import { InvitationsPage } from './pages/staff/invitations-page';
import { MetersPage, UnitReadingsPage } from './pages/staff/meters-page';
import { MoveOutPage, MoveOutsPage } from './pages/staff/move-outs-page';
import { NewInvitationPage } from './pages/staff/new-invitation-page';
import { NewPropertyPage } from './pages/staff/new-property-page';
import { PaymentAccountsPage } from './pages/staff/payment-accounts-page';
import { PaymentsPage, RecordPaymentPage } from './pages/staff/payments-page';
import { PropertiesPage, PropertyPage } from './pages/staff/properties-page';
import { ReportsPage } from './pages/staff/reports-page';
import { StaffPage } from './pages/staff/staff-page';
import { TenantPage, TenantsPage } from './pages/staff/tenants-page';
import { UnitPage } from './pages/staff/unit-page';
import { useSession } from './session/session';
import { useWorkspace, WorkspaceProvider } from './session/workspace';

export function App() {
  const { status, message, retry } = useSession();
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
        <Route path="*" element={<Navigate to="/login" replace state={{ message }} />} />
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
  if (!current) {
    // Their own account is theirs, also without a home or a team.
    return (
      <Routes>
        <Route path="/settings" element={<OutsideWorkspace page={<SettingsPage />} />} />
        <Route
          path="/settings/delete-account"
          element={<OutsideWorkspace page={<DeleteAccountPage />} />}
        />
        <Route path="*" element={<ChooseWorkspacePage />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        {isTenant(current.role) ? (
          <>
            <Route path="/bills" element={<BillsPage />} />
            <Route path="/meters" element={<MyMetersPage />} />
            <Route path="/pay" element={<PayPage />} />
            <Route path="/moving-out" element={<MovingOutPage />} />
          </>
        ) : (
          <>
            <Route path="/payments" element={<PaymentsPage />} />
            <Route path="/payments/new" element={<RecordPaymentPage />} />
            <Route path="/properties" element={<PropertiesPage />} />
            <Route path="/properties/:propertyId" element={<PropertyPage />} />
            <Route path="/properties/:propertyId/units/:unitId" element={<UnitPage />} />
            {hasPermission(current.role, 'property:manage') && (
              <Route path="/properties/new" element={<NewPropertyPage />} />
            )}
            <Route path="/tenants" element={<TenantsPage />} />
            <Route path="/tenants/:tenancyId" element={<TenantPage />} />
            <Route path="/meters" element={<MetersPage />} />
            <Route path="/meters/:unitId" element={<UnitReadingsPage />} />
            <Route path="/move-outs" element={<MoveOutsPage />} />
            <Route path="/move-outs/:moveOutId" element={<MoveOutPage />} />
            {hasPermission(current.role, 'report:rent') && (
              <Route path="/reports" element={<ReportsPage />} />
            )}
            {hasPermission(current.role, 'tenant:invite') && (
              <>
                <Route path="/invitations" element={<InvitationsPage />} />
                <Route path="/invitations/new" element={<NewInvitationPage />} />
              </>
            )}
            {hasPermission(current.role, 'payment_account:manage') && (
              <Route path="/payment-accounts" element={<PaymentAccountsPage />} />
            )}
            {hasPermission(current.role, 'membership:manage') && (
              <Route path="/staff" element={<StaffPage />} />
            )}
            <Route path="/more" element={<MorePage />} />
          </>
        )}
        <Route path="/payments/:paymentId" element={<PaymentPage />} />
        <Route path="/repairs" element={<RepairsPage />} />
        <Route path="/repairs/new" element={<NewRepairPage />} />
        <Route path="/repairs/:repairId" element={<RepairPage />} />
        {hasPermission(current.role, 'calendar:manage') && (
          <>
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/calendar/new" element={<NewNotePage />} />
            <Route path="/calendar/:noteId" element={<NotePage />} />
          </>
        )}
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/delete-account" element={<DeleteAccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function OutsideWorkspace({ page }: { page: ReactNode }) {
  return (
    <main className="mx-auto max-w-md space-y-5 p-4 py-8">
      <Logo />
      {page}
      <div>
        <Link to="/" className="text-brand underline underline-offset-4">
          Back to the start
        </Link>
      </div>
    </main>
  );
}
