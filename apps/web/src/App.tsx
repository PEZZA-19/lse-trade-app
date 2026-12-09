import { lazy, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { SIGNED_OUT_EVENT } from './api/client';
import { keys, useSession } from './api/hooks';
import { AppShell } from './components/AppShell';
import { ListSkeleton } from './components/ui';
import { CustomerScreen } from './screens/CustomerScreen';
import { CustomersScreen } from './screens/CustomersScreen';
import { HomeScreen } from './screens/HomeScreen';
import { JobScreen } from './screens/JobScreen';
import { MoreScreen } from './screens/MoreScreen';
import { ScheduleScreen } from './screens/schedule/ScheduleScreen';
import { JobsScreen } from './screens/JobsScreen';
import { QuotesScreen } from './screens/QuotesScreen';
import { SignInScreen, VerifyScreen } from './screens/SignInScreen';
import { SyncScreen } from './screens/SyncScreen';

/*
 * Office screens (books, reports, bills, settings, pricing) load on first use, so the field
 * screens start faster on a phone. The offline cache still holds them all.
 */
const SettingsScreen = lazy(() =>
  import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);
const ChecklistsScreen = lazy(() =>
  import('./screens/ChecklistsScreen').then((m) => ({ default: m.ChecklistsScreen })),
);
const TeamTimeScreen = lazy(() =>
  import('./screens/TeamTimeScreen').then((m) => ({ default: m.TeamTimeScreen })),
);
const CalendarScreen = lazy(() =>
  import('./screens/CalendarScreen').then((m) => ({ default: m.CalendarScreen })),
);
const BillScreen = lazy(() =>
  import('./screens/bills/BillScreen').then((m) => ({ default: m.BillScreen })),
);
const BillsScreen = lazy(() =>
  import('./screens/bills/BillsScreen').then((m) => ({ default: m.BillsScreen })),
);
const SupplierScreen = lazy(() =>
  import('./screens/bills/SuppliersScreen').then((m) => ({ default: m.SupplierScreen })),
);
const SuppliersScreen = lazy(() =>
  import('./screens/bills/SuppliersScreen').then((m) => ({ default: m.SuppliersScreen })),
);
const InvoiceScreen = lazy(() =>
  import('./screens/invoices/InvoiceScreen').then((m) => ({ default: m.InvoiceScreen })),
);
const InvoicesScreen = lazy(() =>
  import('./screens/invoices/InvoicesScreen').then((m) => ({ default: m.InvoicesScreen })),
);
const MyTimeScreen = lazy(() =>
  import('./screens/MyTimeScreen').then((m) => ({ default: m.MyTimeScreen })),
);
const QuoteScreen = lazy(() =>
  import('./screens/QuoteScreen').then((m) => ({ default: m.QuoteScreen })),
);
const StatementsScreen = lazy(() =>
  import('./screens/invoices/StatementsScreen').then((m) => ({ default: m.StatementsScreen })),
);
const StatementScreen = lazy(() =>
  import('./screens/bills/StatementScreen').then((m) => ({ default: m.StatementScreen })),
);
const EnquiriesScreen = lazy(() =>
  import('./screens/inbox/EnquiriesScreen').then((m) => ({ default: m.EnquiriesScreen })),
);
const EnquiryScreen = lazy(() =>
  import('./screens/inbox/EnquiryScreen').then((m) => ({ default: m.EnquiryScreen })),
);
const ReportsScreen = lazy(() =>
  import('./screens/reports/ReportsScreen').then((m) => ({ default: m.ReportsScreen })),
);
const BusinessScreen = lazy(() =>
  import('./screens/business/BusinessScreen').then((m) => ({ default: m.BusinessScreen })),
);
const ReportScreen = lazy(() =>
  import('./screens/business/ReportScreen').then((m) => ({ default: m.ReportScreen })),
);
const ExpensesScreen = lazy(() =>
  import('./screens/business/ExpensesScreen').then((m) => ({ default: m.ExpensesScreen })),
);
const BankScreen = lazy(() =>
  import('./screens/business/BankScreen').then((m) => ({ default: m.BankScreen })),
);
const ApprovalsScreen = lazy(() =>
  import('./screens/inbox/ApprovalsScreen').then((m) => ({ default: m.ApprovalsScreen })),
);
const ProposalScreen = lazy(() =>
  import('./screens/inbox/ApprovalsScreen').then((m) => ({ default: m.ProposalScreen })),
);
const KitScreen = lazy(() =>
  import('./screens/pricing/KitScreen').then((m) => ({ default: m.KitScreen })),
);
const KitsScreen = lazy(() =>
  import('./screens/pricing/KitsScreen').then((m) => ({ default: m.KitsScreen })),
);
const PriceItemScreen = lazy(() =>
  import('./screens/pricing/PriceItemScreen').then((m) => ({ default: m.PriceItemScreen })),
);
const PriceListScreen = lazy(() =>
  import('./screens/pricing/PriceListScreen').then((m) => ({ default: m.PriceListScreen })),
);

/** Shows the app only with a live session; otherwise the sign-in screen. */
function RequireSession() {
  const session = useSession();
  const qc = useQueryClient();
  const location = useLocation();
  useEffect(() => {
    const onSignedOut = () => qc.setQueryData(keys.session, null);
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [qc]);
  if (session.isPending) return <ListSkeleton rows={6} />;
  if (session.data === null)
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  // Offline or server down: keep going (cached screens and the offline banner explain the rest).
  return <Outlet />;
}

export function App() {
  return (
    <Routes>
      <Route path="sign-in" element={<SignInScreen />} />
      <Route path="sign-in/verify" element={<VerifyScreen />} />
      <Route element={<RequireSession />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/home" replace />} />
          <Route path="home" element={<HomeScreen />} />
          <Route path="schedule" element={<ScheduleScreen />} />
          <Route path="more" element={<MoreScreen />} />
          <Route path="jobs" element={<JobsScreen />} />
          <Route path="jobs/:id" element={<JobScreen />} />
          <Route path="quotes" element={<QuotesScreen />} />
          <Route path="quotes/:id" element={<QuoteScreen />} />
          <Route path="customers" element={<CustomersScreen />} />
          <Route path="customers/:id" element={<CustomerScreen />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="sync" element={<SyncScreen />} />
          <Route path="my-time" element={<MyTimeScreen />} />
          <Route path="team-time" element={<TeamTimeScreen />} />
          <Route path="checklists" element={<ChecklistsScreen />} />
          <Route path="team-time/:userId" element={<MyTimeScreen key="person" />} />
          <Route path="calendar" element={<CalendarScreen />} />
          <Route path="invoices" element={<InvoicesScreen />} />
          <Route path="invoices/statements" element={<StatementsScreen />} />
          <Route path="invoices/:id" element={<InvoiceScreen />} />
          <Route path="price-list" element={<PriceListScreen />} />
          <Route path="price-list/:id" element={<PriceItemScreen />} />
          <Route path="kits" element={<KitsScreen />} />
          <Route path="kits/:id" element={<KitScreen />} />
          <Route path="approvals" element={<ApprovalsScreen />} />
          <Route path="reports" element={<ReportsScreen />} />
          <Route path="business" element={<BusinessScreen />} />
          <Route path="business/reports/:kind" element={<ReportScreen />} />
          <Route path="business/expenses" element={<ExpensesScreen />} />
          <Route path="business/bank" element={<BankScreen />} />
          <Route path="approvals/:id" element={<ProposalScreen />} />
          <Route path="enquiries" element={<EnquiriesScreen />} />
          <Route path="enquiries/:id" element={<EnquiryScreen />} />
          <Route path="bills" element={<BillsScreen />} />
          <Route path="bills/:id" element={<BillScreen />} />
          <Route path="suppliers" element={<SuppliersScreen />} />
          <Route path="suppliers/statement" element={<StatementScreen />} />
          <Route path="suppliers/:id" element={<SupplierScreen />} />
          <Route path="*" element={<Navigate to="/home" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
