import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/Button';
import usePageTitle from '../hooks/usePageTitle';
import {
  DAYS,
  HALVES,
  LANGUAGE_SUGGESTIONS,
  MAX_ADDITIONAL_ADULTS,
  VEHICLE_TYPES,
  validateApplication,
  type FieldErrors,
} from '../shared/application';
import styles from './VolunteerApply.module.css';

interface Team {
  id: number;
  name: string;
  description: string | null;
}

interface FormConfig {
  teams: Team[];
  turnstileSiteKey: string | null;
}

type YesNo = '' | 'yes' | 'no';

interface AdultRow {
  name: string;
  drives: YesNo;
}

interface FormState {
  teamId: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  preferredLanguage: string;
  referredBy: string;
  drives: YesNo;
  vehicleType: string;
  vehicleTypeOther: string;
  vehicleMakeModel: string;
  hasPhysicalLimitations: YesNo;
  physicalLimitations: string;
  availability: string[];
  comments: string;
  additionalAdults: AdultRow[];
}

const EMPTY: FormState = {
  teamId: '',
  name: '',
  email: '',
  phone: '',
  address: '',
  preferredLanguage: '',
  referredBy: '',
  drives: '',
  vehicleType: '',
  vehicleTypeOther: '',
  vehicleMakeModel: '',
  hasPhysicalLimitations: '',
  physicalLimitations: '',
  availability: [],
  comments: '',
  additionalAdults: [{ name: '', drives: '' }],
};

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
  }
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = TURNSTILE_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => reject(new Error('Could not load verification.')));
  });
}

function Field({
  id,
  label,
  required,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className={`${styles.field} ${error ? styles.hasError : ''}`} data-field={id}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {required && <span className={styles.required} aria-hidden="true"> *</span>}
      </label>
      {hint && <p className={styles.hint}>{hint}</p>}
      {children}
      {error && (
        <p className={styles.error} id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function YesNoGroup({
  name,
  label,
  value,
  onChange,
  error,
  required,
}: {
  name: string;
  label: string;
  value: YesNo;
  onChange: (v: YesNo) => void;
  error?: string;
  required?: boolean;
}) {
  return (
    <fieldset className={`${styles.field} ${error ? styles.hasError : ''}`} data-field={name}>
      <legend className={styles.label}>
        {label}
        {required && <span className={styles.required} aria-hidden="true"> *</span>}
      </legend>
      <div className={styles.choices}>
        {(['yes', 'no'] as const).map((v) => (
          <label key={v} className={styles.choice}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            {v === 'yes' ? 'Yes' : 'No'}
          </label>
        ))}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export default function VolunteerApply() {
  usePageTitle('Volunteer Application');

  const [config, setConfig] = useState<FormConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    fetch('/api/form-config')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((c: FormConfig) => setConfig(c))
      .catch(() => setLoadError('The application form could not be loaded. Please refresh the page or try again later.'));
  }, []);

  useEffect(() => {
    const siteKey = config?.turnstileSiteKey;
    if (!siteKey || submittedId) return;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !turnstileRef.current || !window.turnstile || widgetId.current) return;
        widgetId.current = window.turnstile.render(turnstileRef.current, {
          sitekey: siteKey,
          callback: (t: string) => setToken(t),
          'expired-callback': () => setToken(null),
          'error-callback': () => setToken(null),
        });
      })
      .catch(() => setFormError('The verification check could not load. Please disable content blockers and refresh.'));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [config, submittedId]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const toggleSlot = (slot: string) => {
    set(
      'availability',
      form.availability.includes(slot) ? form.availability.filter((s) => s !== slot) : [...form.availability, slot],
    );
  };

  const setAdult = (i: number, patch: Partial<AdultRow>) => {
    set(
      'additionalAdults',
      form.additionalAdults.map((a, j) => (j === i ? { ...a, ...patch } : a)),
    );
  };

  const focusFirstError = (errs: FieldErrors) => {
    const first = Object.keys(errs).find((k) => errs[k]);
    if (!first) return;
    const el = document.querySelector(`[data-field="${first.split('.')[0]}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('input, select, textarea')?.focus({ preventScroll: true });
  };

  const resetTurnstile = () => {
    setToken(null);
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const check = validateApplication(form);
    if (!check.ok) {
      setErrors(check.errors);
      setFormError('Please fix the highlighted fields.');
      focusFirstError(check.errors);
      return;
    }
    if (!token) {
      setFormError('Please complete the verification check above the Submit button.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, turnstileToken: token }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string; fields?: FieldErrors };
      if (res.ok && data.id) {
        setSubmittedId(data.id);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      resetTurnstile();
      if (data.fields) {
        setErrors(data.fields);
        focusFirstError(data.fields);
      }
      setFormError(data.error ?? 'Something went wrong. Please try again.');
    } catch {
      resetTurnstile();
      setFormError('Could not reach the server. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedId) {
    return (
      <div className={styles.page}>
        <section className={styles.hero}>
          <div className={styles.container}>
            <h1>Thank you for applying!</h1>
            <p className={styles.intro}>
              Your application has been received and sent to the team you selected. If a suitable opening exists,
              a team manager will contact you.
            </p>
            <p className={styles.reference}>
              Reference number: <strong>{submittedId.slice(0, 8).toUpperCase()}</strong>
            </p>
            <Button to="/volunteer" variant="outline">
              Back to Volunteer page
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.container}>
          <h1>New Member Application</h1>
          <p className={styles.intro}>
            Tell us about yourself and the team you'd like to join. Fields marked <span className={styles.required}>*</span>{' '}
            are required.
          </p>
        </div>
      </section>

      <section className={styles.formSection}>
        <div className={styles.container}>
          {loadError ? (
            <div className={styles.banner} role="alert">
              {loadError}
            </div>
          ) : !config ? (
            <p className={styles.loading}>Loading the application…</p>
          ) : config.teams.length === 0 ? (
            <div className={styles.banner} role="status">
              No teams are accepting applications right now. Please check back soon, or{' '}
              <Link to="/contact">contact us</Link>.
            </div>
          ) : (
            <form className={styles.form} onSubmit={onSubmit} noValidate>
              <section className={styles.card}>
                <h2>About you</h2>
                <Field id="name" label="Primary volunteer name" required error={errors.name}>
                  <input id="name" autoComplete="name" value={form.name} onChange={(e) => set('name', e.target.value)} />
                </Field>
                <div className={styles.row}>
                  <Field id="email" label="Email" required error={errors.email}>
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={(e) => set('email', e.target.value)}
                    />
                  </Field>
                  <Field id="phone" label="Cell phone number" required error={errors.phone}>
                    <input
                      id="phone"
                      type="tel"
                      autoComplete="tel"
                      value={form.phone}
                      onChange={(e) => set('phone', e.target.value)}
                    />
                  </Field>
                </div>
                <Field id="address" label="Address, city, ZIP" required error={errors.address}>
                  <input
                    id="address"
                    autoComplete="street-address"
                    value={form.address}
                    onChange={(e) => set('address', e.target.value)}
                  />
                </Field>
                <div className={styles.row}>
                  <Field id="preferredLanguage" label="Preferred language" required error={errors.preferredLanguage}>
                    <input
                      id="preferredLanguage"
                      list="language-options"
                      value={form.preferredLanguage}
                      onChange={(e) => set('preferredLanguage', e.target.value)}
                    />
                    <datalist id="language-options">
                      {LANGUAGE_SUGGESTIONS.map((l) => (
                        <option key={l} value={l} />
                      ))}
                    </datalist>
                  </Field>
                  <Field id="referredBy" label="Who referred you to CRN?" required error={errors.referredBy}>
                    <input id="referredBy" value={form.referredBy} onChange={(e) => set('referredBy', e.target.value)} />
                  </Field>
                </div>
              </section>

              <section className={styles.card}>
                <h2>Driving</h2>
                <YesNoGroup
                  name="drives"
                  label="Do you drive?"
                  required
                  value={form.drives}
                  onChange={(v) => set('drives', v)}
                  error={errors.drives}
                />
                {form.drives === 'yes' && (
                  <>
                    <fieldset className={`${styles.field} ${errors.vehicleType ? styles.hasError : ''}`} data-field="vehicleType">
                      <legend className={styles.label}>
                        What type of vehicle will you use?<span className={styles.required} aria-hidden="true"> *</span>
                      </legend>
                      <div className={styles.choices}>
                        {VEHICLE_TYPES.map((v) => (
                          <label key={v} className={styles.choice}>
                            <input
                              type="radio"
                              name="vehicleType"
                              value={v}
                              checked={form.vehicleType === v}
                              onChange={() => set('vehicleType', v)}
                            />
                            {v}
                          </label>
                        ))}
                      </div>
                      {form.vehicleType === 'Other' && (
                        <input
                          className={styles.otherInput}
                          aria-label="Other vehicle type"
                          placeholder="Describe your vehicle"
                          value={form.vehicleTypeOther}
                          onChange={(e) => set('vehicleTypeOther', e.target.value)}
                        />
                      )}
                      {errors.vehicleType && (
                        <p className={styles.error} role="alert">
                          {errors.vehicleType}
                        </p>
                      )}
                    </fieldset>
                    <Field
                      id="vehicleMakeModel"
                      label="Vehicle make and model"
                      hint="For example, Chevrolet Trailblazer"
                      required
                      error={errors.vehicleMakeModel}
                    >
                      <input
                        id="vehicleMakeModel"
                        value={form.vehicleMakeModel}
                        onChange={(e) => set('vehicleMakeModel', e.target.value)}
                      />
                    </Field>
                  </>
                )}
              </section>

              <section className={styles.card}>
                <h2>Physical limitations</h2>
                <YesNoGroup
                  name="hasPhysicalLimitations"
                  label="Do you have any physical limitations?"
                  required
                  value={form.hasPhysicalLimitations}
                  onChange={(v) => set('hasPhysicalLimitations', v)}
                  error={errors.hasPhysicalLimitations}
                />
                {form.hasPhysicalLimitations === 'yes' && (
                  <Field id="physicalLimitations" label="Please explain" error={errors.physicalLimitations}>
                    <textarea
                      id="physicalLimitations"
                      rows={3}
                      value={form.physicalLimitations}
                      onChange={(e) => set('physicalLimitations', e.target.value)}
                    />
                  </Field>
                )}
              </section>

              <section className={styles.card}>
                <h2>Availability</h2>
                <fieldset
                  className={`${styles.field} ${errors.availability ? styles.hasError : ''}`}
                  data-field="availability"
                >
                  <legend className={styles.label}>
                    When are you available?<span className={styles.required} aria-hidden="true"> *</span>
                  </legend>
                  <div className={styles.availability} role="group">
                    <span />
                    {HALVES.map((h) => (
                      <span key={h} className={styles.availHead}>
                        {h}
                      </span>
                    ))}
                    {DAYS.map((d) => (
                      <div key={d} className={styles.availRow}>
                        <span className={styles.availDay}>{d}</span>
                        {HALVES.map((h) => {
                          const slot = `${d} ${h}`;
                          return (
                            <label key={slot} className={styles.availCell}>
                              <input
                                type="checkbox"
                                aria-label={slot}
                                checked={form.availability.includes(slot)}
                                onChange={() => toggleSlot(slot)}
                              />
                            </label>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                  {errors.availability && (
                    <p className={styles.error} role="alert">
                      {errors.availability}
                    </p>
                  )}
                </fieldset>
                <Field id="comments" label="Comments" error={errors.comments}>
                  <textarea id="comments" rows={3} value={form.comments} onChange={(e) => set('comments', e.target.value)} />
                </Field>
              </section>

              <section className={styles.card}>
                <h2>Team</h2>
                <Field id="teamId" label="Requested team" required error={errors.teamId}>
                  <select id="teamId" value={form.teamId} onChange={(e) => set('teamId', e.target.value)}>
                    <option value="">Choose a team…</option>
                    {config.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {(() => {
                  const team = config.teams.find((t) => String(t.id) === form.teamId);
                  return team?.description ? <p className={styles.hint}>{team.description}</p> : null;
                })()}
              </section>

              <section className={styles.card} data-field="additionalAdults">
                <h2>Additional adults</h2>
                <p className={styles.hint}>
                  Other adults participating in CRN with you. They must live in your home. Leave blank if none.
                </p>
                {form.additionalAdults.map((adult, i) => (
                  <div key={i} className={styles.adult}>
                    <Field id={`adult-${i}`} label={`Additional adult #${i + 1} name`} error={errors[`additionalAdults.${i}`]}>
                      <input id={`adult-${i}`} value={adult.name} onChange={(e) => setAdult(i, { name: e.target.value })} />
                    </Field>
                    <YesNoGroup
                      name={`adult-${i}-drives`}
                      label="Does this adult drive?"
                      value={adult.drives}
                      onChange={(v) => setAdult(i, { drives: v })}
                    />
                    {form.additionalAdults.length > 1 && (
                      <button
                        type="button"
                        className={styles.linkButton}
                        onClick={() => set('additionalAdults', form.additionalAdults.filter((_, j) => j !== i))}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                {form.additionalAdults.length < MAX_ADDITIONAL_ADULTS && (
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => set('additionalAdults', [...form.additionalAdults, { name: '', drives: '' }])}
                  >
                    + Add another adult
                  </button>
                )}
                {errors.additionalAdults && (
                  <p className={styles.error} role="alert">
                    {errors.additionalAdults}
                  </p>
                )}
              </section>

              <div className={styles.submitArea}>
                <div ref={turnstileRef} className={styles.turnstile} data-field="turnstile" />
                {formError && (
                  <div className={styles.banner} role="alert">
                    {formError}
                  </div>
                )}
                <Button type="submit" size="lg" disabled={submitting}>
                  {submitting ? 'Submitting…' : 'Submit application'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
