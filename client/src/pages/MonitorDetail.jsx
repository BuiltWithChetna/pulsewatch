import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import ConfirmButton from '../components/ConfirmButton.jsx';
import { ErrorNotice, Loading } from '../components/Feedback.jsx';
import LatencyChart from '../components/LatencyChart.jsx';
import StatTile from '../components/StatTile.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useCheckHistory } from '../hooks/useCheckHistory.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';
import {
  daysUntil,
  formatAgo,
  formatDateTime,
  formatDuration,
  formatInterval,
  formatLatency,
  formatUptime,
} from '../utils/format.js';

const POLL_MS = 10_000;
const STATS_POLL_MS = 60_000;
const RANGES = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

function SslTile({ expiresAt }) {
  const days = daysUntil(expiresAt);
  return (
    <StatTile
      label="SSL certificate"
      value={days < 0 ? 'Expired' : `${days} ${days === 1 ? 'day' : 'days'} left`}
      note={formatDateTime(expiresAt)}
    />
  );
}

function Outages({ outages }) {
  if (outages.length === 0) return <p className="muted">No outages recorded.</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Started</th>
            <th>Duration</th>
            <th>First error</th>
            <th className="number">Failed checks</th>
          </tr>
        </thead>
        <tbody>
          {outages.map((outage) => (
            <tr key={outage.id}>
              <td>{formatDateTime(outage.startedAt)}</td>
              <td>
                {formatDuration(outage.startedAt, outage.resolvedAt)}
                {outage.open && ', ongoing'}
              </td>
              <td>{outage.firstError}</td>
              <td className="number">{outage.failedChecks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Checks({ history }) {
  const older = useSubmit(history.loadOlder);
  if (history.loading) return <Loading />;
  if (history.checks.length === 0) return <p className="muted">No checks yet.</p>;
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Result</th>
              <th>Time</th>
              <th className="number">Status code</th>
              <th className="number">Latency</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {history.checks.map((check) => (
              <tr key={check.id}>
                <td>
                  <StatusBadge
                    status={check.ok ? 'up' : 'down'}
                    label={check.ok ? 'OK' : 'Failed'}
                  />
                </td>
                <td>{formatDateTime(check.at)}</td>
                <td className="number">{check.statusCode ?? '–'}</td>
                <td className="number">
                  {check.latencyMs === null ? '–' : formatLatency(check.latencyMs)}
                </td>
                <td>
                  {check.error}
                  {check.maintenance && <span className="tag">Maintenance</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNotice error={older.error ?? history.error} />
      {history.hasOlder && (
        <button type="button" className="button" onClick={older.submit} disabled={older.busy}>
          Load older checks
        </button>
      )}
    </>
  );
}

function MonitorView({ id }) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [range, setRange] = useState('24h');

  const loadMonitor = useCallback(() => api.get(`/monitors/${id}`), [id]);
  const loadOutages = useCallback(() => api.get(`/monitors/${id}/outages`), [id]);
  const loadStats = useCallback(
    () => api.get(`/monitors/${id}/stats?range=${range}&tz=${encodeURIComponent(TIME_ZONE)}`),
    [id, range],
  );
  const monitorRequest = useApi(loadMonitor, POLL_MS);
  const outages = useApi(loadOutages, POLL_MS);
  const stats = useApi(loadStats, STATS_POLL_MS);
  const history = useCheckHistory(id, POLL_MS);

  const reloadAll = () =>
    Promise.all([monitorRequest, outages, stats, history].map((request) => request.reload()));

  const check = useSubmit(async () => {
    await api.post(`/monitors/${id}/check-now`);
    await reloadAll();
  });
  const monitor = monitorRequest.data?.monitor;
  const togglePause = useSubmit(async () => {
    await api.post(`/monitors/${id}/${monitor.paused ? 'resume' : 'pause'}`);
    await reloadAll();
  });

  usePageTitle(monitor?.name);
  if (monitorRequest.loading) return <Loading />;
  if (!monitor) {
    return <ErrorNotice error={monitorRequest.error} onRetry={monitorRequest.reload} />;
  }

  return (
    <>
      <div className="page-header">
        <div className="stack">
          <h1>{monitor.name}</h1>
          <p className="muted url">
            {monitor.method} {monitor.url}
          </p>
          <p className="actions">
            <StatusBadge status={monitor.status} />
            <span className="muted">
              Every {formatInterval(monitor.intervalSec)}, last checked{' '}
              {formatAgo(monitor.lastCheckedAt)}
            </span>
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button button-primary"
            onClick={check.submit}
            disabled={check.busy || monitor.paused}
          >
            {check.busy ? 'Checking…' : 'Check now'}
          </button>
          <button
            type="button"
            className="button"
            onClick={togglePause.submit}
            disabled={togglePause.busy}
          >
            {monitor.paused ? 'Resume' : 'Pause'}
          </button>
          <Link className="button" to={`/monitors/${id}/edit`}>
            Edit
          </Link>
          {isAdmin && (
            <ConfirmButton
              label="Delete"
              title={`Delete ${monitor.name}?`}
              message="Its checks, outages and uptime history are deleted too. This cannot be undone."
              onConfirm={async () => {
                await api.delete(`/monitors/${id}`);
                navigate('/', { replace: true });
              }}
            />
          )}
        </div>
      </div>

      <ErrorNotice error={check.error ?? togglePause.error} />
      <ErrorNotice error={monitorRequest.error} onRetry={reloadAll} />
      {monitor.lastError && !monitor.paused && (
        <p className="notice notice-error">Latest check: {monitor.lastError}</p>
      )}

      <ErrorNotice error={stats.error} onRetry={stats.reload} />
      {stats.data && (
        <>
          <dl className="tiles">
            <StatTile label="Uptime, 24 hours" value={formatUptime(stats.data.uptime['24h'])} />
            <StatTile label="Uptime, 7 days" value={formatUptime(stats.data.uptime['7d'])} />
            <StatTile label="Uptime, 30 days" value={formatUptime(stats.data.uptime['30d'])} />
            {monitor.sslExpiresAt && <SslTile expiresAt={monitor.sslExpiresAt} />}
          </dl>

          <section className="card">
            <div className="card-header">
              <div>
                <h2>Latency</h2>
                <p className="muted small">
                  Average of successful checks: {formatLatency(stats.data.avgLatencyMs)}
                </p>
              </div>
              <div className="segmented" role="group" aria-label="Period">
                {RANGES.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={range === value}
                    onClick={() => setRange(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <LatencyChart series={stats.data.series} range={stats.data.range} />
          </section>
        </>
      )}

      <section className="card">
        <h2>Outages</h2>
        <ErrorNotice error={outages.error} onRetry={outages.reload} />
        {outages.data && <Outages outages={outages.data.outages} />}
      </section>

      <section className="card">
        <h2>Recent checks</h2>
        <Checks history={history} />
      </section>
    </>
  );
}

/** The key gives every monitor its own component, so no data of another one lingers. */
export default function MonitorDetail() {
  const { id } = useParams();
  return <MonitorView key={id} id={id} />;
}
