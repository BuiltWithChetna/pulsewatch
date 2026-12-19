import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNotice } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';

const EMPTY = { currentPassword: '', newPassword: '' };

export default function Account() {
  usePageTitle('Account');
  const { user, startSession } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(false);

  const { submit, busy, error, fields } = useSubmit(async () => {
    setSaved(false);
    startSession(await api.post('/auth/change-password', form));
    setForm(EMPTY);
    setSaved(true);
  });

  const bind = (name) => ({
    type: 'password',
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Account</h1>
          <p className="muted">
            {user.name}, {user.email}
          </p>
        </div>
      </div>
      <form className="card form-narrow" onSubmit={submit} noValidate>
        <h2>Change password</h2>
        <p className="muted">This signs you out on every other device.</p>
        <ErrorNotice error={error} />
        {saved && (
          <p className="notice" role="status">
            Your password was changed.
          </p>
        )}
        <Field label="Current password" error={fields.currentPassword}>
          {(props) => (
            <input {...props} {...bind('currentPassword')} autoComplete="current-password" />
          )}
        </Field>
        <Field label="New password" error={fields.newPassword} hint="At least 8 characters">
          {(props) => <input {...props} {...bind('newPassword')} autoComplete="new-password" />}
        </Field>
        <button type="submit" className="button button-primary" disabled={busy}>
          Change password
        </button>
      </form>
    </>
  );
}
