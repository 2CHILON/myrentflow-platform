import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { auth } from '../../api/client';
import { CodeField, Field, Form } from '../../components/form';
import { AuthLayout } from './auth-layout';
import { NewPasswordField } from './signup-page';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState<string | null>(null);

  if (email) {
    return (
      <AuthLayout title="Choose a new password">
        <p className="text-muted">If {email} has an account, we sent it a code.</p>
        <Form
          key="reset"
          submitLabel="Change password"
          onSubmit={async ({ code = '', newPassword = '' }) => {
            await auth.resetPassword({ email, code, newPassword });
            await navigate('/login', { state: { message: 'Password changed. Please log in.' } });
          }}
        >
          <CodeField />
          <NewPasswordField name="newPassword" label="New password" />
        </Form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Forgot your password?">
      <Form
        key="email"
        submitLabel="Email me a code"
        onSubmit={async (values) => {
          await auth.forgotPassword(values.email ?? '');
          setEmail(values.email ?? '');
        }}
      >
        <Field label="Email" name="email" type="email" autoComplete="username" required />
      </Form>
      <Link to="/login" className="inline-block text-brand underline underline-offset-4">
        Back to log in
      </Link>
    </AuthLayout>
  );
}
