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

const EMPTY = { name: '', email: '', password: '', role: 'member' };

const loadUsers = () => api.get('/users');

function AddMember({ onAdded }) {
  const [form, setForm] = useState(EMPTY);
  const { submit, busy, error, fields } = useSubmit(async () => {
    await api.post('/users', form);
    setForm(EMPTY);
    await onAdded();
  });
  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });

  return (
    <form className="card" onSubmit={submit} noValidate>
      <div>
        <h2>Add someone</h2>
        <p className="muted small">
          No email is sent. Give them the temporary password yourself, and ask them to change it
          under Account.
        </p>
      </div>
      <ErrorNotice error={error} />
      <div className="form-row">
        <Field label="Name" error={fields.name}>
          {(props) => <input {...props} {...bind('name')} autoComplete="off" />}
        </Field>
        <Field label="Email" error={fields.email}>
          {(props) => <input {...props} {...bind('email')} type="email" autoComplete="off" />}
        </Field>
      </div>
      <div className="form-row">
        <Field label="Temporary password" error={fields.password} hint="At least 8 characters">
          {(props) => (
            <input {...props} {...bind('password')} type="password" autoComplete="new-password" />
          )}
        </Field>
        <Field label="Role" error={fields.role} hint="Only admins can delete and manage settings.">
          {(props) => (
            <select {...props} {...bind('role')}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          )}
        </Field>
      </div>
      <div>
        <button type="submit" className="button button-primary" disabled={busy}>
          Add to team
        </button>
      </div>
    </form>
  );
}

function ResetPassword({ user }) {
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { submit, busy, error, fields } = useSubmit(async () => {
    setDone(false);
    await api.patch(`/users/${user.id}`, { password });
    setPassword('');
    setDone(true);
  });

  return (
    <details>
      <summary>Reset password</summary>
      <form className="row" onSubmit={submit} noValidate>
        <Field
          label={`New temporary password for ${user.name}`}
          error={fields.password ?? error?.message}
          hint={done ? 'Saved. They have been signed out.' : undefined}
        >
          {(props) => (
            <input
              {...props}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
        </Field>
        <button type="submit" className="button row-button" disabled={busy}>
          Save
        </button>
      </form>
    </details>
  );
}

function TeamMember({ user, onChanged }) {
  const { user: me, refresh } = useAuth();
  const isMe = user.id === me.id;
  const otherRole = user.role === 'admin' ? 'member' : 'admin';

  return (
    <li>
      <div>
        <strong>{user.name}</strong> {isMe && <span className="tag">You</span>}
        <p className="muted small">
          {user.email}, {user.role} since {formatDateTime(user.createdAt)}
        </p>
        {!isMe && <ResetPassword user={user} />}
      </div>
      <div className="actions">
        <ConfirmButton
          className="button"
          label={`Make ${otherRole}`}
          title={`Make ${user.name} ${otherRole === 'admin' ? 'an admin' : 'a member'}?`}
          message={
            otherRole === 'admin'
              ? 'Admins can manage the team and delete anything.'
              : 'Members can no longer manage the team or delete monitors.'
          }
          onConfirm={async () => {
            await api.patch(`/users/${user.id}`, { role: otherRole });
            // Giving up your own admin rights changes what you may see.
            await (isMe ? refresh() : onChanged());
          }}
        />
        {!isMe && (
          <ConfirmButton
            label="Remove"
            title={`Remove ${user.name}?`}
            message="They lose access immediately. The monitors they added stay."
            onConfirm={async () => {
              await api.delete(`/users/${user.id}`);
              await onChanged();
            }}
          />
        )}
      </div>
    </li>
  );
}

export default function Team() {
  usePageTitle('Team');
  const { data, error, loading, reload } = useApi(loadUsers);

  return (
    <>
      <div className="page-header">
        <h1>Team</h1>
      </div>
      {loading && <Loading />}
      <ErrorNotice error={error} onRetry={reload} />
      {data && (
        <section className="card">
          <ul className="list">
            {data.users.map((user) => (
              <TeamMember key={user.id} user={user} onChanged={reload} />
            ))}
          </ul>
        </section>
      )}
      <AddMember onAdded={reload} />
    </>
  );
}
