import { GUEST_BLOCK_NAME, SERVICE_INLINE_WIDGETS_MAX, type GuestInlineWidget, type ServiceInlineWidgetUpdate, GUEST_INLINE_WIDGET_ARG_MAX, GUEST_INLINE_WIDGET_ARGS_MAX, isGuestApproved, isGuestRequestPath, requestedGuestCapabilities } from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import { guestIdOfServiceToken, proxyGuestServiceRequest } from './service.js';
import type { GuestServiceRequest } from './service.js';
import type { GuestRecord, JsonValue } from './contracts.js';

const CONTENT_TIMEOUT_MS = 5_000;
const CONTENT_ANSWER_MAX = 64_000;
const ACTION_ANSWER_MAX = 16_000;

const argsSchema = z.record(z.string(), z.string().max(GUEST_INLINE_WIDGET_ARG_MAX))
  .refine((args) => Object.keys(args).length <= GUEST_INLINE_WIDGET_ARGS_MAX);

export const inlineWidgetContentRequestSchema = z.object({ name: z.string().regex(GUEST_BLOCK_NAME), args: argsSchema }).strict();

export const inlineWidgetActionRequestSchema = z.object({
  name: z.string().regex(GUEST_BLOCK_NAME),
  args: argsSchema,
  path: z.string().refine(isGuestRequestPath),
  body: z.json().optional(),
}).strict();

export const mayGuestDrawInlineWidgets = (guest: GuestRecord) => Boolean(guest.inlineWidgets?.length)
  && guest.enabled !== false
  && guest.capabilityGrants?.includes('inlineWidgets') === true
  && isGuestApproved({ requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants });

type WidgetGuest = GuestRecord & { service: NonNullable<GuestRecord['service']> };

const declaresArgs = (declared: readonly string[], args: Record<string, string>) => {
  const keys = Object.keys(args);
  return keys.length === declared.length && declared.every((arg) => keys.includes(arg));
};

export const inlineWidgetDeclared = (guest: GuestRecord, name: string, args: Record<string, string>) => (
  guest.inlineWidgets?.some((widget) => widget.name === name && declaresArgs(widget.args, args)) ?? false
);

export const declaredInlineWidget = (guest: GuestRecord | null | undefined, name: string, args: Record<string, string>) => {
  if (!guest?.service || !mayGuestDrawInlineWidgets(guest) || !guest.capabilityGrants?.includes('service')) return null;
  const widget = guest.inlineWidgets?.find((candidate) => candidate.name === name);
  if (!widget || !declaresArgs(widget.args, args)) return null;
  const widgetGuest: WidgetGuest = { ...guest, service: guest.service };
  return { guest: widgetGuest, widget };
};

type ServiceCall = Pick<GuestServiceRequest, 'path' | 'body' | 'timeoutMs' | 'headers'> & { responseMax: number };

export const callInlineWidgetService = (guest: WidgetGuest, persistPath: string, idleStopMs: number, call: ServiceCall, callService = proxyGuestServiceRequest) => callService({
  guestId: guest.id,
  guestName: guest.name,
  packageRoot: guest.packageRoot,
  service: guest.service,
  granted: guest.capabilityGrants,
  persistPath,
  method: 'POST',
  idleStopMs: guest.service.keepRunning ? undefined : idleStopMs,
  ...call,
});

const parseWidget = (text: string): GuestInlineWidget | null => {
  try {
    const widget = guestInlineWidgetSchema.safeParse(JSON.parse(text));
    return widget.success ? widget.data : null;
  } catch {
    return null;
  }
};

export const readInlineWidgetContent = async (guest: WidgetGuest, path: string, request: { name: string; args: Record<string, string> }, persistPath: string, idleStopMs: number, headers?: Record<string, string>, callService = proxyGuestServiceRequest) => {
  const answer = await callInlineWidgetService(guest, persistPath, idleStopMs, {
    path,
    body: JSON.stringify(request),
    timeoutMs: CONTENT_TIMEOUT_MS,
    responseMax: CONTENT_ANSWER_MAX,
    headers,
  }, callService);
  return answer.status === 200 ? parseWidget(answer.body) : null;
};

export const runInlineWidgetAction = async (guest: WidgetGuest, path: string, body: JsonValue | undefined, persistPath: string, idleStopMs: number, headers?: Record<string, string>, callService = proxyGuestServiceRequest) => {
  const answer = await callInlineWidgetService(guest, persistPath, idleStopMs, {
    path,
    ...(body !== undefined && { body: JSON.stringify(body) }),
    responseMax: ACTION_ANSWER_MAX,
    headers,
  }, callService);
  return answer.status >= 200 && answer.status < 300;
};

const updateKey = (name: string, args: Record<string, string>) => JSON.stringify([name, Object.entries(args).sort(([a], [b]) => a.localeCompare(b))]);

type HeldWidget = Omit<ServiceInlineWidgetUpdate, 'widget'> & { widget: GuestInlineWidget };

export const createInlineWidgetUpdates = ({ guestIdOfToken = guestIdOfServiceToken }: { guestIdOfToken?: (token: string) => string | null } = {}) => {
  const held = new Map<string, { token: string; widgets: Map<string, HeldWidget> }>();

  const current = (guestId: string) => {
    const entry = held.get(guestId);
    if (!entry) return null;
    if (guestIdOfToken(entry.token) === guestId) return entry;
    held.delete(guestId);
    return null;
  };

  return {
    set: (guestId: string, token: string, update: ServiceInlineWidgetUpdate, mayChange = () => true): 'changed' | 'unchanged' | 'limited' | 'ended' => {
      if (guestIdOfToken(token) !== guestId) return 'ended';
      const entry = current(guestId);
      const widgets = entry?.token === token ? entry.widgets : new Map<string, HeldWidget>();
      const key = updateKey(update.name, update.args);
      const previous = widgets.get(key);
      if (update.widget === null && !previous) return 'unchanged';
      if (update.widget !== null && previous && JSON.stringify(previous.widget) === JSON.stringify(update.widget)) return 'unchanged';
      if (!mayChange()) return 'limited';
      widgets.delete(key);
      if (update.widget !== null) widgets.set(key, { name: update.name, args: update.args, widget: update.widget });
      while (widgets.size > SERVICE_INLINE_WIDGETS_MAX) {
        const oldest = widgets.keys().next().value;
        if (oldest === undefined) break;
        widgets.delete(oldest);
      }
      if (widgets.size === 0) held.delete(guestId);
      else held.set(guestId, { token, widgets });
      return 'changed';
    },

    clearGuest: (guestId: string) => held.delete(guestId),

    dropEnded: (guestId: string) => held.has(guestId) && current(guestId) === null,

    list: (guestId: string) => [...(current(guestId)?.widgets.values() ?? [])],
  };
};

export const inlineWidgetUpdates = createInlineWidgetUpdates();
