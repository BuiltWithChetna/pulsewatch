import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { EmptyState, ErrorNotice, Loading } from '../components/Feedback.jsx';
import Sparkline from '../components/Sparkline.jsx';
import StatTile from '../components/StatTile.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import {
  daysUntil,
  formatAgo,
  formatDuration,
  formatLatency,
  formatUptime,
} from '../utils/format.js';

const POLL_MS = 10_000;
const SSL_WARNING_DAYS = 14;
// What needs attention comes first.
const STATUS_ORDER = ['down', 'maintenance', 'pending', 'up', 'paused'];

const loadDashboard = () => api.get('/dashboard');

function ActiveOutages({ outages }) {
  if (outages.length === 0) return null;
  return (
    <section className="notice notice-error" aria-label="Active outages">
      <ul className="plain-list">
        {outages.map((outage) => (
          <li key={outage.id}>
            <Link to={`/monitors/${outage.monitor.id}`}>{outage.monitor.name}</Link> has been down
            for {formatDuration(outage.startedAt)}. {outage.firstError}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SslWarnings({ monitors }) {
  const expiring = monitors.filter(
    ({ paused, sslExpiresAt }) =>
      !paused && sslExpiresAt && daysUntil(sslExpiresAt) < SSL_WARNING_DAYS,
  );
  if (expiring.length === 0) return null;
  return (
    <section className="notice notice-warning" aria-label="SSL certificates">
      <ul className="plain-list">
        {expiring.map(({ id, name, sslExpiresAt }) => {
          const days = daysUntil(sslExpiresAt);
          return (
            <li key={id}>
              The SSL certificate of <Link to={`/monitors/${id}`}>{name}</Link>{' '}
              {days < 0 ? 'has expired.' : `expires in ${days} ${days === 1 ? 'day' : 'days'}.`}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MonitorRow({ monitor }) {
  return (
    <tr>
      <td>
        <StatusBadge status={monitor.status} />
      </td>
      <td className="monitor-name">
        <Link to={`/monitors/${monitor.id}`}>{monitor.name}</Link>
        <span className="muted small">{monitor.url}</span>
        {monitor.tags.length > 0 && (
          <span className="tags">
            {monitor.tags.map((tag) => (
              <span key={tag} className="tag">
                {tag}
              </span>
            ))}
          </span>
        )}
      </td>
      <td className="number" data-label="Uptime, 24 h">
        {formatUptime(monitor.uptime24h)}
      </td>
      <td data-label="Latency, 24 h">
        <Sparkline
          values={monitor.latency24h}
          label={`Latency of ${monitor.name} over the last 24 hours`}
        />
      </td>
      <td className="number" data-label="Latest">
        {monitor.lastLatencyMs === null || monitor.lastLatencyMs === undefined
          ? '–'
          : formatLatency(monitor.lastLatencyMs)}
      </td>
      <td className="muted" data-label="Checked">
        {formatAgo(monitor.lastCheckedAt)}
      </td>
    </tr>
  );
}

export default function Dashboard() {
  usePageTitle('Monitors');
  const { data, error, loading, reload } = useApi(loadDashboard, POLL_MS);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  if (loading) return <Loading />;
  if (!data) return <ErrorNotice error={error} onRetry={reload} />;

  const { summary, monitors, activeOutages } = data;
  const term = search.trim().toLowerCase();
  const visible = monitors
    .filter(
      (monitor) =>
        (!status || monitor.status === status) &&
        [monitor.name, monitor.url, ...monitor.tags].some((text) =>
          text.toLowerCase().includes(term),
        ),
    )
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));

  return (
    <>
      <div className="page-header">
        <h1>Monitors</h1>
        <Link className="button button-primary" to="/monitors/new">
          Add monitor
        </Link>
      </div>
      <ErrorNotice error={error} onRetry={reload} />

      {monitors.length === 0 ? (
        <EmptyState title="Nothing is being watched yet">
          <p>Add the address of a website or API. It is checked right away and then on schedule.</p>
          <Link className="button button-primary" to="/monitors/new">
            Add your first monitor
          </Link>
        </EmptyState>
      ) : (
        <>
          <ActiveOutages outages={activeOutages} />
          <SslWarnings monitors={monitors} />
          <dl className="tiles">
            <StatTile label="Up" value={summary.up} note={`of ${summary.total} monitors`} />
            <StatTile label="Down" value={summary.down} />
            <StatTile
              label="Not counted"
              value={summary.paused + summary.maintenance + summary.pending}
              note="paused, in maintenance or waiting"
            />
            <StatTile
              label="Average latency"
              value={formatLatency(summary.avgLatencyMs)}
              note="last 24 hours"
            />
          </dl>

          <section className="card">
            <div className="filters">
              <input
                type="search"
                aria-label="Search monitors"
                placeholder="Search by name, address or tag"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <select
                aria-label="Filter by status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="">All statuses</option>
                <option value="up">Up</option>
                <option value="down">Down</option>
                <option value="maintenance">Maintenance</option>
                <option value="paused">Paused</option>
                <option value="pending">Waiting</option>
              </select>
            </div>
            {visible.length === 0 ? (
              <p className="muted">No monitor matches this filter.</p>
            ) : (
              <table className="monitor-table">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Monitor</th>
                    <th className="number">Uptime, 24 h</th>
                    <th>Latency, 24 h</th>
                    <th className="number">Latest</th>
                    <th>Checked</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((monitor) => (
                    <MonitorRow key={monitor.id} monitor={monitor} />
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
