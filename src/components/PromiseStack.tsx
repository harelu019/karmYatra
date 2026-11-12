import { surfaceMotion } from '@/lib/uiMotion';
import { PromiseScars } from './PromiseScars';
import { promiseHealLimit, promiseHealCount } from '@/utils/promiseHealing';
import * as React from 'react';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { Calendar, Archive, Edit3, CheckCircle2, Heart, Award } from 'lucide-react';
import type { Promise as UserPromise } from '../types/promises';

interface PromiseStackProps {
  promises: UserPromise[];
  onEdit: (promise: UserPromise) => void;
  onArchive: (promiseId: string) => Promise<void>;
  onRestore?: (promiseId: string) => Promise<void>;
  onCheckIn: (promiseId: string, health: UserPromise['health']) => Promise<void>;
}

const HEALTH_COLORS: Record<UserPromise['health'], { bg: string; border: string; text: string; dot: string }> = {
  'on-track': {
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20 border-l-emerald-500',
    text: 'text-emerald-400',
    dot: 'bg-emerald-500',
  },
  'medium': {
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20 border-l-amber-500',
    text: 'text-amber-400',
    dot: 'bg-amber-500',
  },
  'at-risk': {
    bg: 'bg-rose-500/10',
    border: 'border-rose-500/20 border-l-rose-500',
    text: 'text-rose-400',
    dot: 'bg-rose-500',
  },
  'off-track': {
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20 border-l-purple-500',
    text: 'text-purple-400',
    dot: 'bg-purple-500',
  },
  'completed': {
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/20 border-l-indigo-500',
    text: 'text-indigo-400',
    dot: 'bg-indigo-500',
  },
};

export function PromiseStack({
  promises,
  onEdit,
  onArchive,
  onRestore,
  onCheckIn,
}: PromiseStackProps) {
  const [activeCheckInId, setActiveCheckInId] = useState<string | null>(null);

  if (promises.length === 0) {
    return (
      <div className="app-glass-surface flex flex-col items-center justify-center py-12 text-center border border-dashed border-border rounded-2xl p-6 bg-muted/10">
        <Heart className="w-8 h-8 text-muted-foreground/45 mb-2.5" />
        <p className="text-xs text-muted-foreground">No promises logged in this section.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {promises.map((promise) => {
        const hc = HEALTH_COLORS[promise.health] || HEALTH_COLORS['on-track'];
        const isCompleted = promise.status === 'completed';

        return (
          <motion.div
            key={promise.id}
            {...surfaceMotion()}
            className={`app-glass-surface relative rounded-2xl border border-l-[5px] p-4.5 bg-card transition-colors flex flex-col gap-3 ${hc.border}`}
          >
            <PromiseScars breakCount={promise.breakCount} broken={promise.status === 'broken' || promise.archivedStatus === 'broken'} />
            {/* Title / Description */}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className={`font-bold text-sm sm:text-base leading-snug tracking-tight text-foreground ${isCompleted ? 'line-through opacity-60' : ''}`}>
                  {promise.title}
                </h3>
                {promise.description && (
                  <p className="text-xs text-muted-foreground mt-1 leading-normal max-w-md">
                    {promise.description}
                  </p>
                )}
              </div>

              {/* Edit button */}
              <button
                onClick={() => onEdit(promise)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 transition-colors"
                title="Edit Promise"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Badges and Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-border/40 text-xs">
              <div className="flex items-center gap-3">
                {/* Health Badge */}
                <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold ${hc.bg} ${hc.text}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${hc.dot}`} />
                  <span className="capitalize text-[10px]">{promise.health.replace('-', ' ')}</span>
                </div>

                {promiseHealCount(promise) > 0 && <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">Healed {promiseHealCount(promise)}/{promiseHealLimit(promise)}</span>}
                {/* Type Badge */}
                <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wider">
                  {promise.type}
                </span>

                {/* Deadline */}
                {promise.deadline && (
                  <span className="flex items-center gap-1 text-muted-foreground/80 font-medium text-[10px]">
                    <Calendar className="w-3 h-3" />
                    {promise.deadline}
                  </span>
                )}
              </div>

              {/* Actions Footer */}
              <div className="flex items-center gap-2">
                {/* Archive/Restore */}
                {promise.status === 'archived' ? (
                  onRestore && (
                    <button
                      onClick={() => onRestore(promise.id)}
                      className="px-2.5 py-1 rounded-lg border border-border hover:bg-muted font-medium text-[11px] text-foreground ui-control"
                    >
                      Restore
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => onArchive(promise.id)}
                    className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground ui-control"
                    title="Archive"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Check In Action (if active) */}
                {promise.status === 'active' && (
                  <div className="relative">
                    <button
                      onClick={() => setActiveCheckInId(activeCheckInId === promise.id ? null : promise.id)}
                      className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[11px] ui-control flex items-center gap-1"
                    >
                      Check-In
                    </button>

                    {/* Quick health popup */}
                    {activeCheckInId === promise.id && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setActiveCheckInId(null)} />
                        <div className="app-popup-surface absolute right-0 bottom-full mb-1.5 z-40 bg-[hsl(var(--popover))] border border-border shadow-xl rounded-xl p-1.5 flex flex-col gap-1 w-28">
                          {[
                            { val: 'on-track', label: 'On Track' },
                            { val: 'medium', label: 'Medium' },
                            { val: 'at-risk', label: 'At Risk' },
                            { val: 'off-track', label: 'Off Track' },
                            { val: 'completed', label: 'Completed' },
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              onClick={async () => {
                                await onCheckIn(promise.id, opt.val as any);
                                setActiveCheckInId(null);
                              }}
                              className="text-left w-full px-2.5 py-1 rounded-lg hover:bg-muted text-[10px] font-semibold capitalize text-foreground ui-control"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
