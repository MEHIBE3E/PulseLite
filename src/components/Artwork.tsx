import {Music2} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {getFallbackArtwork} from '../lib/musicApi';

interface ArtworkProps {
  src?: string;
  alt: string;
  seed?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const Artwork: React.FC<ArtworkProps> = ({
  src,
  alt,
  seed = alt,
  className = '',
  size = 'md',
}) => {
  const [failed, setFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const activeSrc = !failed && src ? src : getFallbackArtwork(seed);

  useEffect(() => {
    setFailed(false);
    setFallbackFailed(false);
  }, [src, seed]);

  if (fallbackFailed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#1C1C1C] via-[#121212] to-[#26060D] text-white/50 ${className}`}
        aria-label={alt}
      >
        <Music2 className={size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-12 w-12' : 'h-6 w-6'} />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => {
        if (!failed && src) setFailed(true);
        else setFallbackFailed(true);
      }}
      className={`object-cover bg-[#141414] ${className}`}
    />
  );
};
