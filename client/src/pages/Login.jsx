import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorNotice, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import Logo from '../components/Logo.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import { useApi } from '../hooks/useApi.js';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useSubmit } from '../hooks/useSubmit.js';

const loadSetupStatus = () => api.get('/auth/setup-status');

/** Sign-in, or the creation of the admin account on a fresh install. */
export default function Login() {
  const { user, startSession } = useAuth();
  const location = useLocation();
  const setup = useApi(loadSetupStatus);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const isSetup = setup.data?.needsSetup;

  const { submit, busy, error, fields } = useSubmit(async () => {
    const { name, email, password } = form;
    startSession(
      isSetup
        ? await api.post('/auth/register', { name, email, password })
        : await api.post('/auth/login', { email, password }),
    );
  });
  usePageTitle(isSetup ? 'Set up' : 'Sign in');

  if (user) return <Navigate to={location.state?.from ?? '/'} replace />;

  const bind = (name) => ({
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });

  return (
    <main className="login">
      <Logo />
      {setup.loading && <Loading />}
      <ErrorNotice error={setup.error} onRetry={setup.reload} />
      {setup.data && (
        <form className="card" onSubmit={submit} noValidate>
          <h1>{isSetup ? 'Create the admin account' : 'Sign in'}</h1>
          {isSetup && (
            <p className="muted">
              This is a new installation. You can add your team after this step.
            </p>
          )}
          <ErrorNotice error={error} />
          {isSetup && (
            <Field label="Name" error={fields.name}>
              {(props) => <input {...props} {...bind('name')} autoComplete="name" />}
            </Field>
          )}
          <Field label="Email" error={fields.email}>
            {(props) => <input {...props} {...bind('email')} type="email" autoComplete="username" />}
          </Field>
          <Field
            label="Password"
            error={fields.password}
            hint={isSetup ? 'At least 8 characters' : undefined}
          >
            {(props) => (
              <input
                {...props}
                {...bind('password')}
                type="password"
                autoComplete={isSetup ? 'new-password' : 'current-password'}
              />
            )}
          </Field>
          <button type="submit" className="button button-primary" disabled={busy}>
            {isSetup ? 'Create account' : 'Sign in'}
          </button>
        </form>
      )}
      <ThemeToggle />
    </main>
  );
}
