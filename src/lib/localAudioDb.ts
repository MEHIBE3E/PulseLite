import type {Track} from '../types/music';
import {getFallbackArtwork} from './musicApi';

const DB_NAME = 'pulselite_local_audio_v1';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

export interface LocalAudioRecord {
  id: string;
  title: string;
  artist: string;
  duration: number;
  sizeBytes: number;
  mimeType: string;
  createdAtMs: number;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function inferAudioMime(file: File): string {
  if (file.type && file.type.startsWith('audio/')) return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith('.mp3')) return 'audio/mpeg';
  if (name.endsWith('.m4a') || name.endsWith('.mp4') || name.endsWith('.aac')) return 'audio/mp4';
  if (name.endsWith('.wav')) return 'audio/wav';
  if (name.endsWith('.flac')) return 'audio/flac';
  if (name.endsWith('.ogg') || name.endsWith('.oga')) return 'audio/ogg';
  if (name.endsWith('.opus')) return 'audio/ogg';
  if (name.endsWith('.webm')) return 'audio/webm';
  if (name.endsWith('.caf')) return 'audio/x-caf';
  return file.type || 'audio/mpeg';
}

function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.setAttribute('playsinline', 'true');
    let settled = false;
    const done = (secs: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(secs) && secs > 0 ? secs : 0);
    };
    const timer = window.setTimeout(() => done(0), 8000);
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    audio.src = url;
  });
}

function parseFilename(name: string): {title: string; artist: string} {
  const clean = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const dashIdx = clean.indexOf(' - ');
  if (dashIdx > 0 && dashIdx < clean.length - 3) {
    return {
      artist: clean.slice(0, dashIdx).trim().slice(0, 120),
      title: clean.slice(dashIdx + 3).trim().slice(0, 200),
    };
  }
  return {
    title: clean.slice(0, 200) || 'Untitled Track',
    artist: 'Local Upload',
  };
}

export async function saveLocalAudioFile(file: File): Promise<Track> {
  const duration = await readAudioDuration(file);
  const {title, artist} = parseFilename(file.name);
  const id = `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const record: LocalAudioRecord = {
    id,
    title,
    artist,
    duration,
    sizeBytes: file.size,
    mimeType: inferAudioMime(file),
    createdAtMs: Date.now(),
    blob: file.type ? file : new Blob([file], {type: inferAudioMime(file)}),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();

  return recordToTrack(record);
}

export function recordToTrack(record: Pick<LocalAudioRecord, 'id' | 'title' | 'artist' | 'duration' | 'sizeBytes' | 'createdAtMs'>): Track {
  return {
    id: record.id,
    source: 'local',
    title: record.title,
    artist: record.artist,
    artworkUrl: getFallbackArtwork(record.id),
    duration: record.duration,
    genre: 'Local MP3',
    sizeBytes: record.sizeBytes,
    addedAtMs: record.createdAtMs,
  };
}

export async function listLocalAudioTracks(): Promise<Track[]> {
  try {
    const db = await openDb();
    const records = await new Promise<LocalAudioRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []) as LocalAudioRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map(recordToTrack);
  } catch {
    return [];
  }
}

export async function getLocalAudioBlobUrl(id: string): Promise<string | null> {
  try {
    const db = await openDb();
    const record = await new Promise<LocalAudioRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as LocalAudioRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record?.blob) return null;
    const typed =
      record.blob.type && record.blob.type !== 'application/octet-stream'
        ? record.blob
        : new Blob([record.blob], {type: record.mimeType || 'audio/mpeg'});
    return URL.createObjectURL(typed);
  } catch {
    return null;
  }
}

export async function deleteLocalAudioTrack(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
