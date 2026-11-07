import { toast as sonnerToast } from 'sonner';

// Routine actions update their own UI. Reserve transient messages for alerts,
// errors and scheduled reminders rather than competing success confirmations.
const quiet: typeof sonnerToast.success = (_message, options) => options?.id ?? 'suppressed';
export const toast = Object.assign(
  (...args: Parameters<typeof sonnerToast>) => sonnerToast(...args),
  sonnerToast,
  { success: quiet, info: quiet, message: quiet },
);
