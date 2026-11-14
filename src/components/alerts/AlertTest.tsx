import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { runAlertTest, useAlertCenter } from '@/lib/alerts/service';
import type { AlertCategory } from '@/lib/alerts/policy';

export function AlertTest() {
  const { rows } = useAlertCenter();
  const [category, setCategory] = useState<AlertCategory>('focus');
  const [test, setTest] = useState<{ id: string; cancel(): void } | null>(null);
  const [error, setError] = useState('');
  const [heard, setHeard] = useState('');
  const [seen, setSeen] = useState('');
  const row = rows.find(item => item.id === test?.id);
  useEffect(() => () => { test?.cancel(); }, [test]);
  const start = (delay: number) => {
    setError(''); setHeard(''); setSeen('');
    try { setTest(runAlertTest(category, delay)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start the test.'); }
  };
  return <section className="space-y-2 border-b border-border/60 pb-4 text-xs">
    <h3 className="text-sm font-semibold">Test an alert</h3>
    <p className="text-muted-foreground">Tests use this device’s alert delivery and the selected category’s settings. A submitted banner or started audio cannot confirm what you saw or heard.</p>
    <label className="flex items-center gap-2">Category <select value={category} onChange={e => setCategory(e.target.value as AlertCategory)} className="rounded-lg border border-border bg-background px-2 py-1">
      <option value="focus">Focus target</option><option value="cycleBreak">Cycle break</option><option value="breakCountdown">Break countdown</option><option value="breakReminder">Break reminder</option><option value="flow">Flow milestones</option><option value="task">Scheduled tasks</option><option value="calendar">Calendar</option><option value="routine">Routines</option><option value="maintenance">Maintenance</option>
    </select></label>
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => start(0)}>Test now</Button><Button size="sm" variant="outline" onClick={() => start(10)}>Test in 10 seconds</Button>{test && <Button size="sm" variant="outline" onClick={() => { test.cancel(); setTest(null); }}>Cancel test</Button>}</div>
    {test && <p role="status" className="text-muted-foreground">{row ? `Status: ${row.status}. Audio: ${row.audio}. Banner: ${row.banner}.` : 'Preparing test…'}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {row && row.status !== 'armed' && <div className="flex flex-wrap gap-3"><label>Did you hear it? <select value={heard} onChange={e => setHeard(e.target.value)} className="rounded border border-border bg-background"><option value="">Choose</option><option>Yes</option><option>No</option></select></label><label>Did the banner appear? <select value={seen} onChange={e => setSeen(e.target.value)} className="rounded border border-border bg-background"><option value="">Choose</option><option>Yes</option><option>No</option></select></label></div>}
  </section>;
}
