/**
 * Canonical stacking-order registry for global floating surfaces and overlays.
 * Keep every high-priority portal layer strictly ordered here so a new dialog,
 * popover, or curtain can never accidentally bury reminders, syntax guides, or alarms.
 *
 * Tailwind arbitrary z-index classes in components must match these values (guarded
 * by `tests/contextualDialogVisibility.test.ts` and `tests/layerRegistry.test.ts`).
 */
export const APP_LAYERS = {
  floatingTimer: 50,
  dialogBackdrop: 50,
  dialogContent: 50,
  immersionBackdrop: 10000,
  immersionContent: 10001,
  immersionBlackout: 10010,
  untrackedReminder: 10020,
  assignUntrackedOverlay: 10030,
  assignUntrackedContent: 10031,
  floatingSyntaxGuide: 10050,
  alarmRaised: 10070,
  alarmCenteredOverlay: 11400,
} as const;

export type AppLayerName = keyof typeof APP_LAYERS;

/**
 * Strict ascending ordering invariants for floating layers that can coexist.
 * Used by contract tests and safe runtime audits.
 */
export const APP_LAYER_ORDER_INVARIANTS: ReadonlyArray<readonly [AppLayerName, AppLayerName]> = [
  ['floatingTimer', 'immersionBackdrop'],
  ['immersionBackdrop', 'immersionContent'],
  ['immersionContent', 'immersionBlackout'],
  ['immersionBlackout', 'untrackedReminder'],
  ['untrackedReminder', 'assignUntrackedOverlay'],
  ['assignUntrackedOverlay', 'assignUntrackedContent'],
  ['assignUntrackedContent', 'floatingSyntaxGuide'],
  ['floatingSyntaxGuide', 'alarmRaised'],
  ['alarmRaised', 'alarmCenteredOverlay'],
];

/** Returns any violated `[lower, higher]` stacking pairs (empty array means healthy). */
export function findLayerOrderViolations(
  layers: Readonly<Record<AppLayerName, number>> = APP_LAYERS,
): Array<[AppLayerName, AppLayerName, number, number]> {
  const violations: Array<[AppLayerName, AppLayerName, number, number]> = [];
  for (const [lower, higher] of APP_LAYER_ORDER_INVARIANTS) {
    if (layers[lower] >= layers[higher]) {
      violations.push([lower, higher, layers[lower], layers[higher]]);
    }
  }
  return violations;
}
