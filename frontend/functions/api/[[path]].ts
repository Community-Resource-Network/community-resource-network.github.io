// CRN API, served by Cloudflare Pages Functions at /api/*.
//
// Bindings (Pages project -> Settings -> Bindings / Variables and secrets):
//   DB                    D1 database (crn-preview for Preview, crn for Production)
//   TURNSTILE_SITE_KEY    Turnstile widget site key (public)
//   TURNSTILE_SECRET_KEY  Turnstile widget secret key (secret)
//
// Routes:
//   GET  /api/form-config   active teams + Turnstile site key for the volunteer form
//   POST /api/applications  submit a volunteer application

import { validateApplication, type ApplicationInput } from '../../src/shared/application';

// Minimal D1 typings (avoids a dependency on @cloudflare/workers-types).
interface D1Result<T> {
  results: T[];
}
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

interface Env {
  DB: D1Database;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}

interface Context {
  request: Request;
  env: Env;
}

const MAX_BODY_BYTES = 32 * 1024;

class HttpError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = { error: message, ...extra };
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function getFormConfig(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT id, name, description FROM teams WHERE active = 1 ORDER BY sort_order, name',
  ).all<{ id: number; name: string; description: string | null }>();
  return json({ teams: results, turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null });
}

async function verifyTurnstile(env: Env, token: unknown, ip: string | null): Promise<void> {
  if (!env.TURNSTILE_SECRET_KEY) throw new Error('TURNSTILE_SECRET_KEY is not configured');
  if (typeof token !== 'string' || !token || token.length > 2048) {
    throw new HttpError(400, 'Please complete the verification check.', { fields: { turnstile: 'Required.' } });
  }
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET_KEY);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const outcome = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
  if (!outcome.success) {
    console.warn('turnstile rejected', outcome['error-codes']);
    throw new HttpError(403, 'Verification failed. Please try again.', { fields: { turnstile: 'Failed.' } });
  }
}

async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get('Content-Type') ?? '';
  if (!type.includes('application/json')) throw new HttpError(415, 'Expected application/json.');
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, 'Submission is too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}

async function submitApplication(request: Request, env: Env): Promise<Response> {
  const body = (await readJson(request)) as Record<string, unknown> | null;

  const result = validateApplication(body);
  if (!result.ok) throw new HttpError(400, 'Please fix the highlighted fields.', { fields: result.errors });
  const app: ApplicationInput = result.value;

  await verifyTurnstile(env, body?.turnstileToken, request.headers.get('CF-Connecting-IP'));

  const team = await env.DB.prepare('SELECT id FROM teams WHERE id = ? AND active = 1').bind(app.teamId).first();
  if (!team) throw new HttpError(400, 'Please choose a team.', { fields: { teamId: 'That team is not accepting applications.' } });

  const id = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO applications (
         id, team_id, name, email, phone, address, preferred_language, referred_by,
         drives, vehicle_type, vehicle_make_model, has_physical_limitations, physical_limitations,
         availability, comments
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      app.teamId,
      app.name,
      app.email,
      app.phone,
      app.address,
      app.preferredLanguage,
      app.referredBy,
      app.drives ? 1 : 0,
      app.vehicleType,
      app.vehicleMakeModel,
      app.hasPhysicalLimitations ? 1 : 0,
      app.physicalLimitations,
      JSON.stringify(app.availability),
      app.comments,
    ),
    ...app.additionalAdults.map((adult, i) =>
      env.DB.prepare(
        'INSERT INTO additional_adults (application_id, position, name, drives) VALUES (?, ?, ?, ?)',
      ).bind(id, i + 1, adult.name, adult.drives === null ? null : adult.drives ? 1 : 0),
    ),
    env.DB.prepare("INSERT INTO application_events (application_id, type, detail) VALUES (?, 'submitted', ?)").bind(
      id,
      JSON.stringify({ teamId: app.teamId }),
    ),
  ];
  // D1 runs a batch as a single transaction.
  await env.DB.batch(statements);

  return json({ id }, 201);
}

export const onRequest = async ({ request, env }: Context): Promise<Response> => {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/';

  try {
    if (path === '/form-config' && request.method === 'GET') return await getFormConfig(env);
    if (path === '/applications' && request.method === 'POST') return await submitApplication(request, env);
    if (path === '/form-config' || path === '/applications') throw new HttpError(405, 'Method not allowed.');
    throw new HttpError(404, 'Not found.');
  } catch (err) {
    if (err instanceof HttpError) return json(err.body, err.status);
    // Never log request bodies: they contain applicants' personal details.
    console.error('api error', path, err instanceof Error ? err.message : String(err));
    return json({ error: 'Something went wrong. Please try again later.' }, 500);
  }
};
