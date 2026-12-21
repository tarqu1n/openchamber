import { useGuestInlineWidgetsSync } from '@/hooks/useGuestInlineWidgetsSync';
import { useGuestMarksSync } from '@/hooks/useGuestMarksSync';

export const useGuestPushedStateSync = (): void => {
  useGuestMarksSync();
  useGuestInlineWidgetsSync();
};
