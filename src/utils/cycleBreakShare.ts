/** Scheduled break share over a complete repeating cycle, including the final break. */
export function cycleBreakShare(mode: 'pomodoro' | 'ultradian', focus: number, shortBreak: number, longBreak: number, rounds: number) {
  const focusMinutes = mode === 'pomodoro' ? focus * rounds : focus;
  const breakMinutes = mode === 'pomodoro' ? shortBreak * (rounds - 1) + longBreak : longBreak;
  const totalMinutes = focusMinutes + breakMinutes;
  return { focusMinutes, breakMinutes, totalMinutes, percentage: totalMinutes > 0 ? breakMinutes / totalMinutes * 100 : 0 };
}

/** Break share within a single focus + break session. */
export function singleSessionBreakShare(focus: number, breakMinutes: number) {
  const safeFocus = Math.max(0, focus);
  const safeBreak = Math.max(0, breakMinutes);
  const totalMinutes = safeFocus + safeBreak;
  return {
    focusMinutes: safeFocus,
    breakMinutes: safeBreak,
    totalMinutes,
    percentage: totalMinutes > 0 ? (safeBreak / totalMinutes) * 100 : 0,
  };
}

