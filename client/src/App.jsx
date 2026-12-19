import { lazy } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import Account from './pages/Account.jsx';
import Channels from './pages/Channels.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Login from './pages/Login.jsx';
import Maintenance from './pages/Maintenance.jsx';
import MonitorForm from './pages/MonitorForm.jsx';
import NotFound from './pages/NotFound.jsx';
import PublicStatus from './pages/PublicStatus.jsx';
import StatusPageEdit from './pages/StatusPageEdit.jsx';
import StatusPages from './pages/StatusPages.jsx';
import Team from './pages/Team.jsx';

// Loaded on demand, because the chart library is larger than the rest of the app.
const MonitorDetail = lazy(() => import('./pages/MonitorDetail.jsx'));

/** Only saves members a page they cannot use. The API enforces the real rule. */
function AdminOnly() {
  const { isAdmin } = useAuth();
  return isAdmin ? <Outlet /> : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/status/:slug" element={<PublicStatus />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/monitors/new" element={<MonitorForm key="new" />} />
        <Route path="/monitors/:id" element={<MonitorDetail />} />
        <Route path="/monitors/:id/edit" element={<MonitorForm key="edit" />} />
        <Route path="/status-pages" element={<StatusPages />} />
        <Route path="/channels" element={<Channels />} />
        <Route path="/maintenance" element={<Maintenance />} />
        <Route path="/account" element={<Account />} />
        <Route element={<AdminOnly />}>
          <Route path="/status-pages/new" element={<StatusPageEdit key="new" />} />
          <Route path="/status-pages/:id" element={<StatusPageEdit key="edit" />} />
          <Route path="/team" element={<Team />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
