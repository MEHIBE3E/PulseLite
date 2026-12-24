import {Download, Share, X} from 'lucide-react';
import React, {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, isSafari, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-white/15 bg-white/5 text-white transition hover:bg-white/10 ${
          compact ? 'min-h-[40px] px-3 text-xs font-medium' : 'min-h-[40px] px-4 py-2 text-sm font-medium'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-white/15 bg-white/5 text-white transition hover:bg-white/10 ${
            compact ? 'min-h-[40px] px-3 text-xs font-medium' : 'min-h-[40px] px-4 py-2 text-sm font-medium'
          }`}
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>Add to iPhone</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/80 p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] backdrop-blur-sm sm:items-center">
            <div className="w-full max-w-sm border border-white/10 bg-[#0F0F0F] p-6">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-white">
                  Install on iPhone or iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="flex h-10 w-10 items-center justify-center rounded-md text-[#AAAAAA] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {!isSafari && (
                <p className="mt-3 rounded border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                  For best background lock-screen audio, open this page in <strong className="text-white">Safari</strong>.
                </p>
              )}
              <ol className="mt-4 space-y-3 text-sm text-[#CCCCCC]">
                <li className="flex items-center gap-2">
                  <span className="font-mono text-xs text-[#AAAAAA]">1.</span>
                  <span>Tap</span>
                  <Share className="inline h-4 w-4 text-white" />
                  <strong className="text-white">Share</strong>
                  <span>in the Safari toolbar.</span>
                </li>
                <li>
                  <span className="font-mono text-xs text-[#AAAAAA] mr-2">2.</span>
                  Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  <span className="font-mono text-xs text-[#AAAAAA] mr-2">3.</span>
                  Open <strong className="text-white">PulseLite</strong> from your Home Screen for full-screen playback.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 min-h-[44px] w-full rounded-md bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-white/90"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
