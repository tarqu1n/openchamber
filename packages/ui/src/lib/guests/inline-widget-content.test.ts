import { describe, expect, test } from 'bun:test';

import { applyPushedInlineWidgets, resetPushedInlineWidgets, useInlineWidgetContentStore } from './inline-widget-content';
import { inlineWidgetKey } from './inline-widgets';

const running = { parts: [{ text: 'Build #7' }, { badge: 'running', tone: 'info' as const }] };
const passed = { parts: [{ text: 'Build #7' }, { badge: 'passed', tone: 'success' as const }] };

describe('applyPushedInlineWidgets', () => {
  test('a pushed widget replaces the answer for its key, whatever the order of its args', () => {
    resetPushedInlineWidgets();
    applyPushedInlineWidgets([{ guestId: 'ci', name: 'CiRun', args: { b: '2', a: '1' }, widget: running }, null]);
    expect(useInlineWidgetContentStore.getState().content.get(inlineWidgetKey('ci', 'CiRun', { a: '1', b: '2' }))).toEqual({ state: 'ready', widget: running });
  });

  test('reading the same list again leaves a newer answer the window fetched', () => {
    resetPushedInlineWidgets();
    const key = inlineWidgetKey('ci', 'CiRun', { id: '7' });
    applyPushedInlineWidgets([{ guestId: 'ci', name: 'CiRun', args: { id: '7' }, widget: running }]);
    useInlineWidgetContentStore.setState((state) => ({ content: new Map(state.content).set(key, { state: 'ready', widget: passed }) }));
    applyPushedInlineWidgets([{ guestId: 'ci', name: 'CiRun', args: { id: '7' }, widget: running }]);
    expect(useInlineWidgetContentStore.getState().content.get(key)?.widget).toEqual(passed);
    applyPushedInlineWidgets([{ guestId: 'ci', name: 'CiRun', args: { id: '7' }, widget: { parts: [{ text: 'again' }] } }]);
    expect(useInlineWidgetContentStore.getState().content.get(key)?.widget).toEqual({ parts: [{ text: 'again' }] });
  });
});
