import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorNotice, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';
import { formatInterval } from '../utils/format.js';

const INTERVALS = [30, 60, 120, 300, 600, 900, 1800, 3600];

const NEW_MONITOR = {
  name: '',
  url: 'https://',
  method: 'GET',
  headers: [],
  expectedStatus: { min: 200, max: 299 },
  keyword: '',
  intervalSec: 60,
  timeoutMs: 10_000,
  failThreshold: 2,
  recoverThreshold: 1,
  tags: [],
  channels: [],
};

let lastRowKey = 0;
function newRowKey() {
  lastRowKey += 1;
  return lastRowKey;
}

/** Inputs hold text, so numbers and lists are converted here and back in toRequest. */
function toForm(monitor) {
  return {
    ...monitor,
    // Rows need a key that stays the same while the header's name is typed.
    headers: monitor.headers.map((header) => ({ ...header, key: newRowKey() })),
    statusMin: String(monitor.expectedStatus.min),
    statusMax: String(monitor.expectedStatus.max),
    timeoutSec: String(monitor.timeoutMs / 1000),
    failThreshold: String(monitor.failThreshold),
    recoverThreshold: String(monitor.recoverThreshold),
    tags: monitor.tags.join(', '),
  };
}

/** An empty input becomes null, which the server answers with "Enter a number". */
const toNumber = (text) => (text.trim() === '' ? null : Number(text));

function toRequest(form) {
  const timeoutSec = toNumber(form.timeoutSec);
  return {
    name: form.name,
    url: form.url,
    method: form.method,
    headers: form.headers.map(({ name, value }) => ({ name, value })),
    expectedStatus: { min: toNumber(form.statusMin), max: toNumber(form.statusMax) },
    keyword: form.keyword,
    intervalSec: Number(form.intervalSec),
    timeoutMs: timeoutSec === null ? null : Math.round(timeoutSec * 1000),
    failThreshold: toNumber(form.failThreshold),
    recoverThreshold: toNumber(form.recoverThreshold),
    tags: form.tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
    channels: form.channels,
  };
}

/** The message for a list, whether it is about the list or one of its entries. */
function listError(fields, name) {
  const path = Object.keys(fields).find((key) => key === name || key.startsWith(`${name}.`));
  return path && fields[path];
}

function HeaderFields({ headers, fields, onChange }) {
  const update = (index, change) =>
    onChange(headers.map((header, i) => (i === index ? { ...header, ...change } : header)));

  return (
    <fieldset>
      <legend>Request headers</legend>
      <p className="hint">Saved values are hidden. Changing the site means entering them again.</p>
      {fields.headers && <p className="field-error">{fields.headers}</p>}
      {headers.map((header, index) => (
        <div className="row" key={header.key}>
          <Field label="Header" error={fields[`headers.${index}.name`]}>
            {(props) => (
              <input
                {...props}
                value={header.name}
                onChange={(event) => update(index, { name: event.target.value })}
              />
            )}
          </Field>
          <Field label="Value" error={fields[`headers.${index}.value`]}>
            {(props) => (
              <input
                {...props}
                value={header.value}
                autoComplete="off"
                // A hidden value cannot be edited in part, so select all of it.
                onFocus={(event) => event.target.select()}
                onChange={(event) => update(index, { value: event.target.value })}
              />
            )}
          </Field>
          <button
            type="button"
            className="button row-button"
            aria-label={`Remove header ${header.name}`}
            onClick={() => onChange(headers.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className="button button-small"
          onClick={() => onChange([...headers, { key: newRowKey(), name: '', value: '' }])}
        >
          Add header
        </button>
      </div>
    </fieldset>
  );
}

function Editor({ id, initial, channels }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(() => toForm(initial));
  const set = (change) => setForm((current) => ({ ...current, ...change }));
  const bind = (name) => ({
    value: form[name],
    onChange: (event) => set({ [name]: event.target.value }),
  });

  const { submit, busy, error, fields } = useSubmit(async () => {
    const body = toRequest(form);
    const { monitor } = id
      ? await api.patch(`/monitors/${id}`, body)
      : await api.post('/monitors', body);
    navigate(`/monitors/${monitor.id}`, { replace: Boolean(id) });
  });

  const toggleChannel = (channelId) =>
    set({
      channels: form.channels.includes(channelId)
        ? form.channels.filter((other) => other !== channelId)
        : [...form.channels, channelId],
    });

  // A value set through the API may not be in the list. Keep it selectable.
  const intervals = INTERVALS.includes(initial.intervalSec)
    ? INTERVALS
    : [initial.intervalSec, ...INTERVALS];

  return (
    <form className="form" onSubmit={submit} noValidate>
      <section className="card">
        <h2>What to check</h2>
        <Field label="Name" error={fields.name}>
          {(props) => <input {...props} {...bind('name')} placeholder="Online shop" />}
        </Field>
        <Field label="Address" error={fields.url}>
          {(props) => <input {...props} {...bind('url')} type="url" />}
        </Field>
        <div className="form-row">
          <Field label="Check every" error={fields.intervalSec}>
            {(props) => (
              <select {...props} {...bind('intervalSec')}>
                {intervals.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {formatInterval(seconds)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Timeout in seconds" error={fields.timeoutMs} hint="1 to 30">
            {(props) => <input {...props} {...bind('timeoutSec')} inputMode="decimal" />}
          </Field>
        </div>
        <Field label="Tags" error={listError(fields, 'tags')} hint="Separated by commas">
          {(props) => <input {...props} {...bind('tags')} placeholder="production, api" />}
        </Field>
      </section>

      <section className="card">
        <h2>What counts as working</h2>
        <div className="form-row">
          <Field
            label="Lowest status code"
            error={fields['expectedStatus.min'] ?? fields.expectedStatus}
          >
            {(props) => <input {...props} {...bind('statusMin')} inputMode="numeric" />}
          </Field>
          <Field label="Highest status code" error={fields['expectedStatus.max']}>
            {(props) => <input {...props} {...bind('statusMax')} inputMode="numeric" />}
          </Field>
        </div>
        <Field
          label="Text the response must contain"
          error={fields.keyword}
          hint="Optional. Upper and lower case matter."
        >
          {(props) => <input {...props} {...bind('keyword')} />}
        </Field>
        <div className="form-row">
          <Field
            label="Failures before it is down"
            error={fields.failThreshold}
            hint="In a row. 2 or more ignores short hiccups."
          >
            {(props) => <input {...props} {...bind('failThreshold')} inputMode="numeric" />}
          </Field>
          <Field
            label="Successes before it is up again"
            error={fields.recoverThreshold}
            hint="In a row"
          >
            {(props) => <input {...props} {...bind('recoverThreshold')} inputMode="numeric" />}
          </Field>
        </div>
      </section>

      <section className="card">
        <h2>Request</h2>
        <Field label="Method" error={fields.method}>
          {(props) => (
            <select {...props} {...bind('method')}>
              <option>GET</option>
              <option>HEAD</option>
              <option>POST</option>
            </select>
          )}
        </Field>
        <HeaderFields
          headers={form.headers}
          fields={fields}
          onChange={(headers) => set({ headers })}
        />
      </section>

      <section className="card">
        <fieldset>
          <legend>Who to notify</legend>
          {fields.channels && <p className="field-error">{fields.channels}</p>}
          {channels.length === 0 ? (
            <p className="muted">
              There are no channels yet. An admin can <Link to="/channels">add one</Link>.
            </p>
          ) : (
            <div className="choices">
              {channels.map((channel) => (
                <label key={channel.id} className="checkbox">
                  <input
                    type="checkbox"
                    checked={form.channels.includes(channel.id)}
                    onChange={() => toggleChannel(channel.id)}
                  />
                  {channel.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      </section>

      <ErrorNotice error={error} />
      <div className="actions">
        <button type="submit" className="button button-primary" disabled={busy}>
          {id ? 'Save changes' : 'Add monitor'}
        </button>
        <Link className="button" to={id ? `/monitors/${id}` : '/'}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

/** Used for both adding and editing. Loads everything first, then shows the form. */
export default function MonitorForm() {
  const { id } = useParams();
  const load = useCallback(async () => {
    const [{ channels }, saved] = await Promise.all([
      api.get('/channels'),
      id ? api.get(`/monitors/${id}`) : null,
    ]);
    return { channels, monitor: saved?.monitor ?? NEW_MONITOR };
  }, [id]);
  const { data, error, loading, reload } = useApi(load);

  const title = id ? 'Edit monitor' : 'Add monitor';
  usePageTitle(title);

  return (
    <>
      <div className="page-header">
        <h1>{title}</h1>
      </div>
      {loading && <Loading />}
      <ErrorNotice error={error} onRetry={reload} />
      {data && <Editor id={id} initial={data.monitor} channels={data.channels} />}
    </>
  );
}
