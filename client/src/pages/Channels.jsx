import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import ConfirmButton from '../components/ConfirmButton.jsx';
import { ErrorNotice, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';

const KINDS = { slack: 'Slack', discord: 'Discord', webhook: 'Webhook' };
const EMPTY = { name: '', kind: 'slack', url: '' };

const loadChannels = () => api.get('/channels');

function AddChannel({ onAdded }) {
  const [form, setForm] = useState(EMPTY);
  const { submit, busy, error, fields } = useSubmit(async () => {
    await api.post('/channels', form);
    setForm(EMPTY);
    await onAdded();
  });
  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>Add a channel</h2>
      <ErrorNotice error={error} />
      <div className="form-row">
        <Field label="Name" error={fields.name}>
          {(props) => <input {...props} {...bind('name')} placeholder="On-call team" />}
        </Field>
        <Field label="Type" error={fields.kind}>
          {(props) => (
            <select {...props} {...bind('kind')}>
              {Object.entries(KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field
        label="Webhook address"
        error={fields.url}
        hint="Create an incoming webhook in Slack or Discord and paste its address. It is hidden after saving."
      >
        {(props) => <input {...props} {...bind('url')} type="url" autoComplete="off" />}
      </Field>
      <div>
        <button type="submit" className="button button-primary" disabled={busy}>
          Add channel
        </button>
      </div>
    </form>
  );
}

function ChannelItem({ channel, isAdmin, onChanged }) {
  const [sent, setSent] = useState(false);
  const test = useSubmit(async () => {
    setSent(false);
    await api.post(`/channels/${channel.id}/test`);
    setSent(true);
  });

  return (
    <li>
      <div>
        <strong>{channel.name}</strong>
        <p className="muted small">
          {KINDS[channel.kind]}, {channel.url}
        </p>
        {sent && (
          <p className="small" role="status">
            Test message delivered.
          </p>
        )}
        {test.error && (
          <p className="field-error" role="alert">
            {test.error.message}
          </p>
        )}
      </div>
      {isAdmin && (
        <div className="actions">
          <button type="button" className="button" onClick={test.submit} disabled={test.busy}>
            {test.busy ? 'Sending…' : 'Send test'}
          </button>
          <ConfirmButton
            label="Delete"
            title={`Delete ${channel.name}?`}
            message="Monitors that use this channel will no longer send alerts to it."
            onConfirm={async () => {
              await api.delete(`/channels/${channel.id}`);
              await onChanged();
            }}
          />
        </div>
      )}
    </li>
  );
}

export default function Channels() {
  usePageTitle('Channels');
  const { isAdmin } = useAuth();
  const { data, error, loading, reload } = useApi(loadChannels);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Channels</h1>
          <p className="muted">
            Where alerts are sent when a monitor goes down or recovers. Choose channels when you edit
            a monitor.
          </p>
        </div>
      </div>
      {loading && <Loading />}
      <ErrorNotice error={error} onRetry={reload} />
      {data && (
        <section className="card">
          {data.channels.length === 0 ? (
            <p className="muted">No channels yet.</p>
          ) : (
            <ul className="list">
              {data.channels.map((channel) => (
                <ChannelItem
                  key={channel.id}
                  channel={channel}
                  isAdmin={isAdmin}
                  onChanged={reload}
                />
              ))}
            </ul>
          )}
        </section>
      )}
      {isAdmin && <AddChannel onAdded={reload} />}
    </>
  );
}
