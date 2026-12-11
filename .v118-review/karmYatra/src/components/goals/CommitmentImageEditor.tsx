import { useRef, useState, useEffect } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { MAX_COMMITMENT_IMAGES, prepareCommitmentImage, type CommitmentImage } from '@/utils/commitmentImages';

export function CommitmentImageEditor({ images, onChange, onBusyChange, disabled = false }: {
  images: CommitmentImage[]; onChange: (images: CommitmentImage[]) => void;
  onBusyChange: (busy: boolean) => void; disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => { generation.current++; }, []);
  const upload = async (files: File[]) => {
    if (!files.length || busy || disabled) return;
    if (images.length + files.length > MAX_COMMITMENT_IMAGES) { setError('Keep up to 3 images. Remove one before adding more.'); return; }
    const run = ++generation.current;
    setBusy(true); onBusyChange(true); setError('');
    try {
      const added: CommitmentImage[] = [];
      for (const file of files) added.push(await prepareCommitmentImage(file));
      if (run === generation.current) onChange([...images, ...added]);
    } catch (err) { if (run === generation.current) setError(err instanceof Error ? err.message : 'Could not add images.'); }
    finally { if (run === generation.current) { setBusy(false); onBusyChange(false); } }
  };
  return <fieldset disabled={disabled || busy} className="space-y-2">
    <legend className="mb-2 text-xs font-semibold text-muted-foreground">Your inspiration · {images.length} / 3 images</legend>
    <div className="grid grid-cols-3 gap-2">
      {images.map((image, index) => <div key={image.id} className="min-w-0 space-y-1.5"><div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-border"><img src={image.src} alt={image.alt} className="h-full w-full object-contain" /><button type="button" aria-label={`Remove image ${index + 1}`} onClick={() => onChange(images.filter(item => item.id !== image.id))} className="absolute right-1 top-1 rounded-full bg-black/70 p-1.5 text-white"><X className="h-3 w-3" /></button></div><input aria-label={`Description of image ${index + 1}`} value={image.alt} maxLength={120} onChange={event => onChange(images.map(item => item.id === image.id ? { ...item, alt: event.target.value } : item))} placeholder="Image description" className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-[10px]" /></div>)}
      {images.length < MAX_COMMITMENT_IMAGES && <button type="button" onClick={() => input.current?.click()} className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/35 bg-primary/5 text-[10px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}{busy ? 'Preparing…' : 'Add images'}</button>}
    </div>
    <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" aria-label="Attach inspiration images" className="sr-only" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void upload(files); }} />
    <p className="text-[10px] leading-relaxed text-muted-foreground">Up to 3 images. They gently shuffle on your wall. Add a description for each image.</p>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </fieldset>;
}
