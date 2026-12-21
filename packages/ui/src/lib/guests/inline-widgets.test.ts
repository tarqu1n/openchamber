import { describe, expect, test } from 'bun:test';

import { claimInlineWidgetLink, filledInlineWidgetTemplate, guestInlineWidgetRulesOf, type GuestInlineWidgetRule } from './inline-widgets';
import type { InstalledGuest } from './types';

const urls = { origin: 'https://github.com', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/[^/]{1,256}/[^/]{1,256}/pull/(\\d{1,16})(?:/|$)' }] };
const template = { parts: [{ icon: 'github' }, { text: '#{id}' }], action: { block: { name: 'PrCard', args: { url: '{url}' } } } };
const prStatus = { name: 'PrStatus', description: 'A pull request', args: ['url', 'id'], urls, widget: template, content: true };
const guest = (overrides: Partial<InstalledGuest> = {}): InstalledGuest => ({
  id: 'prs', name: 'PRs', icon: 'git-pull-request',
  capabilities: { requested: ['inlineWidgets'], granted: ['inlineWidgets'] },
  inlineWidgets: [prStatus],
  ...overrides,
});
const rule: GuestInlineWidgetRule = { guestId: 'prs', name: 'PrStatus', args: ['url', 'id'], urls, template, content: true };

describe('guestInlineWidgetRulesOf', () => {
  test('lists the widgets of an active extension with the inlineWidgets grant', () => {
    expect(guestInlineWidgetRulesOf([guest()])).toEqual([rule]);
    expect(guestInlineWidgetRulesOf([guest({ capabilities: { requested: ['inlineWidgets'], granted: [] } })])).toEqual([]);
    expect(guestInlineWidgetRulesOf([guest({ enabled: false })])).toEqual([]);
  });
});

describe('claimInlineWidgetLink', () => {
  test('a matching https link fills url with the kept link and id with the identifier', () => {
    const claim = claimInlineWidgetLink([rule], 'https://github.com/o/r/pull/4/files?token=x#top');
    expect(claim).toMatchObject({ args: { url: 'https://github.com/o/r/pull/4/files', id: '4' }, link: 'https://github.com/o/r/pull/4/files?token=x#top', label: '#4' });
  });

  test('refuses another scheme, credentials, another origin, a path no template matches and widgets without triggers', () => {
    for (const href of ['http://github.com/o/r/pull/4', 'https://user:pass@github.com/o/r/pull/4', 'https://github.com.evil.example/o/r/pull/4', 'https://github.com/o/r/issues/4', 'not a url']) {
      expect(claimInlineWidgetLink([rule], href)).toBeNull();
    }
    expect(claimInlineWidgetLink([{ ...rule, urls: null }], 'https://github.com/o/r/pull/4')).toBeNull();
  });

  test('a widget that takes only the identifier gets no url arg', () => {
    expect(claimInlineWidgetLink([{ ...rule, args: ['id'] }], 'https://github.com/o/r/pull/9')?.args).toEqual({ id: '9' });
  });
});

describe('filledInlineWidgetTemplate', () => {
  test('fills placeholders in texts and action args once', () => {
    const claim = claimInlineWidgetLink([rule], 'https://github.com/o/r/pull/4');
    expect(claim && filledInlineWidgetTemplate(claim)).toEqual({
      parts: [{ icon: 'github' }, { text: '#4' }],
      action: { block: { name: 'PrCard', args: { url: 'https://github.com/o/r/pull/4' } } },
    });
  });

  test('a value that pushes a text past its limit drops the template', () => {
    const claim = { rule: { ...rule, urls: null, args: ['id'], template: { parts: [{ text: '{id}{id}' }] } }, args: { id: 'x'.repeat(100) }, values: { id: 'x'.repeat(100) }, link: null, label: 'x' };
    expect(filledInlineWidgetTemplate(claim)).toBeNull();
  });
});
