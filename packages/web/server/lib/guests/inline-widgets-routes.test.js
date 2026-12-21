import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createInlineWidgetUpdates } from './inline-widgets.js';
import { registerGuestRoutes } from './routes.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

const ciRun = { name: 'CiRun', description: 'A CI run', args: ['id'], widget: { parts: [{ text: 'Build #{id}' }] }, content: { path: '/widgets/run' } };

const writePackage = async (packageRoot, id) => {
  await fs.mkdir(path.join(packageRoot, 'service'), { recursive: true });
  await fs.writeFile(path.join(packageRoot, 'service', 'main.js'), '');
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({ name: id, version: '1.0.0', openchamber: {
    apiVersion: 1,
    contributes: { panel: { id, name: id, icon: 'cup' }, service: { entry: 'service/main.js', runtime: 'host', keepRunning: true }, inlineWidgets: [ciRun] },
  } }));
};

const passed = { tone: 'success', parts: [{ text: 'Build #7' }, { badge: 'passed', tone: 'success' }] };

const harness = async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-widget-routes-')));
  roots.push(root);
  const inlineWidgets = createInlineWidgetUpdates({ guestIdOfToken: (token) => token.replace(/^token-/, '') });
  const app = express();
  registerGuestRoutes(app, { openchamberDataDir: root, resolveGitBinaryForSpawn: () => 'git', inlineWidgets });
  await writePackage(path.join(root, 'ci'), 'ci');
  await request(app).post('/api/guests').send({ path: path.join(root, 'ci') }).expect(201);
  const listed = async () => (await request(app).get('/api/guests/inline-widgets').expect(200)).body;
  return { app, inlineWidgets, listed };
};

describe('inline widget routes', () => {
  it('the catalog lists the widget for approval and the list carries only what an approved service pushed', async () => {
    const { app, inlineWidgets, listed } = await harness();
    const { guests } = (await request(app).get('/api/guests').expect(200)).body;
    expect(guests[0].capabilities.requested).toEqual(['service', 'inlineWidgets']);
    expect(guests[0].inlineWidgets).toEqual([{ name: 'CiRun', description: 'A CI run', args: ['id'], urls: null, widget: ciRun.widget, content: true }]);
    inlineWidgets.set('ci', 'token-ci', { name: 'CiRun', args: { id: '7' }, widget: passed });
    expect(await listed()).toEqual({ widgets: [] });
    await request(app).put('/api/guests/ci/capabilities').send({ granted: ['service', 'inlineWidgets'] }).expect(200);
    expect(await listed()).toEqual({ widgets: [{ guestId: 'ci', name: 'CiRun', args: { id: '7' }, widget: passed }] });
  });

  it('content and actions need an approved extension and a declared widget with exactly its args', async () => {
    const { app } = await harness();
    await request(app).post('/api/guests/ci/inline-widgets/content').send({ name: 'CiRun', args: { id: '7' } }).expect(404);
    await request(app).put('/api/guests/ci/capabilities').send({ granted: ['service', 'inlineWidgets'] }).expect(200);
    await request(app).post('/api/guests/ci/inline-widgets/content').send({ name: 'CiBranch', args: { id: '7' } }).expect(404);
    await request(app).post('/api/guests/ci/inline-widgets/content').send({ name: 'CiRun', args: { id: '7' }, extra: 1 }).expect(400);
    await request(app).post('/api/guests/ci/inline-widgets/action').send({ name: 'CiRun', args: { id: '7' }, path: 'no-slash' }).expect(400);
    await request(app).post('/api/guests/ci/inline-widgets/action').send({ name: 'CiRun', args: { other: '7' }, path: '/runs/rerun' }).expect(404);
  });
});
