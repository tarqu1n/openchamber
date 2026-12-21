import type { Application } from '../shared/http-contracts.js';
import { listInstalledGuests } from './catalog.js';
import { mayGuestDrawInlineWidgets, type inlineWidgetUpdates } from './inline-widgets.js';
import { mayGuestShowMarks, type guestMarks } from './marks.js';

type PushedStateRoutesOptions = {
  persistPath: string;
  marks: Pick<typeof guestMarks, 'list'>;
  inlineWidgets: Pick<typeof inlineWidgetUpdates, 'list'>;
};

export const registerGuestPushedStateRoutes = (app: Application, { persistPath, marks, inlineWidgets }: PushedStateRoutesOptions) => {
  app.get(/^\/api\/guests\/marks$/, async (_req, res) => {
    try {
      const guests = await listInstalledGuests({ persistPath });
      res.json({
        marks: guests.filter(mayGuestShowMarks).flatMap((guest) => marks.list(guest.id).map(({ target, mark }) => ({ guestId: guest.id, target, mark }))),
      });
    } catch (error) {
      console.error('Failed to list extension marks:', error);
      res.status(500).json({ error: 'Failed to list extension marks' });
    }
  });

  app.get(/^\/api\/guests\/inline-widgets$/, async (_req, res) => {
    try {
      const guests = await listInstalledGuests({ persistPath });
      res.json({
        widgets: guests.filter(mayGuestDrawInlineWidgets).flatMap((guest) => inlineWidgets.list(guest.id).map(({ name, args, widget }) => ({ guestId: guest.id, name, args, widget }))),
      });
    } catch (error) {
      console.error('Failed to list extension inline widgets:', error);
      res.status(500).json({ error: 'Failed to list extension inline widgets' });
    }
  });
};
