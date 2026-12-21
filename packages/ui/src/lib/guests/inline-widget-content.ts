import type { GuestInlineWidget, JsonValue } from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import { create } from 'zustand';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { machinePluginOf, pluginModeFromId } from '@/lib/surfaces/modes';

import { inlineWidgetClaimKey, inlineWidgetKey, type GuestInlineWidgetClaim } from './inline-widgets.ts';
import { machineInlineWidgetAction, machineInlineWidgetContent } from './machine-client.ts';

const CONTENT_ENTRIES_MAX = 256;

type ContentEntry = { state: 'loading' | 'ready' | 'failed'; widget: GuestInlineWidget | null };

type InlineWidgetContentState = {
  content: ReadonlyMap<string, ContentEntry>;
  busy: ReadonlySet<string>;
};

export const useInlineWidgetContentStore = create<InlineWidgetContentState>(() => ({ content: new Map(), busy: new Set() }));

const setEntry = (key: string, entry: ContentEntry) => useInlineWidgetContentStore.setState((state) => {
  const content = new Map(state.content);
  content.delete(key);
  content.set(key, entry);
  while (content.size > CONTENT_ENTRIES_MAX) {
    const oldest = content.keys().next().value;
    if (oldest === undefined) break;
    content.delete(oldest);
  }
  return { content };
});

const setBusy = (key: string, busy: boolean) => useInlineWidgetContentStore.setState((state) => {
  const next = new Set(state.busy);
  if (busy) next.add(key);
  else next.delete(key);
  return { busy: next };
});

const contentAnswerSchema = z.object({ widget: guestInlineWidgetSchema });

const fetchContent = async (claim: GuestInlineWidgetClaim): Promise<GuestInlineWidget | null> => {
  const request = { name: claim.rule.name, args: claim.args };
  const machine = machinePluginOf(pluginModeFromId(claim.rule.guestId));
  if (machine) {
    const answer = await machineInlineWidgetContent(machine.nodeId, machine.guestId, request);
    return answer.ok ? answer.result.widget : null;
  }
  try {
    const response = await runtimeFetch(`/api/guests/${encodeURIComponent(claim.rule.guestId)}/inline-widgets/content`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    if (!response.ok) return null;
    return contentAnswerSchema.safeParse(await response.json().catch(() => null)).data?.widget ?? null;
  } catch {
    return null;
  }
};

export const loadInlineWidgetContent = (claim: GuestInlineWidgetClaim, again = false): void => {
  if (!claim.rule.content) return;
  const key = inlineWidgetClaimKey(claim);
  const current = useInlineWidgetContentStore.getState().content.get(key);
  if (current && (!again || current.state === 'loading')) return;
  setEntry(key, { state: 'loading', widget: current?.widget ?? null });
  void fetchContent(claim).then((widget) => {
    setEntry(key, widget ? { state: 'ready', widget } : { state: 'failed', widget: current?.widget ?? null });
  });
};

const postAction = async (claim: GuestInlineWidgetClaim, path: string, body: JsonValue | undefined): Promise<boolean> => {
  const request = { name: claim.rule.name, args: claim.args, path, ...(body !== undefined && { body }) };
  const machine = machinePluginOf(pluginModeFromId(claim.rule.guestId));
  if (machine) return (await machineInlineWidgetAction(machine.nodeId, machine.guestId, request)).ok;
  try {
    const response = await runtimeFetch(`/api/guests/${encodeURIComponent(claim.rule.guestId)}/inline-widgets/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    return response.ok;
  } catch {
    return false;
  }
};

export const runInlineWidgetServiceAction = async (claim: GuestInlineWidgetClaim, path: string, body: JsonValue | undefined): Promise<boolean> => {
  const key = inlineWidgetClaimKey(claim);
  if (useInlineWidgetContentStore.getState().busy.has(key)) return true;
  setBusy(key, true);
  try {
    return await postAction(claim, path, body);
  } finally {
    setBusy(key, false);
  }
};

const pushedSchema = z.object({
  widgets: z.array(z.object({ guestId: z.string(), name: z.string(), args: z.record(z.string(), z.string()), widget: guestInlineWidgetSchema }).nullable().catch(null)),
});

type PushedWidgets = z.infer<typeof pushedSchema>['widgets'];

const lastPushed = new Map<string, string>();

export const applyPushedInlineWidgets = (widgets: PushedWidgets): void => {
  for (const pushed of widgets) {
    if (!pushed) continue;
    const key = inlineWidgetKey(pushed.guestId, pushed.name, pushed.args);
    const text = JSON.stringify(pushed.widget);
    if (lastPushed.get(key) === text) continue;
    lastPushed.set(key, text);
    setEntry(key, { state: 'ready', widget: pushed.widget });
  }
  while (lastPushed.size > CONTENT_ENTRIES_MAX) {
    const oldest = lastPushed.keys().next().value;
    if (oldest === undefined) break;
    lastPushed.delete(oldest);
  }
};

export const resetPushedInlineWidgets = (): void => lastPushed.clear();

export const reloadPushedInlineWidgets = async (): Promise<void> => {
  try {
    const response = await runtimeFetch('/api/guests/inline-widgets');
    const parsed = response.ok ? pushedSchema.safeParse(await response.json().catch(() => null)) : null;
    if (parsed?.success) applyPushedInlineWidgets(parsed.data.widgets);
  } catch {
    return;
  }
};
