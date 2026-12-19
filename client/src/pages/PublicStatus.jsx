import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { EmptyState, ErrorNotice, Loading } from '../components/Feedback.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import UptimeBars from '../components/UptimeBars.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { formatAgo, formatDateTime, formatUptime } from '../utils/format.js';
import { phaseLabel } from '../utils/phases.js';

const POLL_MS = 30_000;

const HEADLINES = {
  operational: { status: 'up', text: 'All systems are working' },
  partial_outage: { status: 'down', text: 'Some systems are down' },
  major_outage: { status: 'down', text: 'All systems are down' },
  maintenance: { status: 'maintenance', text: 'Maintenance is in progress' },
  unknown: { status: 'pending', text: 'No status available yet' },
};

const MONITOR_LABELS = { up: 'Working', paused: 'Not monitored', pending: 'No data yet' };

function MaintenanceNotice({ window }) {
  const inProgress = new Date(window.startsAt) <= new Date();
  return (
    <article className="notice notice-warning">
      <div>
        <h3>{inProgress ? 'Maintenance in progress' : 'Planned maintenance'}</h3>
        {window.note && <p>{window.note}</p>}
        <p className="small">
          {window.monitors.join(', ')}. {formatDateTime(window.startsAt)} to{' '}
          {formatDateTime(window.endsAt)}
        </p>
      </div>
    </article>
  );
}

function Update({ update }) {
  return (
    <article className="stack">
      <h3>{update.title}</h3>
      <p className="message">{update.message}</p>
      <p className="muted small">
        {phaseLabel(update.phase)}, updated {formatDateTime(update.updatedAt)}
      </p>
    </article>
  );
}

function StatusContent({ data }) {
  const headline = HEADLINES[data.overall];
  return (
    <>
      <header className="stack">
        <h1>{data.title}</h1>
        {data.description && <p className="muted">{data.description}</p>}
      </header>

      <p className={`headline headline-${headline.status}`}>
        <StatusBadge status={headline.status} label={headline.text} />
      </p>

      {data.maintenance.map((window) => (
        <MaintenanceNotice key={`${window.startsAt}${window.endsAt}`} window={window} />
      ))}

      {data.activeUpdates.length > 0 && (
        <section className="card">
          <h2>Current updates</h2>
          {data.activeUpdates.map((update) => (
            <Update key={update.createdAt} update={update} />
          ))}
        </section>
      )}

      <section className="card">
        {data.monitors.length === 0 && <p className="muted">This page has no monitors yet.</p>}
        {data.monitors.map((monitor, index) => (
          // Names may repeat, and the public data contains no ids on purpose.
          <article key={`${monitor.name}${index}`} className="public-monitor">
            <div className="card-header">
              <h2>{monitor.name}</h2>
              <StatusBadge status={monitor.status} label={MONITOR_LABELS[monitor.status]} />
            </div>
            <UptimeBars name={monitor.name} days={monitor.days} uptime={monitor.uptime} />
            <p className="small">
              {monitor.uptime === null
                ? 'No uptime data yet'
                : `${formatUptime(monitor.uptime)} uptime over 90 days`}
            </p>
          </article>
        ))}
        <ul className="legend" aria-label="Meaning of the bars">
          <li>
            <span className="bar-fill bar-good" /> 99.9% or more
          </li>
          <li>
            <span className="bar-fill bar-warning" /> 95% or more
          </li>
          <li>
            <span className="bar-fill bar-critical" /> Less than 95%
          </li>
          <li>
            <span className="bar-fill bar-none" /> No data
          </li>
        </ul>
      </section>

      <section className="card">
        <h2>Past updates</h2>
        {data.pastUpdates.length === 0 && (
          <p className="muted">Nothing to report in the last 30 days.</p>
        )}
        {data.pastUpdates.map((update) => (
          <Update key={update.createdAt} update={update} />
        ))}
      </section>
    </>
  );
}

/** The page visitors see. Works without an account. */
export default function PublicStatus() {
  const { slug } = useParams();
  const load = useCallback(() => api.get(`/public/status/${encodeURIComponent(slug)}`), [slug]);
  const { data, error, loading, reload } = useApi(load, POLL_MS);
  usePageTitle(data?.title ?? 'Status');

  const notFound = error?.status === 404;
  return (
    <main className="page page-public">
      {loading && <Loading />}
      {notFound && (
        <EmptyState title="There is no status page here">
          <p>Check the address, or ask the team that gave it to you.</p>
        </EmptyState>
      )}
      {!notFound && (
        <>
          <ErrorNotice error={error} onRetry={reload} />
          {data && <StatusContent data={data} />}
        </>
      )}
      <footer className="public-footer">
        <span className="muted small">
          {data && `Updated ${formatAgo(data.generatedAt)}. `}Powered by PulseWatch
        </span>
        <ThemeToggle />
      </footer>
    </main>
  );
}
