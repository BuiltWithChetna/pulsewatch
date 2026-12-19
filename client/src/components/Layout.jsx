import { Suspense } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { ErrorNotice, Loading } from './Feedback.jsx';
import Logo from './Logo.jsx';
import ThemeToggle from './ThemeToggle.jsx';

const NAVIGATION = [
  { to: '/', label: 'Monitors', end: true },
  { to: '/status-pages', label: 'Status pages' },
  { to: '/channels', label: 'Channels' },
  { to: '/maintenance', label: 'Maintenance' },
  { to: '/team', label: 'Team', adminOnly: true },
  { to: '/account', label: 'Account' },
];

/** The frame around every page that needs a signed-in user. */
export default function Layout() {
  const { user, isAdmin, status, refresh, signOut } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <Loading />;
  if (status === 'error') {
    return (
      <main className="page">
        <ErrorNotice error={new Error('The server cannot be reached.')} onRetry={refresh} />
      </main>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="sidebar">
        <Link to="/" className="logo-link">
          <Logo />
        </Link>
        <nav aria-label="Main">
          {NAVIGATION.filter((item) => isAdmin || !item.adminOnly).map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <p className="signed-in">
            <strong>{user.name}</strong>
            <span>{user.role}</span>
          </p>
          <ThemeToggle />
          <button type="button" className="button button-quiet" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>
      <main id="content" className="page" tabIndex={-1}>
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
