import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError, auth } from '../../api/client';
import { Button } from '../../components/button';
import { Alert } from '../../components/feedback';
import { CodeField, Field, Form } from '../../components/form';
import { useSession } from '../../session/session';
import { AuthLayout } from './auth-layout';

const linkStyle = 'text-brand underline underline-offset-4';

export function LoginPage() {
  const { signedIn } = useSession();
  const navigate = useNavigate();
  const { message } = (useLocation().state ?? {}) as { message?: string };
  const [ticket, setTicket] = useState<string | null>(null);

  if (ticket) {
    return (
      <AuthLayout title="Check your email">
        <p className="text-muted">We sent you a login code. It works for a few minutes.</p>
        <Form
          key="code" // a fresh form, so nothing typed before is carried over
          submitLabel="Log in"
          onSubmit={async ({ code = '' }) => {
            await auth.verifyCode(ticket, code);
            signedIn();
          }}
        >
          <CodeField />
        </Form>
        <Button variant="link" onClick={() => setTicket(null)}>
          Back
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Log in">
      {message && <Alert tone="good">{message}</Alert>}
      <Form
        key="password"
        submitLabel="Continue"
        onSubmit={async ({ email = '', password = '' }) => {
          try {
            const needsCode = await auth.login(email, password);
            if (needsCode) setTicket(needsCode);
            else signedIn();
          } catch (error) {
            if (!(error instanceof ApiError) || error.code !== 'EMAIL_NOT_VERIFIED') throw error;
            await auth.resendCode(email);
            await navigate('/verify-email', { state: { email } });
          }
        }}
      >
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </Form>
      <div className="flex flex-wrap justify-between gap-3">
        <Link to="/signup" className={linkStyle}>
          Create an account
        </Link>
        <Link to="/forgot-password" className={linkStyle}>
          Forgot password?
        </Link>
      </div>
    </AuthLayout>
  );
}
