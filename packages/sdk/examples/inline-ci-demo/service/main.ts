import http from 'node:http';

import { z } from 'zod';

import { createServiceHost, type GuestInlineWidget, type GuestTone } from '@openchamber/sdk';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const token = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';
if (!port || !token) {
  console.error('OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
  process.exit(1);
}

const host = createServiceHost({ env: process.env });

type Status = 'passed' | 'failed' | 'running';
type Run = { status: Status; step: number };

const STEPS = 5;
const STEP_MS = 1_000;
const RUNS_MAX = 200;

const runs = new Map<string, Run>();

const sampleRun = (id: string): Run => ({ status: id === '1234' || Number(id) % 3 === 0 ? 'failed' : 'passed', step: STEPS });

const runOf = (id: string): Run => {
  const known = runs.get(id);
  if (known) return known;
  const run = sampleRun(id);
  runs.set(id, run);
  while (runs.size > RUNS_MAX) {
    const oldest = runs.keys().next().value;
    if (oldest === undefined) break;
    runs.delete(oldest);
  }
  return run;
};

const TONE = { passed: 'success', failed: 'error', running: 'info' } satisfies Record<Status, GuestTone>;
const ICON = { passed: 'checkbox-circle', failed: 'close-circle', running: 'loader-4' } satisfies Record<Status, string>;

const widgetOf = (id: string, run: Run): GuestInlineWidget => ({
  tone: TONE[run.status],
  parts: [
    { icon: ICON[run.status] },
    { text: `Build #${id}` },
    { badge: run.status, tone: TONE[run.status] },
    ...(run.status === 'running'
      ? [{ progress: { value: run.step, max: STEPS } }]
      : [{ button: { icon: 'refresh', title: `Run build #${id} again`, action: { service: { path: '/runs/rerun', body: { id } } } } }]),
  ],
});

const push = (id: string): void => {
  host.inlineWidgets.set({ name: 'CiRun', args: { id }, widget: widgetOf(id, runOf(id)) }).catch((error: Error) => {
    console.error(`[inline-ci-demo] could not update build ${id}:`, error.message);
  });
};

const rerun = (id: string): void => {
  const run: Run = { status: 'running', step: 0 };
  runs.set(id, run);
  push(id);
  const timer = setInterval(() => {
    run.step += 1;
    if (run.step >= STEPS) {
      run.status = 'passed';
      clearInterval(timer);
    }
    push(id);
  }, STEP_MS);
};

type Reply = GuestInlineWidget | { error: string } | { ok: true };

const json = (res: http.ServerResponse, status: number, body: Reply): void => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const buildId = z.string().regex(/^\d{1,16}$/);
const contentRequest = z.object({ name: z.literal('CiRun'), args: z.object({ id: buildId }) });
const rerunRequest = z.object({ id: buildId });

const parseBody = <T>(schema: z.ZodType<T>, body: string): T | null => {
  try {
    const parsed = schema.safeParse(JSON.parse(body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const server = http.createServer((req, res) => {
  if (req.headers.authorization !== `Bearer ${token}`) {
    json(res, 401, { error: 'unauthorized' });
    return;
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/health') {
    json(res, 200, { ok: true });
    return;
  }
  let body = '';
  req.on('data', (chunk) => { body += chunk; if (body.length > 16_000) req.destroy(); });
  req.on('end', () => {
    if (req.method === 'POST' && url.pathname === '/widgets/run') {
      const request = parseBody(contentRequest, body);
      if (!request) return json(res, 400, { error: 'bad-request' });
      return json(res, 200, widgetOf(request.args.id, runOf(request.args.id)));
    }
    if (req.method === 'POST' && url.pathname === '/runs/rerun') {
      const request = parseBody(rerunRequest, body);
      if (!request) return json(res, 400, { error: 'bad-request' });
      const { id } = request;
      if (runOf(id).status === 'running') return json(res, 409, { error: 'running' });
      rerun(id);
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'not-found' });
  });
});

server.listen(port, '127.0.0.1');
