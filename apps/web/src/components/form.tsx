import {
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Button } from './button';
import { ErrorMessage } from './feedback';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  name: string;
  hint?: string;
}

export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        // 16px text: anything smaller makes iPhones zoom in on the field.
        className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-base"
        {...input}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  name: string;
}

export function TextArea({ label, ...textarea }: TextAreaProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      <textarea
        id={id}
        rows={4}
        className="w-full rounded-lg border border-line bg-surface p-3 text-base"
        {...textarea}
      />
    </div>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: readonly (readonly [value: string, label: string])[];
}

export function Select({ label, options, ...select }: SelectProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      <select
        id={id}
        className="min-h-11 w-full rounded-lg border border-line bg-surface px-2 text-base"
        {...select}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A whole amount of money. */
export function MoneyField(props: FieldProps) {
  return <Field type="number" inputMode="numeric" min={1} step={1} {...props} />;
}

/**
 * The 6 digits from an email. Phones show a number pad and can fill the code in.
 * "Paste" finds the code in whatever was copied, even in the whole email.
 */
export function CodeField() {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');

  async function paste() {
    // Fails when the person does not let the browser read what they copied.
    const copied = await navigator.clipboard.readText().catch(() => '');
    const code = /\b\d{6}\b/.exec(copied)?.[0];
    if (input.current && code) input.current.value = code;
    setProblem(code ? '' : 'No code found. Copy it from the email first, or type it here.');
    input.current?.focus();
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        6-digit code
      </label>
      <div className="flex gap-2">
        <input
          ref={input}
          id={id}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          title="6 digits"
          maxLength={6}
          required
          className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-base"
        />
        {/* Browsers only offer this on https pages and on localhost. */}
        {'clipboard' in navigator && (
          <Button variant="secondary" onClick={() => void paste()}>
            Paste
          </Button>
        )}
      </div>
      <p role="status" className="mt-1 text-sm text-muted empty:hidden">
        {problem}
      </p>
    </div>
  );
}

interface FormProps {
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  children?: ReactNode;
}

/** Collects the fields by name, sends them once, and shows what went wrong. */
export function Form({ submitLabel, onSubmit, children }: FormProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setError(null);
    try {
      const entries = [...new FormData(form)].map(([name, value]) => [name, String(value)]);
      await onSubmit(Object.fromEntries(entries) as Record<string, string>);
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error('Something went wrong'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      {children}
      {error && <ErrorMessage error={error} />}
      <Button type="submit" busy={busy} className="w-full">
        {submitLabel}
      </Button>
    </form>
  );
}
