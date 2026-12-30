import * as React from 'react';
import { ExternalLink, History, X } from 'lucide-react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { useDesktopUpdater } from '@/context/DesktopUpdaterContext';
import { parseChangelog } from '@/utils/changelog';
import { GITHUB_RELEASES_URL } from '@/utils/desktopUpdaterPolicy';
import { isDesktopApp } from '@/lib/platform/runtime';
import changelogMarkdown from '../../../CHANGELOG.md?raw';

interface ChangelogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ChangelogModal({ open, onOpenChange }: ChangelogModalProps) {
  const entries = React.useMemo(
    () =>
      parseChangelog(changelogMarkdown).filter(
        (entry) => !(entry.isUnreleased && entry.blocks.length === 0),
      ),
    [],
  );

  const { openReleasesPage } = useDesktopUpdater();

  const handleDesktopOpenReleases = React.useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isDesktopApp()) return;
    event.preventDefault();
    void openReleasesPage();
  }, [openReleasesPage]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[10025] bg-[var(--app-scrim-bg)]" />
        <Dialog.Content
          popupLayout="standard"
          className="z-[10026] max-w-[38rem] overflow-hidden app-popup-surface rounded-[24px] border border-border/80 text-foreground shadow-2xl"
        >
          <Dialog.Header className="flex items-start justify-between gap-3 border-b border-border/60 px-6 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <History className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="font-serif text-xl font-semibold tracking-tight text-foreground">
                  What&apos;s New
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-muted-foreground">
                  Release history for karmyatra. (currently v{__APP_VERSION__})
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              aria-label="Close release notes"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </Dialog.Close>
          </Dialog.Header>

          <Dialog.Body className="max-h-[60vh] space-y-6 overflow-y-auto overscroll-contain px-6 py-5">
            {entries.length === 0 ? (
              <p className="text-xs text-muted-foreground">No release notes recorded yet.</p>
            ) : (
              entries.map((entry) => {
                const isCurrent = !entry.isUnreleased && entry.version === __APP_VERSION__;
                return (
                  <article key={entry.version} className="space-y-2.5 border-b border-border/45 pb-5 last:border-b-0 last:pb-0">
                    <header className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2.5">
                        <h3 className="font-mono text-sm font-bold tracking-tight text-foreground">
                          {entry.isUnreleased ? 'Unreleased' : `v${entry.version}`}
                        </h3>
                        {isCurrent && (
                          <span className="text-[11px] font-semibold text-primary">Installed</span>
                        )}
                      </div>
                      {entry.date && (
                        <time className="text-[11px] font-medium text-muted-foreground">
                          {entry.date}
                        </time>
                      )}
                    </header>
                    <div className="space-y-1.5 text-xs leading-relaxed text-foreground/90">
                      {entry.blocks.map((block, index) => {
                        if (block.kind === 'heading') {
                          return (
                            <p
                              key={index}
                              className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground first:pt-0"
                            >
                              {block.text}
                            </p>
                          );
                        }
                        if (block.kind === 'bullet') {
                          return (
                            <div key={index} className="flex items-start gap-2 pl-0.5">
                              <span
                                aria-hidden="true"
                                className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary/70"
                              />
                              <span>{block.text}</span>
                            </div>
                          );
                        }
                        return <p key={index}>{block.text}</p>;
                      })}
                    </div>
                  </article>
                );
              })
            )}
          </Dialog.Body>

          <Dialog.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-6 py-3.5">
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDesktopOpenReleases}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>GitHub Releases</span>
            </a>
            <Dialog.Close className="min-h-9 rounded-xl border border-border px-4 py-1.5 text-xs font-semibold hover:bg-muted transition-colors">
              Close
            </Dialog.Close>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
