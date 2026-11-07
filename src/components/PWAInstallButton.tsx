import React, { useState } from 'react';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { Download, Share, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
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
          title="Install Karmyatra App"
          aria-label="Install Karmyatra App"
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-all ${className}`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      );
    }

    return (
      <button
        onClick={install}
        title="Install Karmyatra on your desktop or device"
        aria-label="Install Karmyatra App"
        className={`h-8 sm:h-9 px-3 rounded-full text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm shadow-primary/25 transition-all flex items-center gap-1.5 active:scale-95 ${className}`}
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>
    );
  }

  // iOS Safari flow (beforeinstallprompt is not supported by WebKit)
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          title="Install Karmyatra on iPhone or iPad"
          aria-label="Install Karmyatra on iOS"
          className={`h-8 sm:h-9 px-3 rounded-full text-xs font-medium border border-border/80 text-foreground hover:bg-muted transition-all flex items-center gap-1.5 ${className}`}
        >
          <Share className="w-3.5 h-3.5 text-primary" />
          <span className="hidden sm:inline">Add to Home Screen</span>
          <span className="sm:hidden">Install</span>
        </button>

        <AnimatePresence>
          {showIOSGuide && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 surface-tint p-4">
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Install Karmyatra"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="app-popup-surface w-full max-w-sm rounded-2xl bg-card border border-border p-6 shadow-2xl relative"
              >
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="absolute top-4 right-4 p-1 text-muted-foreground hover:text-foreground rounded-lg"
                  aria-label="Close dialog"
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-primary-foreground">
                    <img src="/icon-192.png" alt="Karmyatra logo" className="w-8 h-8 rounded-lg" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground">Install Karmyatra</h3>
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
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-5 w-full rounded-xl bg-primary text-primary-foreground py-2.5 text-xs font-bold hover:bg-primary/90 transition-colors shadow-sm"
                >
                  Got it
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
};
