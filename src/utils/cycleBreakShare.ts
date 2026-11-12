/** Scheduled break share over a complete repeating cycle, including the final break. */
export function cycleBreakShare(mode: 'pomodoro' | 'ultradian', focus: number, shortBreak: number, longBreak: number, rounds: number) {
  const focusMinutes = mode === 'pomodoro' ? focus * rounds : focus;
  const breakMinutes = mode === 'pomodoro' ? shortBreak * (rounds - 1) + longBreak : longBreak;
  const totalMinutes = focusMinutes + breakMinutes;
  return { focusMinutes, breakMinutes, totalMinutes, percentage: totalMinutes > 0 ? breakMinutes / totalMinutes * 100 : 0 };
}
