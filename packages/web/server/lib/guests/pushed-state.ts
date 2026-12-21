import type { createInlineWidgetUpdates } from './inline-widgets.js';
import type { createGuestMarks } from './marks.js';

type PushedStateEvent = { type: 'openchamber:guest-marks-changed' | 'openchamber:guest-inline-widgets-changed'; properties: Record<string, never> };
type Store<Set> = { set: Set; dropEnded: (guestId: string) => boolean; clearGuest: (guestId: string) => boolean };

type PushedStateOptions = {
  broadcast: (event: PushedStateEvent) => void;
  marks: Store<ReturnType<typeof createGuestMarks>['set']>;
  inlineWidgets: Store<ReturnType<typeof createInlineWidgetUpdates>['set']>;
};

export const createGuestPushedState = ({ broadcast, marks, inlineWidgets }: PushedStateOptions) => {
  const marksChanged = () => broadcast({ type: 'openchamber:guest-marks-changed', properties: {} });
  const inlineWidgetsChanged = () => broadcast({ type: 'openchamber:guest-inline-widgets-changed', properties: {} });
  return {
    hostCalls: {
      marks: {
        set: (...args: Parameters<typeof marks.set>) => {
          const outcome = marks.set(...args);
          if (outcome === 'changed') marksChanged();
          return outcome;
        },
      },
      inlineWidgets: {
        set: (...args: Parameters<typeof inlineWidgets.set>) => {
          const outcome = inlineWidgets.set(...args);
          if (outcome === 'changed') inlineWidgetsChanged();
          return outcome;
        },
      },
    },
    serviceEnded: (guestId: string) => {
      if (marks.dropEnded(guestId)) marksChanged();
      if (inlineWidgets.dropEnded(guestId)) inlineWidgetsChanged();
    },
    guestDeactivated: (guestId: string) => {
      if (marks.clearGuest(guestId)) marksChanged();
      if (inlineWidgets.clearGuest(guestId)) inlineWidgetsChanged();
    },
  };
};
