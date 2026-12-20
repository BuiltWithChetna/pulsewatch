import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import ConfirmButton from '../components/ConfirmButton.jsx';
import { ErrorNotice, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';
import { formatDateTime } from '../utils/format.js';
import { PHASES } from '../utils/phases.js';

const NEW_PAGE = { title: '', slug: '', description: '', monitors: [], published: true };
const NEW_UPDATE = { title: '', message: '', phase: 'investigating' };

/** The chosen monitors, in the order in which the page shows them. */
function MonitorPicker({ selected, monitors, onChange }) {
  const nameById = new Map(monitors.map((monitor) => [monitor.id, monitor.name]));
  const available = monitors.filter((monitor) => !selected.includes(monitor.id));

  const moveUp = (index) => {
    const next = [...selected];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    onChange(next);
  };

  return (
    <>
      {selected.length > 0 && (
        <ul className="list">
          {selected.map((id, index) => (
            <li key={id}>
              <div>{nameById.get(id)}</div>
              <div className="actions">
                <button
                  type="button"
                  className="button button-small"
                  aria-label={`Move ${nameById.get(id)} up`}
                  disabled={index === 0}
                  onClick={() => moveUp(index)}
                >
                  Move up
                </button>
                <button
                  type="button"
                  className="button button-small"
                  aria-label={`Remove ${nameById.get(id)}`}
                  onClick={() => onChange(selected.filter((other) => other !== id))}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <select
        aria-label="Add a monitor"
        value=""
        disabled={available.length === 0}
        onChange={(event) => onChange([...selected, event.target.value])}
      >
        <option value="" disabled>
          {available.length === 0 ? 'All monitors are on the page' : 'Add a monitor…'}
        </option>
        {available.map((monitor) => (
          <option key={monitor.id} value={monitor.id}>
            {monitor.name}
          </option>
        ))}
      </select>
    </>
  );
}

function Updates({ pageId, updates, onChanged }) {
  const [form, setForm] = useState(NEW_UPDATE);
  const path = `/status-pages/${pageId}/updates`;
  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });

  const create = useSubmit(async () => {
    await api.post(path, form);
    setForm(NEW_UPDATE);
    await onChanged();
  });
  const [change, setChange] = useState(null);
  const applyChange = useSubmit(async () => {
    await api.patch(`${path}/${change.id}`, { phase: change.phase });
    setChange(null);
    await onChanged();
  });

  return (
    <section className="card">
      <div>
        <h2>Updates for visitors</h2>
        <p className="muted small">Tell people what is going on. Resolved updates move to the end.</p>
      </div>
      <form className="form" onSubmit={create.submit} noValidate>
        <ErrorNotice error={create.error} />
        <div className="form-row">
          <Field label="Update title" error={create.fields.title}>
            {(props) => <input {...props} {...bind('title')} />}
          </Field>
          <Field label="Phase" error={create.fields.phase}>
            {(props) => (
              <select {...props} {...bind('phase')}>
                {PHASES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <Field label="Message" error={create.fields.message}>
          {(props) => <textarea {...props} {...bind('message')} />}
        </Field>
        <div>
          <button type="submit" className="button button-primary" disabled={create.busy}>
            Post update
          </button>
        </div>
      </form>

      <ErrorNotice error={applyChange.error} />
      {updates.length > 0 && (
        <ul className="list">
          {updates.map((update) => {
            const editing = change?.id === update.id;
            return (
              <li key={update.id}>
                <div>
                  <strong>{update.title}</strong>
                  <p className="message">{update.message}</p>
                  <p className="muted small">{formatDateTime(update.createdAt)}</p>
                </div>
                <div className="actions">
                  <select
                    aria-label={`Phase of ${update.title}`}
                    value={editing ? change.phase : update.phase}
                    onChange={(event) => setChange({ id: update.id, phase: event.target.value })}
                  >
                    {PHASES.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {editing && change.phase !== update.phase && (
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={applyChange.busy}
                      onClick={applyChange.submit}
                    >
                      Save phase
                    </button>
                  )}
                  <ConfirmButton
                    label="Delete"
                    title={`Delete "${update.title}"?`}
                    message="Visitors will no longer see this update."
                    onConfirm={async () => {
                      await api.delete(`${path}/${update.id}`);
                      await onChanged();
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PageForm({ id, initial, monitors, onSaved }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ ...NEW_PAGE, ...initial });
  const [saved, setSaved] = useState(false);
  const set = (change) => {
    setSaved(false);
    setForm((current) => ({ ...current, ...change }));
  };
  const bind = (name) => ({
    value: form[name],
    onChange: (event) => set({ [name]: event.target.value }),
  });

  const { submit, busy, error, fields } = useSubmit(async () => {
    const { title, slug, description, published, monitors: selected } = form;
    const body = { title, slug, description, published, monitors: selected };
    if (id) {
      await api.patch(`/status-pages/${id}`, body);
      await onSaved();
      setSaved(true);
    } else {
      const { page } = await api.post('/status-pages', body);
      navigate(`/status-pages/${page.id}`, { replace: true });
    }
  });

  return (
    <form className="card" onSubmit={submit} noValidate>
      <ErrorNotice error={error} />
      <div className="form-row">
        <Field label="Title" error={fields.title}>
          {(props) => <input {...props} {...bind('title')} placeholder="Acme status" />}
        </Field>
        <Field
          label="Page address"
          error={fields.slug}
          hint={`${window.location.origin}/status/${form.slug || '…'}`}
        >
          {(props) => <input {...props} {...bind('slug')} placeholder="acme" />}
        </Field>
      </div>
      <Field label="Description" error={fields.description} hint="Optional">
        {(props) => <input {...props} {...bind('description')} />}
      </Field>
      <fieldset>
        <legend>Monitors on this page</legend>
        <p className="hint">Visitors see the name of each monitor, but never its address.</p>
        {fields.monitors && <p className="field-error">{fields.monitors}</p>}
        <MonitorPicker
          selected={form.monitors}
          monitors={monitors}
          onChange={(selected) => set({ monitors: selected })}
        />
      </fieldset>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={form.published}
          onChange={(event) => set({ published: event.target.checked })}
        />
        Published. Anyone with the address can see this page.
      </label>
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={busy}>
          {id ? 'Save changes' : 'Create page'}
        </button>
        {saved && <span role="status">Saved</span>}
      </div>
    </form>
  );
}

export default function StatusPageEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const load = useCallback(async () => {
    const [{ monitors }, saved] = await Promise.all([
      api.get('/monitors'),
      id ? api.get(`/status-pages/${id}`) : null,
    ]);
    return { monitors, page: saved?.page, updates: saved?.updates };
  }, [id]);
  const { data, error, loading, reload } = useApi(load);
  const title = id ? 'Edit status page' : 'Add status page';
  usePageTitle(title);

  return (
    <>
      <div className="page-header">
        <h1>{title}</h1>
        <div className="actions">
          {data?.page?.published && (
            <a className="button" href={`/status/${data.page.slug}`}>
              Open page
            </a>
          )}
          {id && data && (
            <ConfirmButton
              label="Delete"
              title={`Delete ${data.page.title}?`}
              message="The page and its updates are deleted. The monitors stay."
              onConfirm={async () => {
                await api.delete(`/status-pages/${id}`);
                navigate('/status-pages', { replace: true });
              }}
            />
          )}
          <Link className="button" to="/status-pages">
            Back
          </Link>
        </div>
      </div>
      {loading && <Loading />}
      <ErrorNotice error={error} onRetry={reload} />
      {data && <PageForm id={id} initial={data.page} monitors={data.monitors} onSaved={reload} />}
      {id && data && <Updates pageId={id} updates={data.updates} onChanged={reload} />}
    </>
  );
}
