import { describe, expect, test } from 'bun:test';

import { claimInlineWidgetCall, claimInlineWidgetLink, filledInlineWidgetTemplate, guestInlineWidgetRulesOf, type GuestInlineWidgetRule } from './inline-widgets';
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

describe('claimInlineWidgetCall', () => {
  const ci: GuestInlineWidgetRule = { guestId: 'ci', name: 'CiRun', args: ['id'], urls: null, template: { parts: [{ text: 'Build #{id}' }] }, content: true };
  const branch: GuestInlineWidgetRule = { guestId: 'ci', name: 'CiBranch', args: ['name'], urls: null, template: { parts: [{ text: '{name}', mono: true }] }, content: false };

  test('a call with string args in declared order places the widget of the extension that owns the name', () => {
    expect(claimInlineWidgetCall([ci, branch], 'ui:CiRun("1234")')).toMatchObject({ rule: ci, args: { id: '1234' }, link: null, label: '1234' });
    expect(claimInlineWidgetCall([branch], 'ui:CiBranch( "feat/x" )')?.args).toEqual({ name: 'feat/x' });
  });

  test('another name, another arg count, a non-string arg or a broken call stays code', () => {
    for (const code of ['ui:Unknown("x")', 'ui:CiRun()', 'ui:CiRun("1", "2")', 'ui:CiRun(1234)', 'ui:CiRun("1"', 'CiRun("1")', 'ui:ciRun("1")', 'ui:CiRun("1") and more']) {
      expect(claimInlineWidgetCall([ci, branch], code)).toBeNull();
    }
  });

  test('a link widget called with a url matches its triggers and derives the identifier', () => {
    expect(claimInlineWidgetCall([rule], 'ui:PrStatus("https://github.com/o/r/pull/7?x=1", "9")')).toMatchObject({
      args: { url: 'https://github.com/o/r/pull/7', id: '7' }, link: 'https://github.com/o/r/pull/7?x=1', label: '#7',
    });
    expect(claimInlineWidgetCall([rule], 'ui:PrStatus("https://gitlab.com/o/r/pull/7", "7")')).toBeNull();
    expect(claimInlineWidgetCall([rule], 'ui:PrStatus("https://github.com/o/r/issues/7", "7")')).toBeNull();
  });

  test('a link widget that takes only the identifier checks its shape', () => {
    const byId = { ...rule, args: ['id'] };
    expect(claimInlineWidgetCall([byId], 'ui:PrStatus("42")')?.args).toEqual({ id: '42' });
    expect(claimInlineWidgetCall([byId], 'ui:PrStatus("abc")')).toBeNull();
  });
});
