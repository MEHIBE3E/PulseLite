import {WifiOff} from 'lucide-react';
import React from 'react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] left-4 right-4 z-[60] flex items-center justify-center gap-2 border border-amber-400/30 bg-[#1A1407] px-4 py-2.5 text-xs font-medium text-amber-200 md:left-auto md:right-6 md:bottom-24 md:w-auto"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>Offline mode · Local MP3 uploads remain playable</span>
    </div>
  );
};
