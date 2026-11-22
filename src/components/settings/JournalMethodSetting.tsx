import { useState } from 'react';
import { JournalMethodEditor } from '@/components/today/JournalMethodEditor';
import type { JournalMethod } from '@/utils/journalMethods';

export function JournalMethodSetting({ value, onApply }: {
  value: JournalMethod;
  onApply: (method: JournalMethod) => Promise<void>;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);

  const apply = async (method: JournalMethod) => {
    setIsSaving(true);
    try {
      await onApply(method);
    } finally {
      setIsSaving(false);
    }
  };

  return <>
    <p className="text-sm">Current method <strong>{value.name}</strong></p>
    <JournalMethodEditor key={`${JSON.stringify(value)}:${editorRevision}`} current={value} disabled={isSaving}
      onCancel={() => setEditorRevision(revision => revision + 1)} onApply={method => void apply(method)} />
  </>;
}
