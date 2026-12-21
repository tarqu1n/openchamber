import React from 'react';
import { fillGuestInlineWidget, GUEST_BLOCK_NAME, GUEST_INLINE_WIDGET_ARG_MAX, type GuestInlineWidget } from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import { guestMay } from './capabilities.ts';
import { isGuestInFolders } from './folders.ts';
import { firstGuestUrlMatch, isGuestLinkIdentifier, matchGuestLinkUrls, parseGuestLinkUrl, type GuestLinkUrls } from './links.ts';
import { ChatGuestScopeContext, GuestMachineContext } from './machine-scope-context.ts';
import { useGuestsOn } from './machine-store.ts';
import type { InstalledGuest } from './types.ts';

export type GuestInlineWidgetRule = {
  guestId: string;
  name: string;
  args: readonly string[];
  urls: GuestLinkUrls | null;
  template: GuestInlineWidget | null;
  content: boolean;
};

export type GuestInlineWidgetClaim = {
  rule: GuestInlineWidgetRule;
  args: Record<string, string>;
  values: Record<string, string>;
  link: string | null;
  label: string;
};

export const guestInlineWidgetRulesOf = (guests: readonly InstalledGuest[]): GuestInlineWidgetRule[] => guests.flatMap((guest) => {
  if (!guest.inlineWidgets || !guestMay(guest, 'inlineWidgets')) return [];
  return guest.inlineWidgets.map((widget) => ({
    guestId: guest.id,
    name: widget.name,
    args: widget.args,
    urls: widget.urls,
    template: widget.widget,
    content: widget.content,
  }));
});

const identifierLabel = (identifier: string): string => (/^\d+$/.test(identifier) ? `#${identifier}` : identifier);

const pickArgs = (rule: GuestInlineWidgetRule, values: Readonly<Record<string, string>>): Record<string, string> | null => {
  const args: Record<string, string> = {};
  for (const name of rule.args) {
    const value = values[name];
    if (value === undefined || value.length > GUEST_INLINE_WIDGET_ARG_MAX) return null;
    args[name] = value;
  }
  return args;
};

export const claimInlineWidgetLink = (rules: readonly GuestInlineWidgetRule[], href: string): GuestInlineWidgetClaim | null => {
  if (!rules.some((rule) => rule.urls)) return null;
  const url = parseGuestLinkUrl(href);
  if (!url) return null;
  return firstGuestUrlMatch(rules, url, (rule, urls) => {
    const match = matchGuestLinkUrls(urls, url);
    if (!match) return null;
    const values = { id: match.identifier, url: match.url };
    const args = pickArgs(rule, values);
    return args ? { rule, args, values, link: href, label: identifierLabel(match.identifier) } : null;
  });
};

const INLINE_CALL = /^ui:([A-Za-z0-9]{1,64})\((.*)\)$/s;
const callArgsSchema = z.array(z.string());

const parseCallArgs = (text: string): string[] | null => {
  if (text.trim() === '') return [];
  try {
    const parsed = callArgsSchema.safeParse(JSON.parse(`[${text}]`));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const linkedCallValues = (rule: GuestInlineWidgetRule, urls: GuestLinkUrls, given: Record<string, string>): { values: Record<string, string>; link: string | null } | null => {
  const written = given.url;
  if (written === undefined) {
    const id = given.id;
    return id !== undefined && isGuestLinkIdentifier(urls, id) ? { values: given, link: null } : null;
  }
  const url = parseGuestLinkUrl(written);
  const match = url ? firstGuestUrlMatch([rule], url, (_rule, ruleUrls) => matchGuestLinkUrls(ruleUrls, url)) : null;
  return match ? { values: { ...given, id: match.identifier, url: match.url }, link: written.trim() } : null;
};

export const claimInlineWidgetCall = (rules: readonly GuestInlineWidgetRule[], code: string): GuestInlineWidgetClaim | null => {
  if (rules.length === 0) return null;
  const call = INLINE_CALL.exec(code.trim());
  const name = call?.[1];
  if (!call || !name || !GUEST_BLOCK_NAME.test(name)) return null;
  const rule = rules.find((candidate) => candidate.name === name);
  const written = rule ? parseCallArgs(call[2] ?? '') : null;
  if (!rule || !written || written.length !== rule.args.length) return null;
  const given = Object.fromEntries(rule.args.map((arg, index) => [arg, written[index] ?? '']));
  const linked = rule.urls ? linkedCallValues(rule, rule.urls, given) : { values: given, link: null };
  const args = linked ? pickArgs(rule, linked.values) : null;
  if (!linked || !args) return null;
  const label = rule.urls ? identifierLabel(linked.values.id ?? '') : written[0] ?? rule.name;
  return { rule, args, values: linked.values, link: linked.link, label };
};

export const inlineWidgetKey = (guestId: string, name: string, args: Readonly<Record<string, string>>): string => (
  JSON.stringify([guestId, name, Object.entries(args).sort(([a], [b]) => a.localeCompare(b))])
);

export const inlineWidgetClaimKey = (claim: GuestInlineWidgetClaim): string => inlineWidgetKey(claim.rule.guestId, claim.rule.name, claim.args);

export const filledInlineWidgetTemplate = (claim: GuestInlineWidgetClaim): GuestInlineWidget | null => {
  if (!claim.rule.template) return null;
  const filled = guestInlineWidgetSchema.safeParse(fillGuestInlineWidget(claim.rule.template, claim.values));
  return filled.success ? filled.data : null;
};

const currentByMachine = new Map<string | null, { key: string; rules: readonly GuestInlineWidgetRule[] }>();
const stableRules = (nodeId: string | null, rules: readonly GuestInlineWidgetRule[]): readonly GuestInlineWidgetRule[] => {
  const key = JSON.stringify(rules);
  const current = currentByMachine.get(nodeId);
  if (current?.key === key) return current.rules;
  currentByMachine.set(nodeId, { key, rules });
  return rules;
};

export const useGuestInlineWidgetRules = (): readonly GuestInlineWidgetRule[] => {
  const nodeId = React.useContext(GuestMachineContext);
  const scope = React.useContext(ChatGuestScopeContext);
  const guests = useGuestsOn(nodeId);
  const rules = React.useMemo(() => guestInlineWidgetRulesOf(guests.filter((guest) => !scope || isGuestInFolders(guest, scope.paths))), [guests, scope]);
  return React.useMemo(() => stableRules(nodeId, rules), [nodeId, rules]);
};
