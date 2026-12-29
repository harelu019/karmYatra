import React, { useState } from 'react';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { Download, Share, X } from 'lucide-react';
import { CaptureDialog } from '@/components/capture/CaptureDialog';
import { isDesktopApp } from '@/lib/platform/runtime';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'compact' | 'full';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'navbar', className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isDesktopApp()) return null;

  // If already running as an installed standalone PWA, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    if (variant === 'compact') {
      return (
        <button
          onClick={install}
          title="Install karmyatra. App"
          aria-label="Install karmyatra. App"
          className={`touch-target-expand flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-colors ${className}`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      );
    }

    return (
      <button
        onClick={install}
        title="Install karmyatra. on your desktop or device"
        aria-label="Install karmyatra. App"
        className={`touch-target-expand relative flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-primary text-xs font-semibold text-primary-foreground shadow-sm shadow-primary/25 transition-[transform,background-color] hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95 sm:h-8 sm:w-auto sm:px-2.5 ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline whitespace-nowrap">Install App</span>
      </button>
    );
  }

  // iOS Safari flow (beforeinstallprompt is not supported by WebKit)
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          title="Install karmyatra. on iPhone or iPad"
          aria-label="Install karmyatra. on iOS"
          className={`touch-target-expand relative flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-border/80 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-8 sm:w-auto sm:px-2.5 ${className}`}
        >
          <Share className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="hidden sm:inline whitespace-nowrap">Add to Home Screen</span>
        </button>

        <CaptureDialog
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Install karmyatra."
          className="app-popup-surface max-w-sm rounded-2xl bg-card border border-border p-6 shadow-2xl relative"
        >
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="absolute top-4 right-4 p-1 text-muted-foreground hover:text-foreground rounded-lg"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-primary-foreground">
              <img src="/icon-192.png" alt="karmyatra. logo" className="w-8 h-8 rounded-lg" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">Install karmyatra.</h3>
              <p className="text-xs text-muted-foreground">Add to iPhone / iPad Home Screen</p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-muted-foreground leading-relaxed bg-muted/40 p-3.5 rounded-xl border border-border/50">
            <p className="flex items-start gap-2">
              <span className="font-bold text-foreground bg-primary/10 w-5 h-5 rounded-full flex items-center justify-center shrink-0">1</span>
              <span>Tap the <strong>Share</strong> icon in Safari toolbar at the bottom of your screen.</span>
            </p>
            <p className="flex items-start gap-2">
              <span className="font-bold text-foreground bg-primary/10 w-5 h-5 rounded-full flex items-center justify-center shrink-0">2</span>
              <span>Scroll down and select <strong>Add to Home Screen</strong>.</span>
            </p>
            <p className="flex items-start gap-2">
              <span className="font-bold text-foreground bg-primary/10 w-5 h-5 rounded-full flex items-center justify-center shrink-0">3</span>
              <span>Tap <strong>Add</strong> in the top right corner.</span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-5 w-full rounded-xl bg-primary text-primary-foreground py-2.5 text-xs font-bold hover:bg-primary/90 transition-colors shadow-sm"
          >
            Got it
          </button>
        </CaptureDialog>
      </>
    );
  }

  return null;
};
