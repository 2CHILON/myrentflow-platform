import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { auth } from '../../api/client';
import { Button } from '../../components/button';
import { Alert } from '../../components/feedback';
import { CodeField, Field, Form } from '../../components/form';
import { AuthLayout } from './auth-layout';

export function SignupPage() {
  const navigate = useNavigate();
  return (
    <AuthLayout title="Create your account">
      <p className="text-muted">
        Were you invited to a home or a team? Use the email address the invitation was sent to.
      </p>
      <Form
        submitLabel="Create account"
        onSubmit={async ({ name = '', email = '', phone, password = '' }) => {
          await auth.signup({ name, email, password, ...(phone ? { phone } : {}) });
          await navigate('/verify-email', { state: { email } });
        }}
      >
        <Field label="Full name" name="name" autoComplete="name" maxLength={120} required />
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <Field
          label="Phone (optional)"
          name="phone"
          type="tel"
          autoComplete="tel"
          maxLength={20}
          hint="Your M-Pesa number, e.g. 0712345678"
        />
        <NewPasswordField name="password" label="Password" />
      </Form>
      <Link to="/login" className="inline-block text-brand underline underline-offset-4">
        I already have an account
      </Link>
    </AuthLayout>
  );
}

export function NewPasswordField({ name, label }: { name: string; label: string }) {
  return (
    <Field
      label={label}
      name={name}
      type="password"
      autoComplete="new-password"
      minLength={10}
      maxLength={128}
      hint="At least 10 characters. A few random words work well."
      required
    />
  );
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const { email } = (useLocation().state ?? {}) as { email?: string };
  const [resent, setResent] = useState(false);

  return (
    <AuthLayout title="Confirm your email">
      <p className="text-muted">
        {email ? `We sent a code to ${email}.` : 'Enter your email and the code we sent you.'}
      </p>
      <Form
        submitLabel="Confirm"
        onSubmit={async (values) => {
          await auth.verifyEmail({ email: email ?? values.email ?? '', code: values.code ?? '' });
          await navigate('/login', { state: { message: 'Email confirmed. You can now log in.' } });
        }}
      >
        {!email && <Field label="Email" name="email" type="email" required />}
        <CodeField />
      </Form>
      {resent && <Alert tone="good">If that address is right, a new code is on its way.</Alert>}
      {email && !resent && (
        <Button
          variant="link"
          onClick={() => {
            auth.resendCode(email).then(
              () => setResent(true),
              () => setResent(false),
            );
          }}
        >
          Send a new code
        </Button>
      )}
    </AuthLayout>
  );
}
