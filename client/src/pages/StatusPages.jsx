import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { EmptyState, ErrorNotice, Loading } from '../components/Feedback.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';

const loadPages = () => api.get('/status-pages');

export default function StatusPages() {
  usePageTitle('Status pages');
  const { isAdmin } = useAuth();
  const { data, error, loading, reload } = useApi(loadPages);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Status pages</h1>
          <p className="muted">Show your users what is working, without giving them an account.</p>
        </div>
        {isAdmin && (
          <Link className="button button-primary" to="/status-pages/new">
            Add status page
          </Link>
        )}
      </div>
      {loading && <Loading />}
      <ErrorNotice error={error} onRetry={reload} />
      {data?.pages.length === 0 && (
        <EmptyState title="No status pages yet">
          <p>A status page shows the state and the 90 day history of the monitors you choose.</p>
        </EmptyState>
      )}
      {data?.pages.length > 0 && (
        <section className="card">
          <ul className="list">
            {data.pages.map((page) => (
              <li key={page.id}>
                <div>
                  <strong>{page.title}</strong>
                  <p className="muted small">
                    /status/{page.slug}, {page.monitors.length}{' '}
                    {page.monitors.length === 1 ? 'monitor' : 'monitors'},{' '}
                    {page.published ? 'published' : 'not published'}
                  </p>
                </div>
                <div className="actions">
                  {page.published && (
                    <a className="button button-small" href={`/status/${page.slug}`}>
                      Open
                    </a>
                  )}
                  {isAdmin && (
                    <Link className="button button-small" to={`/status-pages/${page.id}`}>
                      Edit
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
