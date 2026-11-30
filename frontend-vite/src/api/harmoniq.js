import axios from 'axios';
import {
  demoProducers,
  demoTracks,
  demoStems,
  demoLicenses,
  demoReviews,
  demoRoyaltySplits,
} from '../data/demoData.js';

const isLocalHost = typeof window !== 'undefined' && window.location.hostname === 'localhost';

const BACKEND_URL =
  import.meta.env.VITE_API_URL ||
  (isLocalHost ? 'http://localhost:3001' : 'https://harmoniq-api-taupe.vercel.app');

const api = axios.create({
  baseURL: BACKEND_URL,
  timeout: 8000,
});

// Helper: Check if response is real JSON and not an HTML 404/rewrite fallback
const isValidJsonResponse = (data) => {
  if (!data) return false;
  if (typeof data === 'string' && (data.includes('<!doctype html') || data.includes('<html'))) {
    return false;
  }
  return true;
};

// ─── LOCAL STORAGE CLIENT DB ENGINE ──────────────────────────────────────────
const STORAGE_KEYS = {
  TRACKS: 'harmoniq_db_tracks_v2',
  STEMS: 'harmoniq_db_stems_v2',
  SPLITS: 'harmoniq_db_splits_v2',
  REVIEWS: 'harmoniq_db_reviews_v2',
  LICENSES: 'harmoniq_db_licenses_v2',
  PRODUCERS: 'harmoniq_db_producers_v2',
};

function getLocalStore(key, defaultData) {
  if (typeof window === 'undefined') return defaultData;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify(defaultData));
      return defaultData;
    }
    return JSON.parse(raw);
  } catch {
    return defaultData;
  }
}

function setLocalStore(key, data) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.warn('LocalStorage save failed:', err);
  }
}

export function initLocalDb() {
  getLocalStore(STORAGE_KEYS.PRODUCERS, demoProducers);
  getLocalStore(STORAGE_KEYS.TRACKS, demoTracks);
  getLocalStore(STORAGE_KEYS.STEMS, demoStems);
  getLocalStore(STORAGE_KEYS.SPLITS, demoRoyaltySplits);
  getLocalStore(STORAGE_KEYS.REVIEWS, demoReviews);
  getLocalStore(STORAGE_KEYS.LICENSES, demoLicenses);
}

// ─── STEMS ───────────────────────────────────────────────────────────────────
export const fetchStems = async (filters = {}) => {
  try {
    const r = await api.get('/api/stems', { params: filters });
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) {
      return r.data;
    }
  } catch (_) {}

  // Local fallback
  initLocalDb();
  let stems = getLocalStore(STORAGE_KEYS.STEMS, demoStems);
  if (filters.stem_type && filters.stem_type !== 'All') {
    stems = stems.filter((s) => s.stem_type === filters.stem_type);
  }
  if (filters.track_id) {
    stems = stems.filter((s) => s.track_id === Number(filters.track_id));
  }
  return stems;
};

export const fetchStem = async (id) => {
  try {
    const r = await api.get(`/api/stems/${id}`);
    if (isValidJsonResponse(r.data) && r.data.stem_id) {
      return r.data;
    }
  } catch (_) {}

  // Local fallback
  initLocalDb();
  const stems = getLocalStore(STORAGE_KEYS.STEMS, demoStems);
  const found = stems.find((s) => String(s.stem_id) === String(id));
  if (found) return found;

  return {
    stem_id: Number(id),
    stem_name: `Stem #${id}`,
    stem_type: 'Melody',
    file_url: 'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3',
    acoustic_hash: `AQAD_${Date.now().toString(16).toUpperCase()}`,
    tracks: { title: 'Harmoniq Session', creator_id: 1, producers: { username: 'Milan Barik' } },
    stem_mints: [],
  };
};

export const fetchPopularStems = async () => {
  try {
    const r = await api.get('/api/stems/popular');
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  return (await fetchStems()).slice(0, 4);
};

export const createStem = async (data) => {
  try {
    const r = await api.post('/api/stems', data);
    if (isValidJsonResponse(r.data) && r.data.stem_id) {
      return r.data;
    }
  } catch (_) {}

  // Local fallback
  initLocalDb();
  const stems = getLocalStore(STORAGE_KEYS.STEMS, demoStems);
  const tracks = getLocalStore(STORAGE_KEYS.TRACKS, demoTracks);
  const track = tracks.find((t) => t.track_id === Number(data.track_id)) || {
    title: 'Custom Track',
    creator_id: 1,
    producers: { username: 'Milan Barik' },
  };

  const newStem = {
    stem_id: Date.now(),
    track_id: Number(data.track_id),
    stem_name: data.stem_name || 'New Stem',
    stem_type: data.stem_type || 'Melody',
    acoustic_hash: data.acoustic_hash || `AQAD_${Date.now().toString(16).toUpperCase()}`,
    file_url: data.file_url || 'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3',
    is_ai_generated: Boolean(data.is_ai_generated),
    created_at: new Date().toISOString(),
    tracks: track,
    stem_mints: [],
  };

  const updated = [newStem, ...stems];
  setLocalStore(STORAGE_KEYS.STEMS, updated);
  return newStem;
};

export const mintStem = async (id) => {
  try {
    const r = await api.post(`/api/stems/${id}/mint`);
    if (isValidJsonResponse(r.data)) return r.data;
  } catch (_) {}

  // Local fallback
  const txHash = `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;
  const tokenId = 1000 + Math.floor(Math.random() * 9000);

  const stems = getLocalStore(STORAGE_KEYS.STEMS, demoStems);
  const updated = stems.map((s) => {
    if (String(s.stem_id) === String(id)) {
      const mintRecord = {
        token_id: tokenId,
        tx_hash: txHash,
        contract_address: '0x5b2e0000000000000000000000000000000071d0',
      };
      return {
        ...s,
        stem_mints: [mintRecord, ...(s.stem_mints || [])],
      };
    }
    return s;
  });
  setLocalStore(STORAGE_KEYS.STEMS, updated);

  return { success: true, token_id: tokenId, tx_hash: txHash };
};

// ─── TRACKS ──────────────────────────────────────────────────────────────────
export const fetchTracks = async (filters = {}) => {
  try {
    const r = await api.get('/api/tracks', { params: filters });
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  initLocalDb();
  return getLocalStore(STORAGE_KEYS.TRACKS, demoTracks);
};

export const fetchTrack = async (id) => {
  try {
    const r = await api.get(`/api/tracks/${id}`);
    if (isValidJsonResponse(r.data) && r.data.track_id) return r.data;
  } catch (_) {}

  initLocalDb();
  const tracks = getLocalStore(STORAGE_KEYS.TRACKS, demoTracks);
  const stems = getLocalStore(STORAGE_KEYS.STEMS, demoStems);
  const splits = getLocalStore(STORAGE_KEYS.SPLITS, demoRoyaltySplits);

  const track = tracks.find((t) => String(t.track_id) === String(id));
  if (track) {
    return {
      ...track,
      audio_stems: stems.filter((s) => String(s.track_id) === String(id)),
      royalty_splits: splits.filter((sp) => String(sp.track_id) === String(id)),
    };
  }

  return {
    track_id: Number(id),
    title: 'Neon Hours Remix',
    bpm: 86,
    musical_key: 'A minor',
    genre: 'Collaborative Remix',
    creator_id: 1,
    audio_stems: stems.slice(0, 3),
    royalty_splits: [
      { collaborator_name: 'Dust Breaks', share_percentage: 33.34 },
      { collaborator_name: 'Tape Hiss Pad', share_percentage: 33.33 },
      { collaborator_name: 'Live Mic Recording', share_percentage: 33.33 },
    ],
  };
};

export const createTrack = async (data) => {
  try {
    const r = await api.post('/api/tracks', data);
    if (isValidJsonResponse(r.data) && r.data.track_id) {
      return r.data;
    }
  } catch (_) {}

  // Local fallback
  initLocalDb();
  const tracks = getLocalStore(STORAGE_KEYS.TRACKS, demoTracks);
  const newTrack = {
    track_id: Date.now(),
    title: data.title || 'Collaborative Remix Track',
    bpm: Number(data.bpm) || 124,
    musical_key: data.musical_key || 'F minor',
    genre: data.genre || 'Collaborative Remix',
    acoustic_hash: data.acoustic_hash || `AQAD_${Date.now().toString(16).toUpperCase()}`,
    master_audio_url: data.master_audio_url || 'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3',
    creator_id: Number(data.creator_id) || 1,
    created_at: new Date().toISOString(),
    producers: { username: 'Milan Barik (1RV24IS070)', wallet_address: '0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a01' },
  };

  const updated = [newTrack, ...tracks];
  setLocalStore(STORAGE_KEYS.TRACKS, updated);
  return newTrack;
};

// ─── PRODUCERS ───────────────────────────────────────────────────────────────
export const fetchProducers = async () => {
  try {
    const r = await api.get('/api/producers');
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  initLocalDb();
  return getLocalStore(STORAGE_KEYS.PRODUCERS, demoProducers);
};

export const registerProducer = async (data) => {
  try {
    const r = await api.post('/api/producers', data);
    if (isValidJsonResponse(r.data)) return r.data;
  } catch (_) {}

  const producers = getLocalStore(STORAGE_KEYS.PRODUCERS, demoProducers);
  const newProd = {
    producer_id: Date.now(),
    username: data.username || 'creator',
    wallet_address: data.wallet_address || '0x0000000000000000000000000000000000000000',
    email: data.email || 'creator@harmoniq.io',
    reputation_score: 5.0,
  };
  setLocalStore(STORAGE_KEYS.PRODUCERS, [newProd, ...producers]);
  return newProd;
};

// ─── LICENSES ────────────────────────────────────────────────────────────────
export const recordLicense = async (data) => {
  try {
    const r = await api.post('/api/licenses', data);
    if (isValidJsonResponse(r.data)) return r.data;
  } catch (_) {}

  const licenses = getLocalStore(STORAGE_KEYS.LICENSES, demoLicenses);
  const newLic = {
    license_id: Date.now(),
    stem_id: data.stem_id,
    buyer_id: data.buyer_id || 1,
    license_type: data.license_type || 'Commercial',
    price_eth: Number(data.price_eth) || 0.05,
    tx_hash: data.tx_hash || `0x${Date.now().toString(16)}`,
    purchased_at: new Date().toISOString(),
  };
  setLocalStore(STORAGE_KEYS.LICENSES, [newLic, ...licenses]);
  return newLic;
};

export const fetchStemLicenses = async (stemId) => {
  try {
    const r = await api.get(`/api/licenses/stem/${stemId}`);
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  const licenses = getLocalStore(STORAGE_KEYS.LICENSES, demoLicenses);
  return licenses.filter((l) => String(l.stem_id) === String(stemId));
};

export const fetchBuyerLicenses = async (buyerId) => {
  try {
    const r = await api.get(`/api/licenses/buyer/${buyerId}`);
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  const licenses = getLocalStore(STORAGE_KEYS.LICENSES, demoLicenses);
  return licenses;
};

// ─── ROYALTIES ───────────────────────────────────────────────────────────────
export const setRoyaltySplits = async (trackId, splits) => {
  try {
    const r = await api.post(`/api/royalties/track/${trackId}`, { splits });
    if (isValidJsonResponse(r.data)) return r.data;
  } catch (_) {}

  const allSplits = getLocalStore(STORAGE_KEYS.SPLITS, demoRoyaltySplits);
  const filtered = allSplits.filter((s) => String(s.track_id) !== String(trackId));
  const newSplits = splits.map((sp, idx) => ({
    split_id: Date.now() + idx,
    track_id: Number(trackId),
    collaborator_wallet: sp.collaborator_wallet || '0x0000000000000000000000000000000000000000',
    collaborator_name: sp.collaborator_name || 'Collaborator',
    share_percentage: sp.share_percentage || 33.33,
  }));
  setLocalStore(STORAGE_KEYS.SPLITS, [...filtered, ...newSplits]);
  return { success: true, splits: newSplits };
};

export const fetchRoyaltySplits = async (trackId) => {
  try {
    const r = await api.get(`/api/royalties/track/${trackId}`);
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  const allSplits = getLocalStore(STORAGE_KEYS.SPLITS, demoRoyaltySplits);
  return allSplits.filter((s) => String(s.track_id) === String(trackId));
};

export const distributeRoyalties = async (trackId, data) => {
  try {
    const r = await api.post(`/api/royalties/distribute/${trackId}`, data);
    if (isValidJsonResponse(r.data)) return r.data;
  } catch (_) {}

  return {
    success: true,
    track_id: trackId,
    distributed_eth: data?.amount_eth || '0.05',
    tx_hash: data?.tx_hash || `0x${Date.now().toString(16)}`,
  };
};

// ─── REVIEWS & LEADERBOARD ───────────────────────────────────────────────────
export const addReview = async (data) => {
  try {
    const r = await api.post('/api/reviews', data);
    if (isValidJsonResponse(r.data)) return r.data;
  } catch (_) {}

  const reviews = getLocalStore(STORAGE_KEYS.REVIEWS, demoReviews);
  const newRev = {
    review_id: Date.now(),
    stem_id: Number(data.stem_id),
    reviewer_id: Number(data.reviewer_id) || 1,
    rating: Number(data.rating) || 5,
    comment_text: data.comment_text || 'Great audio stem quality!',
    producers: { username: 'Evaluator' },
    created_at: new Date().toISOString(),
  };
  setLocalStore(STORAGE_KEYS.REVIEWS, [newRev, ...reviews]);
  return newRev;
};

export const fetchStemReviews = async (stemId) => {
  try {
    const r = await api.get(`/api/reviews/stem/${stemId}`);
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  const reviews = getLocalStore(STORAGE_KEYS.REVIEWS, demoReviews);
  return reviews.filter((r) => String(r.stem_id) === String(stemId));
};

export const fetchLeaderboard = async () => {
  try {
    const r = await api.get('/api/reviews/leaderboard');
    if (isValidJsonResponse(r.data) && Array.isArray(r.data)) return r.data;
  } catch (_) {}

  const producers = getLocalStore(STORAGE_KEYS.PRODUCERS, demoProducers);
  return producers.map((p, idx) => ({
    ...p,
    rank: idx + 1,
    total_sales: (10 - idx) * 0.45,
    stems_count: 5 - Math.floor(idx / 2),
  }));
};
