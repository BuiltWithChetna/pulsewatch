import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import ConfirmButton from '../components/ConfirmButton.jsx';
import { ErrorNotice, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';
import { formatDateTime } from '../utils/format.js';

const HOUR_MS = 60 * 60 * 1000;

async function loadData() {
  const [{ maintenance }, { monitors }] = await Promise.all([
    api.get('/maintenance'),
    api.get('/monitors'),
  ]);
  return { maintenance, monitors };
}

/** The format of <input type="datetime-local">, which has no time zone: local time. */
function toLocalInput(date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** An empty input stays empty, so the server can say what is missing. */
const toIso = (localInput) => (localInput ? new Date(localInput).toISOString() : '');

const emptyForm = () => ({
  monitors: [],
  startsAt: toLocalInput(new Date()),
  endsAt: toLocalInput(new Date(Date.now() + HOUR_MS)),
  note: '',
});

function stateOf({ startsAt, endsAt }) {
  const now = new Date();
  if (new Date(endsAt) <= now) return 'Finished';
  return new Date(startsAt) <= now ? 'In progress' : 'Planned';
}

function ScheduleForm({ monitors, onAdded }) {
  const [form, setForm] = useState(emptyForm);
  const { submit, busy, error, fields } = useSubmit(async () => {
    await api.post('/maintenance', {
      ...form,
      startsAt: toIso(form.startsAt),
      endsAt: toIso(form.endsAt),
    });
    setForm(emptyForm());
    await onAdded();
  });
  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });
  const toggle = (id) =>
    setForm({
      ...form,
      monitors: form.monitors.includes(id)
        ? form.monitors.filter((other) => other !== id)
        : [...form.monitors, id],
    });

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>Plan maintenance</h2>
      <ErrorNotice error={error} />
      <fieldset>
        <legend>Monitors</legend>
        {fields.monitors && <p className="field-error">{fields.monitors}</p>}
        <div className="choices">
          {monitors.map((monitor) => (
            <label key={monitor.id} className="checkbox">
              <input
                type="checkbox"
                checked={form.monitors.includes(monitor.id)}
                onChange={() => toggle(monitor.id)}
              />
              {monitor.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="form-row">
        <Field label="Starts" error={fields.startsAt}>
          {(props) => <input {...props} {...bind('startsAt')} type="datetime-local" />}
        </Field>
        <Field label="Ends" error={fields.endsAt}>
          {(props) => <input {...props} {...bind('endsAt')} type="datetime-local" />}
        </Field>
      </div>
      <Field label="Note" error={fields.note} hint="Optional. Shown on public status pages.">
        {(props) => <input {...props} {...bind('note')} />}
      </Field>
      <div>
        <button type="submit" className="button button-primary" disabled={busy}>
          Plan maintenance
        </button>
      </div>
    </form>
  );
}

export default function Maintenance() {
  usePageTitle('Maintenance');
  const { isAdmin } = useAuth();
  const { data, error, loading, reload } = useApi(loadData);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Maintenance</h1>
          <p className="muted">
            During maintenance, failures send no alerts and do not count against uptime.
          </p>
        </div>
      </div>
      {loading && <Loading />}
      <ErrorNotice error={error} onRetry={reload} />
      {data && (
        <section className="card">
          {data.maintenance.length === 0 ? (
            <p className="muted">Nothing is planned.</p>
          ) : (
            <ul className="list">
              {data.maintenance.map((window) => {
                const state = stateOf(window);
                const action = state === 'In progress' ? 'End now' : 'Delete';
                return (
                  <li key={window.id}>
                    <div>
                      <strong>{window.monitors.map((monitor) => monitor.name).join(', ')}</strong>
                      <p className="muted small">
                        {state}: {formatDateTime(window.startsAt)} to{' '}
                        {formatDateTime(window.endsAt)}
                      </p>
                      {window.note && <p className="small">{window.note}</p>}
                    </div>
                    {isAdmin && (
                      <ConfirmButton
                        label={action}
                        title={`${action === 'End now' ? 'End' : 'Delete'} this maintenance?`}
                        message={
                          action === 'End now'
                            ? 'Alerts start again with the next check.'
                            : 'It is removed from this list.'
                        }
                        onConfirm={async () => {
                          await api.delete(`/maintenance/${window.id}`);
                          await reload();
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {isAdmin && data && <ScheduleForm monitors={data.monitors} onAdded={reload} />}
    </>
  );
}
