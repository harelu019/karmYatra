import type { ActiveChill } from '@/types/chill';
import type { ActiveFocusSession } from '@/types/focus';
import type { SegmentTask } from '@/types/tasks';
import type { LuminaSettings } from '@/types/settings';
import { chillAlertId, chillAlertTime } from '@/utils/chillTime';
import { formatDurationSeconds } from '@/utils/focusTime';
import { planTaskReminders, localNotificationTimestamp } from '@/utils/taskReminders';
import { taskTargetAlarm } from '@/utils/taskFocusProgress';
import { focusAlertDeadline } from '@/utils/timerAlertReplication';
import type { AlertInput, TimerAlertContext } from './model';
import { DEFAULT_ALARM_PRESET } from './presets';
import { resolveAlertPolicy, type AlertCategory, type AlertPolicyOverride } from './policy';

export interface AlertFact {
  id: string;
  category: AlertCategory;
  fireAt: number;
  title: string;
  body: string;
  route: string;
  taskId?: string;
  timerContext?: TimerAlertContext;
  remoteTimer?: boolean;
  expiresAt?: number;
  override?: AlertPolicyOverride;
}
export const dateKey = (d: Date) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');

export function applyAlertPolicy(fact: AlertFact, settings: LuminaSettings): AlertInput | null {
  // The executor rechecks quiet hours in local civil time immediately before delivery.
  // Keep channel choices intact in the snapshot in case the device wakes after quiet hours.
  const policy = resolveAlertPolicy({...settings, quietHoursEnabled: false}, fact.category, fact.fireAt, fact.override);
  if (!policy.enabled) return null;
  return {id:fact.id, category:fact.category, title:fact.title, body:fact.body, route:fact.route,
    ...(fact.timerContext ? {timerContext:fact.timerContext} : {}),
    ...(fact.taskId ? {taskId:fact.taskId} : {}), ...(fact.remoteTimer ? {remoteTimer:true} : {}), fireAt:fact.fireAt, expiresAt: Math.min(fact.expiresAt ?? Infinity, fact.fireAt + Math.max(1_000, policy.graceMinutes * 60_000)),
    soundMode: policy.soundMode, soundVolume: policy.volume, rampSeconds: policy.rampSeconds,
    chimePreset: policy.soundMode === 'alarm' ? (settings.alarmPreset || DEFAULT_ALARM_PRESET) : settings.chimePreset,
    systemNotification: policy.banner, paused: policy.paused,
    privateBanner: policy.privateBanner, attention: policy.attention, fullscreen: policy.fullscreen,
    ...(settings.quietHoursEnabled && !policy.quietException ? {quietHours: {start: settings.quietHoursStart, end: settings.quietHoursEnd}} : {}),
  };
}

function timerContext(session: ActiveFocusSession | null, taskTitle = session?.taskTitle, completedPhase?: 'focus' | 'break'): TimerAlertContext | undefined {
  const context: TimerAlertContext = {};
  // Leave room for the current phase completion even for unusually old snapshots.
  const validCount = (count: number | undefined): count is number =>
    typeof count === 'number' && Number.isInteger(count) && count >= 0 && count < 0xffffffff;
  if (session && session.mode !== 'flow') {
    if (validCount(session.completedFocusCycles)) context.focusCycles = session.completedFocusCycles + Number(completedPhase === 'focus');
    else if (completedPhase === 'focus' && validCount(session.round)) context.focusCycles = Math.max(1, session.round);
    if (validCount(session.completedBreakCycles)) context.breakCycles = session.completedBreakCycles + Number(completedPhase === 'break');
  }
  if (typeof taskTitle === 'string' && taskTitle.trim()) context.taskTitle = Array.from(taskTitle.trim()).slice(0, 256).join('');
  if (Object.keys(context).length) return context;
}

export function timerFacts(uid: string, session: ActiveFocusSession | null, chill: ActiveChill | null, settings: LuminaSettings, now: number,
  interval = settings.flowAlertIntervalMinutes, target = taskTargetAlarm(session)): AlertFact[] {
  const facts: AlertFact[] = [];
  const chillAt = chill && chillAlertTime(chill);
  const chillId = chillAlertId(uid, chill);
  if (chill && chillId && chillAt) {
    const countdown = chill.mode === 'countdown';
    const category = countdown ? 'breakCountdown' : 'breakReminder';
    facts.push({id: chillId, category, fireAt: chillAt, route: '/focus?tab=break',
      title: countdown ? 'Break time is up' : 'Break reminder',
      body: countdown ? 'Your Break timer is counting overtime.' : 'Your Break timer is still running.',
      ...(countdown ? { timerContext: { breakDeadline: chillAt } } : {}),
      override: {
        soundMode: chill.chime ? settings.alertCategoryPolicies?.[category]?.soundMode ?? 'chime' : 'silent',
        banner: settings.alertCategoryPolicies?.[category]?.banner ?? chill.notification,
        ...chill.alertPolicy,
      }});
  }
  if (target) facts.push({id: target.id, category: 'focus', override:session?.focusAlertPolicy, fireAt: target.fireAt, route: '/focus', taskId: target.taskId,
    timerContext: timerContext(session, target.title),
    title: 'Task focus target reached', body: `${target.title} has reached ${formatDurationSeconds(target.targetSeconds)} of focus. Your timer keeps counting.`});
  if (session?.status !== 'running') return facts;
  if (session.mode === 'flow') {
    if (interval <= 0) return facts;
    const period = interval * 60_000;
    const origin = session.lastTickAt - session.elapsedSeconds * 1000;
    const reached = Math.max(0, Math.floor((now - origin) / period));
    // Keep the latest elapsed milestone during recovery and arm the next one.
    for (const step of [reached, reached + 1]) {
      if (step === 0) continue;
      facts.push({id: `flow:${session.sessionId}:${interval}:${step}`, category:'flow', override: session.focusAlertPolicy, fireAt:origin + step * period,
        route:'/focus', title:'Flow milestone', body:`You have been focused for ${step * interval} minutes.`, timerContext: timerContext(session)});
    }
    return facts;
  }
  const fireAt = focusAlertDeadline(session);
  const base = `focus:${session.sessionId}:${session.phase}:${session.startedAt}`;
  const isFocus = session.phase === 'focus';
  const context = timerContext(session, session.taskTitle, isFocus ? 'focus' : 'break');
  facts.push({id:`${base}:end:${session.targetDurationSeconds}`, category:isFocus ? 'focus' : 'cycleBreak', override:isFocus ? session.focusAlertPolicy : session.breakAlertPolicy, fireAt, route:'/focus',
    title:isFocus ? `Focus block ${context?.focusCycles ?? 1} complete` : 'Break complete', timerContext: context,
    body:isFocus ? 'Your break is ready. Focus time keeps counting until you move on.' : settings.autoAdvanceTimer ? 'Your break has ended.' : 'Your break target is reached. Break time keeps counting until you start focus.'});
  if (!isFocus && settings.breakOneMinuteWarning && session.targetDurationSeconds > 60 && fireAt > now) {
    facts.push({id:`${base}:warning:${session.targetDurationSeconds}`, category:'cycleBreak', fireAt:fireAt - 60_000, expiresAt:fireAt - 1,
      route:'/focus', title:'One minute left in your break', body:'Your next focus block is nearly ready.', timerContext: timerContext(session), override:{...session.breakAlertPolicy, soundMode:'silent', attention:false}});
  }
  return facts;
}

export function scheduledFacts(tasks: SegmentTask[], settings: LuminaSettings, now: number, uid: string, backupAt: number | null): AlertFact[] {
  const facts: AlertFact[] = planTaskReminders(tasks, settings, now - 86_400_000).map(reminder => ({id:reminder.id, title:reminder.title, body:reminder.body, route:reminder.route, taskId:reminder.taskId, fireAt:reminder.fireAt, category:'task', override:reminder.alertPolicy, expiresAt:reminder.eventAt + 60_000}));
  const weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  for (let offset = -1; offset < 8; offset++) {
    const day = new Date(now);
    day.setDate(day.getDate()+offset);
    const date = dateKey(day);
    const routine = (key: string, title: string, body: string, time: string, route: string) => {
      const fireAt = localNotificationTimestamp(date, time);
      if (fireAt !== null) facts.push({id:`routine:${key}:${date}`, category:'routine', title, body, route, fireAt});
    };
    if (settings.routineRemindersEnabled) {
      routine('start-day','A moment to plan your day','Choose what matters most today.',settings.dailyStartReminderTime,'/');
      routine('reflection','Time for a short reflection','Capture what you want to carry forward.',settings.dailyReflectionReminderTime,'/');
    }
    if (settings.weeklyReviewEnabled && weekdays[day.getDay()] === settings.weeklyReviewDay) {
      routine('weekly-review','Time for your weekly review','Look back on the week and choose what comes next.',settings.weeklyReviewTime,'/analysis');
    }
  }
  if (settings.backupReminderEnabled) {
    const day = 86_400_000;
    const due = backupAt ? backupAt + 30*day : 0;
    if (now >= due) {
      const period = Math.floor((now - due) / ((backupAt ? 7 : 30) * day));
      facts.push({id:`backup:${uid}:${period}`, category:'maintenance', fireAt:now,
        title:'Time for a backup', body:'Save a copy of your workspace in Data & Storage.', route:'/settings?category=data'});
    }
  }
  return facts;
}

export function alertRoute(route: string, taskId?: string): string | null {
  if (!/^\/(?:$|focus(?:\?tab=break)?$|tasks$|schedule(?:\?[^#\\]*)?$|analysis$|settings\?category=(?:data|plugins|notificationsSound)$)/.test(route)) return null;
  return taskId && route === '/tasks' ? `/tasks?taskId=${encodeURIComponent(taskId)}` : route;
}
