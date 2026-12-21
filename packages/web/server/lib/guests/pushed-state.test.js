import { describe, expect, test } from 'vitest';

import { createInlineWidgetUpdates } from './inline-widgets.js';
import { createGuestMarks } from './marks.js';
import { createGuestPushedState } from './pushed-state.js';

const failed = { icon: 'close-circle', tone: 'error', text: '2 tests failed' };
const running = { name: 'CiRun', args: { id: '1' }, widget: { parts: [{ text: 'Build #1' }] } };

const harness = () => {
  const live = { desk: 'token-1' };
  const guestIdOfToken = (token) => Object.keys(live).find((guestId) => live[guestId] === token) ?? null;
  const events = [];
  const state = createGuestPushedState({
    broadcast: (event) => events.push(event.type),
    marks: createGuestMarks({ guestIdOfToken }),
    inlineWidgets: createInlineWidgetUpdates({ guestIdOfToken }),
  });
  return { state, live, events };
};

describe('guest pushed state', () => {
  test('a set that changes something announces its own kind, and a repeat announces nothing', () => {
    const { state, events } = harness();
    expect(state.hostCalls.marks.set('desk', 'token-1', { sessionId: 'ses_1' }, failed)).toBe('changed');
    expect(state.hostCalls.inlineWidgets.set('desk', 'token-1', running)).toBe('changed');
    expect(state.hostCalls.inlineWidgets.set('desk', 'token-1', running)).toBe('unchanged');
    expect(events).toEqual(['openchamber:guest-marks-changed', 'openchamber:guest-inline-widgets-changed']);
  });

  test('an ended service announces only the kind it had pushed', () => {
    const { state, live, events } = harness();
    state.hostCalls.inlineWidgets.set('desk', 'token-1', running);
    events.length = 0;
    delete live.desk;
    state.serviceEnded('desk');
    expect(events).toEqual(['openchamber:guest-inline-widgets-changed']);
  });

  test('a deactivated extension drops both kinds once', () => {
    const { state, events } = harness();
    state.hostCalls.marks.set('desk', 'token-1', { sessionId: 'ses_1' }, failed);
    state.hostCalls.inlineWidgets.set('desk', 'token-1', running);
    events.length = 0;
    state.guestDeactivated('desk');
    state.guestDeactivated('desk');
    expect(events).toEqual(['openchamber:guest-marks-changed', 'openchamber:guest-inline-widgets-changed']);
  });
});
