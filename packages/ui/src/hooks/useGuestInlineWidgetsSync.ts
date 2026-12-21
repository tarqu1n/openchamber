import React from 'react';

import { isGuestActive } from '@/lib/guests/capabilities';
import { reloadPushedInlineWidgets, resetPushedInlineWidgets } from '@/lib/guests/inline-widget-content';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';

const drawsWidgets = (guest: InstalledGuest) => Boolean(guest.inlineWidgets?.length) && isGuestActive(guest)
  && guest.capabilities.granted.includes('inlineWidgets');

export const useGuestInlineWidgetsSync = (): void => {
  React.useEffect(() => {
    let showing = '';
    let reading = false;
    let again = false;
    const reload = async (): Promise<void> => {
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      do {
        again = false;
        await reloadPushedInlineWidgets();
      } while (again && showing !== '');
      reading = false;
    };
    const followCatalog = (): void => {
      const { guests, runtimeKey } = useGuestsStore.getState();
      const ids = guests.filter(drawsWidgets).map((guest) => guest.id);
      const next = ids.length > 0 ? JSON.stringify([runtimeKey, ids]) : '';
      if (next === showing) return;
      showing = next;
      resetPushedInlineWidgets();
      if (next !== '') void reload();
    };
    followCatalog();
    const stops = [
      useGuestsStore.subscribe((state, previous) => {
        if (state.guests !== previous.guests || state.runtimeKey !== previous.runtimeKey) followCatalog();
      }),
      subscribeOpenchamberEvents((event) => {
        if (event.type !== 'guest-inline-widgets-changed' && event.type !== 'event-stream-ready') return;
        if (showing !== '') void reload();
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, []);
};
