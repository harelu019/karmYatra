import { toast as sonnerToast } from 'sonner';
import { createElement } from 'react';
import { LoaderCircle } from 'lucide-react';

// Routine actions update their own UI. Reserve transient messages for alerts,
// errors and scheduled reminders rather than competing success confirmations.
const quiet: typeof sonnerToast.success = (_message, options) => {
  // A quiet completion must still clear an earlier progress/error notice.
  if (options?.id !== undefined) sonnerToast.dismiss(options.id);
  return options?.id ?? 'suppressed';
};
// Sonner deliberately removes the close button from its built-in loading type.
// A normal toast with a spinner keeps progress notices fully dismissible.
const loading: typeof sonnerToast.loading = (message, options) => sonnerToast.message(message, {
  duration: Infinity,
  ...options,
  dismissible: true,
  closeButton: true,
  icon: createElement(LoaderCircle, { className: 'h-4 w-4 animate-spin motion-reduce:animate-none', 'aria-hidden': true }),
});
export const toast = Object.assign(
  (...args: Parameters<typeof sonnerToast>) => sonnerToast(...args),
  sonnerToast,
  { success: quiet, info: quiet, message: quiet, loading },
);
