import {AUDIUS_APP_NAME, VALID_ID_RE} from '../config.ts';
import {fetchJsonWithTimeout, isSafeHttpsUrl} from '../http.ts';
import {type ApiTrack} from '../types.ts';

function mapAudiusTrack(item: any): ApiTrack | null {
  if (!item || typeof item.id !== 'string' || !VALID_ID_RE.test(item.id)) return null;
  const art = item.artwork || {};
  const artworkUrl = art['480x480'] || art['150x150'] || art['1000x1000'] || '';
  return {
    id: item.id,
    source: 'audius',
    title: String(item.title || 'Untitled').slice(0, 200),
    artist: String(item.user?.name || item.user?.handle || 'Unknown Artist').slice(0, 120),
    artworkUrl: typeof artworkUrl === 'string' && isSafeHttpsUrl(artworkUrl) ? artworkUrl : '',
    duration: Math.max(0, Number(item.duration) || 0),
    genre: typeof item.genre === 'string' ? item.genre.slice(0, 60) : 'Open Catalog',
    views: typeof item.play_count === 'number' ? item.play_count : undefined,
    externalUrl: typeof item.permalink === 'string' ? `https://audius.co${item.permalink}` : undefined,
  };
}

export async function searchAudiusTracks(query: string): Promise<ApiTrack[]> {
  try {
    const url = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=${AUDIUS_APP_NAME}`;
    const data = await fetchJsonWithTimeout(url, 6000);
    const items = Array.isArray(data?.data) ? data.data : [];
    return items
      .map(mapAudiusTrack)
      .filter((t: ApiTrack | null): t is ApiTrack => t !== null)
      .slice(0, 24);
  } catch {
    return [];
  }
}

export async function trendingAudiusTracks(genre?: string): Promise<ApiTrack[]> {
  try {
    const params = new URLSearchParams({app_name: AUDIUS_APP_NAME, limit: '24'});
    if (genre && genre.toLowerCase() !== 'all') {
      params.set('genre', genre);
    }
    const url = `https://api.audius.co/v1/tracks/trending?${params.toString()}`;
    const data = await fetchJsonWithTimeout(url, 6000);
    const items = Array.isArray(data?.data) ? data.data : [];
    return items.map(mapAudiusTrack).filter((t: ApiTrack | null): t is ApiTrack => t !== null);
  } catch {
    return [];
  }
}

export function getAudiusStreamUrl(id: string): string {
  return `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=${AUDIUS_APP_NAME}`;
}
