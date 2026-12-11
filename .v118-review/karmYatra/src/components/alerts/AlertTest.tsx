import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
    <div className="flex items-center gap-2">
      <span>Category</span>
      <Select value={category} onValueChange={value => setCategory(value as AlertCategory)}>
        <SelectTrigger aria-label="Test alert category" className="app-control h-8 w-auto min-w-[165px] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="focus">Focus target</SelectItem>
          <SelectItem value="cycleBreak">Cycle break</SelectItem>
          <SelectItem value="breakCountdown">Break countdown</SelectItem>
          <SelectItem value="breakReminder">Break reminder</SelectItem>
          <SelectItem value="flow">Flow milestones</SelectItem>
          <SelectItem value="task">Scheduled tasks</SelectItem>
          <SelectItem value="calendar">Calendar</SelectItem>
          <SelectItem value="routine">Routines</SelectItem>
          <SelectItem value="maintenance">Maintenance</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => start(0)}>Test now</Button><Button size="sm" variant="outline" onClick={() => start(10)}>Test in 10 seconds</Button>{test && <Button size="sm" variant="outline" onClick={() => { test.cancel(); setTest(null); }}>Cancel test</Button>}</div>
    {test && <p role="status" className="text-muted-foreground">{row ? `Status: ${row.status}. Audio: ${row.audio}. Banner: ${row.banner}.` : 'Preparing test…'}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {row && row.status !== 'armed' && <div className="flex flex-wrap gap-3">
      <div className="flex items-center gap-2">
        <span>Did you hear it?</span>
        <Select value={heard || 'unset'} onValueChange={v => setHeard(v === 'unset' ? '' : v)}>
          <SelectTrigger aria-label="Did you hear it?" className="app-control h-8 w-24 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="unset">Choose</SelectItem><SelectItem value="Yes">Yes</SelectItem><SelectItem value="No">No</SelectItem></SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <span>Did the banner appear?</span>
        <Select value={seen || 'unset'} onValueChange={v => setSeen(v === 'unset' ? '' : v)}>
          <SelectTrigger aria-label="Did the banner appear?" className="app-control h-8 w-24 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="unset">Choose</SelectItem><SelectItem value="Yes">Yes</SelectItem><SelectItem value="No">No</SelectItem></SelectContent>
        </Select>
      </div>
    </div>}
  </section>;
}
