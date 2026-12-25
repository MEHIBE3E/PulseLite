import {Play, Upload} from 'lucide-react';
import React, {useRef, useState} from 'react';
import {TrackRow} from '../components/TrackRow';
import {useLibrary} from '../contexts/LibraryContext';
import {usePlayer} from '../contexts/PlayerContext';
import {formatFileSize} from '../lib/localAudioDb';
import type {Track} from '../types/music';

interface UploadsViewProps {
  onAddToPlaylist: (track: Track) => void;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
}

export const UploadsView: React.FC<UploadsViewProps> = ({
  onAddToPlaylist,
  onRequireAuth,
  onNotify,
}) => {
  const {localTracks, uploadLocalFiles, removeLocalTrack} = useLibrary();
  const {playTrack} = usePlayer();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const added = await uploadLocalFiles(files);
      if (added.length > 0) {
        onNotify(`Added ${added.length} local ${added.length === 1 ? 'track' : 'tracks'}`);
      } else {
        onNotify('No supported audio files selected.');
      }
    } catch {
      onNotify('Could not save audio file to browser storage.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const totalBytes = localTracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Local MP3s</h1>
          <p className="mt-1 text-sm text-[#AAAAAA]">
            Stored privately on this device for guaranteed offline and lock-screen playback.
          </p>
        </div>
        {localTracks.length > 0 && (
          <button
            type="button"
            onClick={() => playTrack(localTracks[0], localTracks)}
            className="inline-flex min-h-[40px] items-center gap-2 self-start whitespace-nowrap rounded-md bg-[#FF0033] px-4 text-xs font-medium text-white transition hover:bg-[#FF2E57] sm:self-auto"
          >
            <Play className="h-3.5 w-3.5 fill-white" />
            <span>Play All Local</span>
          </button>
        )}
      </div>

      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border border-dashed px-6 py-12 text-center transition ${
          dragging ? 'border-[#FF0033] bg-[#FF0033]/5' : 'border-white/20 bg-[#0B0B0B]'
        }`}
      >
        <Upload className="h-8 w-8 text-[#AAAAAA]" />
        <p className="mt-3 text-sm font-medium text-white">
          {uploading ? 'Saving audio files...' : 'Drop MP3, M4A, WAV, FLAC, or OGG files here'}
        </p>
        <p className="mt-1 text-xs text-[#888888]">
          Files stay in your browser IndexedDB storage and never leave your device.
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.caf,audio/mp4,audio/mpeg,audio/aac,audio/x-m4a"
          multiple
          onChange={(e) => void handleFiles(e.target.files)}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="mt-5 min-h-[42px] rounded-md bg-white px-5 text-sm font-medium text-black transition hover:bg-white/90 disabled:opacity-50"
        >
          Choose Audio Files
        </button>
      </div>

      {/* Uploaded List */}
      <section>
        <div className="mb-3 flex items-center justify-between text-xs text-[#888888]">
          <span className="tabular-nums">{localTracks.length} local tracks</span>
          {totalBytes > 0 && <span className="font-mono tabular-nums">{formatFileSize(totalBytes)}</span>}
        </div>
        {localTracks.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#888888]">
            No uploaded tracks yet. Add your favorite MP3s to listen offline with equalizer and speed controls.
          </p>
        ) : (
          <div>
            {localTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                queue={localTracks}
                index={idx}
                showIndex
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
                onRemove={(t) => {
                  void removeLocalTrack(t.id).then(() => onNotify('Removed local file'));
                }}
                removeLabel="Delete local file"
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
