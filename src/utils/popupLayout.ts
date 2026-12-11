// Pure layout policy for popups. Keeping it free of React makes the breakpoints easy to test.
//
// Presentations:
// - sheet: a bottom sheet on phones for regular dialogs.
// - fullscreen: a full-screen panel on phones for drawers.
// - dialog: a centred box on larger screens.
// - drawer: a full-height panel on the right on larger screens.
//
// Columns follow the width of the screen, so a two-column form never gets squeezed. Drawers are
// capped at two columns. Day closure is row-wise only and does not use columns (see AGENTS.md).

export type PopupLayoutKind = 'dialog' | 'drawer';
export type PopupPresentation = 'sheet' | 'fullscreen' | 'dialog' | 'drawer';
export type PopupColumns = 1 | 2 | 3;

/** Below this width a popup becomes a sheet (dialogs) or a full-screen panel (drawers). */
export const NARROW_BREAKPOINT = 640;
/** Two columns need room for two readable fields side by side. */
export const TWO_COLUMN_MIN_WIDTH = 960;
/** Three columns are used only on wide laptop and desktop screens. */
export const THREE_COLUMN_MIN_WIDTH = 1280;

export interface PopupLayoutInput {
  viewportWidth: number;
  layout: PopupLayoutKind;
  /** The number of columns the content would like. The layout may use fewer. */
  columns?: PopupColumns;
}

export interface PopupLayout {
  presentation: PopupPresentation;
  columns: PopupColumns;
}

/** Choose how a popup is shown and how many columns its body can use. */
export function resolvePopupLayout({ viewportWidth, layout, columns = 1 }: PopupLayoutInput): PopupLayout {
  if (viewportWidth < NARROW_BREAKPOINT) {
    return { presentation: layout === 'drawer' ? 'fullscreen' : 'sheet', columns: 1 };
  }
  const widthColumns: PopupColumns = viewportWidth >= THREE_COLUMN_MIN_WIDTH ? 3 : viewportWidth >= TWO_COLUMN_MIN_WIDTH ? 2 : 1;
  const drawerCap: PopupColumns = layout === 'drawer' ? 2 : 3;
  const effective = Math.min(columns, widthColumns, drawerCap) as PopupColumns;
  return { presentation: layout === 'drawer' ? 'drawer' : 'dialog', columns: effective };
}
