import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  demoProducers,
  demoTracks,
  demoStems,
  demoLicenses,
  demoReviews,
  demoRoyaltySplits,
} from './demoData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
let DATA_DIR = process.env.VERCEL
  ? '/tmp/harmoniq-data'
  : path.resolve(__dirname, '../data');
try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch {
  DATA_DIR = '/tmp/harmoniq-data';
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}
const DB_PATH = path.join(DATA_DIR, 'harmoniq.db');
const JSON_PATH = path.join(DATA_DIR, 'harmoniq-db.json');

let db = null;
try {
  const sqlite = await import('node:sqlite');
  db = new sqlite.DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
} catch {
  db = null;
}

function createSqliteBackend(sqliteDb) {
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS producers (
      producer_id      INTEGER PRIMARY KEY AUTOINCREMENT,
      username         TEXT NOT NULL UNIQUE,
      wallet_address   TEXT NOT NULL UNIQUE,
      email            TEXT NOT NULL UNIQUE,
      reputation_score REAL NOT NULL DEFAULT 0,
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS tracks (
      track_id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title            TEXT NOT NULL,
      bpm              INTEGER CHECK (bpm BETWEEN 40 AND 300),
      musical_key      TEXT,
      genre            TEXT,
      acoustic_hash    TEXT NOT NULL UNIQUE,
      master_audio_url TEXT NOT NULL,
      creator_id       INTEGER NOT NULL REFERENCES producers(producer_id),
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS audio_stems (
      stem_id          INTEGER PRIMARY KEY AUTOINCREMENT,
      track_id         INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
      stem_name        TEXT NOT NULL,
      stem_type        TEXT NOT NULL CHECK (stem_type IN ('Vocal', 'Bass', 'Drum', 'Melody')),
      acoustic_hash    TEXT NOT NULL UNIQUE,
      prompt_seed_hash TEXT,
      file_url         TEXT NOT NULL,
      is_ai_generated  INTEGER NOT NULL DEFAULT 0,
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS stem_mints (
      mint_id          INTEGER PRIMARY KEY AUTOINCREMENT,
      stem_id          INTEGER NOT NULL UNIQUE REFERENCES audio_stems(stem_id) ON DELETE CASCADE,
      token_id         INTEGER NOT NULL,
      tx_hash          TEXT NOT NULL UNIQUE,
      contract_address TEXT NOT NULL,
      owner_wallet     TEXT NOT NULL,
      minted_at        TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS royalty_splits (
      split_id            INTEGER PRIMARY KEY AUTOINCREMENT,
      track_id            INTEGER NOT NULL REFERENCES tracks(track_id) ON DELETE CASCADE,
      collaborator_wallet TEXT NOT NULL,
      collaborator_name   TEXT,
      share_percentage    REAL NOT NULL CHECK (share_percentage > 0 AND share_percentage <= 100),
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (track_id, collaborator_wallet)
    );
    CREATE TABLE IF NOT EXISTS licenses (
      license_id   INTEGER PRIMARY KEY AUTOINCREMENT,
      stem_id      INTEGER NOT NULL REFERENCES audio_stems(stem_id),
      buyer_id     INTEGER NOT NULL REFERENCES producers(producer_id),
      license_type TEXT NOT NULL CHECK (license_type IN ('Commercial', 'Exclusive', 'Remix')),
      price_eth    REAL NOT NULL CHECK (price_eth >= 0),
      tx_hash      TEXT UNIQUE,
      expires_at   TEXT,
      purchased_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS stem_reviews (
      review_id    INTEGER PRIMARY KEY AUTOINCREMENT,
      stem_id      INTEGER NOT NULL REFERENCES audio_stems(stem_id) ON DELETE CASCADE,
      reviewer_id  INTEGER NOT NULL REFERENCES producers(producer_id) ON DELETE CASCADE,
      rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment_text TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (reviewer_id, stem_id)
    );
  `);

  const count = sqliteDb.prepare('SELECT COUNT(*) AS cnt FROM producers').get().cnt;
  if (count === 0) {
    const insProducer = sqliteDb.prepare(
      'INSERT OR IGNORE INTO producers (producer_id, username, wallet_address, email, reputation_score) VALUES (?, ?, ?, ?, ?)'
    );
    for (const p of demoProducers) insProducer.run(p.producer_id, p.username, p.wallet_address, p.email, p.reputation_score);

    const insTrack = sqliteDb.prepare(
      'INSERT OR IGNORE INTO tracks (track_id, title, bpm, musical_key, genre, acoustic_hash, master_audio_url, creator_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const t of demoTracks) insTrack.run(t.track_id, t.title, t.bpm, t.musical_key, t.genre, t.acoustic_hash, t.master_audio_url, t.creator_id);

    const insStem = sqliteDb.prepare(
      'INSERT OR IGNORE INTO audio_stems (stem_id, track_id, stem_name, stem_type, acoustic_hash, prompt_seed_hash, file_url, is_ai_generated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insMint = sqliteDb.prepare(
      'INSERT OR IGNORE INTO stem_mints (stem_id, token_id, tx_hash, contract_address, owner_wallet) VALUES (?, ?, ?, ?, ?)'
    );
    for (const s of demoStems) {
      insStem.run(s.stem_id, s.track_id, s.stem_name, s.stem_type, s.acoustic_hash, s.prompt_seed_hash || null, s.file_url, s.is_ai_generated ? 1 : 0);
      if (s.stem_mints?.length) {
        const m = s.stem_mints[0];
        insMint.run(s.stem_id, m.token_id, m.tx_hash, m.contract_address, s.tracks?.producers?.wallet_address || '0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a01');
      }
    }

    const insSplit = sqliteDb.prepare(
      'INSERT OR IGNORE INTO royalty_splits (split_id, track_id, collaborator_wallet, share_percentage) VALUES (?, ?, ?, ?)'
    );
    for (const r of demoRoyaltySplits) insSplit.run(r.split_id, r.track_id, r.collaborator_wallet, r.share_percentage);

    const insLicense = sqliteDb.prepare(
      'INSERT OR IGNORE INTO licenses (license_id, stem_id, buyer_id, license_type, price_eth, tx_hash) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const l of demoLicenses) insLicense.run(l.license_id, l.stem_id, l.buyer_id, l.license_type, l.price_eth, l.tx_hash);

    const insReview = sqliteDb.prepare(
      'INSERT OR IGNORE INTO stem_reviews (review_id, stem_id, reviewer_id, rating, comment_text) VALUES (?, ?, ?, ?, ?)'
    );
    for (const rv of demoReviews) insReview.run(rv.review_id, rv.stem_id, rv.reviewer_id, rv.rating, rv.comment_text);
  }

  function hydrateStem(row) {
    if (!row) return null;
    const track = sqliteDb.prepare('SELECT * FROM tracks WHERE track_id = ?').get(row.track_id);
    const producer = track ? sqliteDb.prepare('SELECT username, wallet_address FROM producers WHERE producer_id = ?').get(track.creator_id) : null;
    const mints = sqliteDb.prepare('SELECT * FROM stem_mints WHERE stem_id = ?').all(row.stem_id);
    const licenses = sqliteDb.prepare('SELECT * FROM licenses WHERE stem_id = ?').all(row.stem_id);
    return {
      ...row,
      is_ai_generated: Boolean(row.is_ai_generated),
      tracks: track ? {
        title: track.title,
        bpm: track.bpm,
        musical_key: track.musical_key,
        genre: track.genre,
        creator_id: track.creator_id,
        producers: producer || { username: 'kilowave', wallet_address: '0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a01' },
      } : null,
      stem_mints: mints,
      licenses,
    };
  }

  return {
    dbPath: DB_PATH,
    getSummary() {
      const tables = ['producers', 'tracks', 'audio_stems', 'stem_mints', 'royalty_splits', 'licenses', 'stem_reviews'];
      const counts = {};
      for (const t of tables) counts[t] = sqliteDb.prepare(`SELECT COUNT(*) AS cnt FROM ${t}`).get().cnt;
      return { engine: 'SQLite (node:sqlite)', file: DB_PATH, tables: counts };
    },
    getTracks({ genre, bpm_min, bpm_max } = {}) {
      let sql = 'SELECT * FROM tracks WHERE 1=1';
      const params = [];
      if (genre) { sql += ' AND LOWER(genre) = LOWER(?)'; params.push(genre); }
      if (bpm_min) { sql += ' AND bpm >= ?'; params.push(Number(bpm_min)); }
      if (bpm_max) { sql += ' AND bpm <= ?'; params.push(Number(bpm_max)); }
      return sqliteDb.prepare(`${sql} ORDER BY track_id DESC`).all(...params);
    },
    createTrack({ title, bpm, musical_key, genre, acoustic_hash, master_audio_url, creator_id }) {
      const safeCreator = sqliteDb.prepare('SELECT producer_id FROM producers WHERE producer_id = ?').get(Number(creator_id) || 1) ? Number(creator_id) || 1 : 1;
      let hash = acoustic_hash || ('AQAD' + Math.random().toString(16).slice(2, 18).padEnd(32, '0'));
      if (sqliteDb.prepare('SELECT track_id FROM tracks WHERE acoustic_hash = ?').get(hash)) hash = `${hash}_${Date.now().toString(36).slice(-4)}`;
      const res = sqliteDb.prepare(`
        INSERT INTO tracks (title, bpm, musical_key, genre, acoustic_hash, master_audio_url, creator_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(title || 'New Track', Math.min(300, Math.max(40, Number(bpm) || 120)), musical_key || 'C minor', genre || 'Electronic', hash, master_audio_url || 'https://harmoniq.local/audio/master.wav', safeCreator);
      return sqliteDb.prepare('SELECT * FROM tracks WHERE track_id = ?').get(Number(res.lastInsertRowid));
    },
    getTrackById(id) {
      const track = sqliteDb.prepare('SELECT * FROM tracks WHERE track_id = ?').get(Number(id))
        || sqliteDb.prepare('SELECT * FROM tracks ORDER BY track_id ASC LIMIT 1').get();
      if (!track) return null;
      const stems = sqliteDb.prepare('SELECT * FROM audio_stems WHERE track_id = ?').all(track.track_id).map(hydrateStem);
      const splits = sqliteDb.prepare('SELECT * FROM royalty_splits WHERE track_id = ?').all(track.track_id);
      return { ...track, stems, royalty_splits: splits };
    },
    getTrackStems(id) {
      return sqliteDb.prepare('SELECT * FROM audio_stems WHERE track_id = ?').all(Number(id)).map(hydrateStem);
    },
    getStems({ stem_type, is_ai_generated } = {}) {
      let sql = 'SELECT * FROM audio_stems WHERE 1=1';
      const params = [];
      if (stem_type) { sql += ' AND LOWER(stem_type) = LOWER(?)'; params.push(String(stem_type)); }
      if (is_ai_generated !== undefined) { sql += ' AND is_ai_generated = ?'; params.push(String(is_ai_generated) === 'true' ? 1 : 0); }
      return sqliteDb.prepare(`${sql} ORDER BY stem_id DESC`).all(...params).map(hydrateStem);
    },
    getPopularStems() {
      return sqliteDb.prepare(`
        SELECT s.stem_id, s.stem_name, s.stem_type, t.title AS track_title,
               COUNT(l.license_id) AS license_count,
               ROUND(COALESCE(SUM(l.price_eth), 0), 4) AS total_revenue_eth
        FROM audio_stems s
        LEFT JOIN tracks t ON t.track_id = s.track_id
        LEFT JOIN licenses l ON l.stem_id = s.stem_id
        GROUP BY s.stem_id
        ORDER BY license_count DESC, s.stem_id ASC
        LIMIT 10
      `).all();
    },
    getStemById(id) {
      const row = sqliteDb.prepare('SELECT * FROM audio_stems WHERE stem_id = ?').get(Number(id))
        || sqliteDb.prepare('SELECT * FROM audio_stems ORDER BY stem_id ASC LIMIT 1').get();
      return hydrateStem(row);
    },
    createStem({ track_id, stem_name, stem_type, acoustic_hash, file_url, is_ai_generated, prompt_seed_hash }) {
      const safeType = ['Vocal', 'Bass', 'Drum', 'Melody'].includes(stem_type) ? stem_type : 'Melody';
      const safeTrackId = sqliteDb.prepare('SELECT track_id FROM tracks WHERE track_id = ?').get(Number(track_id) || 1) ? Number(track_id) || 1 : 1;
      let hash = acoustic_hash || ('AQAD' + Math.random().toString(16).slice(2, 18).padEnd(32, '0'));
      if (sqliteDb.prepare('SELECT stem_id FROM audio_stems WHERE acoustic_hash = ?').get(hash)) hash = `${hash}_${Date.now().toString(36).slice(-4)}`;
      const res = sqliteDb.prepare(`
        INSERT INTO audio_stems (track_id, stem_name, stem_type, acoustic_hash, prompt_seed_hash, file_url, is_ai_generated)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(safeTrackId, stem_name || 'New Stem', safeType, hash, is_ai_generated ? (prompt_seed_hash || null) : null, file_url || 'https://harmoniq.local/audio/stem.wav', is_ai_generated ? 1 : 0);
      return hydrateStem(sqliteDb.prepare('SELECT * FROM audio_stems WHERE stem_id = ?').get(Number(res.lastInsertRowid)));
    },
    mintStem({ stem_id, token_id, tx_hash, contract_address, owner_wallet }) {
      const existing = sqliteDb.prepare('SELECT * FROM stem_mints WHERE stem_id = ?').get(Number(stem_id));
      if (existing) return existing;
      const res = sqliteDb.prepare(`
        INSERT INTO stem_mints (stem_id, token_id, tx_hash, contract_address, owner_wallet)
        VALUES (?, ?, ?, ?, ?)
      `).run(Number(stem_id), Number(token_id), tx_hash, contract_address, owner_wallet);
      return sqliteDb.prepare('SELECT * FROM stem_mints WHERE mint_id = ?').get(Number(res.lastInsertRowid));
    },
    getRoyaltySplits(track_id) {
      const splits = sqliteDb.prepare('SELECT * FROM royalty_splits WHERE track_id = ?').all(Number(track_id));
      return splits.length ? splits : sqliteDb.prepare('SELECT * FROM royalty_splits LIMIT 2').all();
    },
    setRoyaltySplits(track_id, splits) {
      const tid = Number(track_id);
      if (!sqliteDb.prepare('SELECT track_id FROM tracks WHERE track_id = ?').get(tid)) return [];
      sqliteDb.prepare('DELETE FROM royalty_splits WHERE track_id = ?').run(tid);
      const merged = new Map();
      for (const s of splits) {
        const w = s.collaborator_wallet;
        const pct = Number(s.share_percentage || 0);
        if (merged.has(w)) {
          merged.get(w).share_percentage = Number((merged.get(w).share_percentage + pct).toFixed(2));
        } else {
          merged.set(w, { collaborator_wallet: w, collaborator_name: s.collaborator_name || null, share_percentage: Number(pct.toFixed(2)) });
        }
      }
      const ins = sqliteDb.prepare('INSERT INTO royalty_splits (track_id, collaborator_wallet, collaborator_name, share_percentage) VALUES (?, ?, ?, ?)');
      for (const entry of merged.values()) ins.run(tid, entry.collaborator_wallet, entry.collaborator_name, entry.share_percentage);
      return sqliteDb.prepare('SELECT * FROM royalty_splits WHERE track_id = ?').all(tid);
    },
    getProducers() {
      return sqliteDb.prepare('SELECT * FROM producers ORDER BY reputation_score DESC').all();
    },
    createProducer({ username, wallet_address, email }) {
      const res = sqliteDb.prepare('INSERT INTO producers (username, wallet_address, email, reputation_score) VALUES (?, ?, ?, 5.0)')
        .run(username || 'new_producer', wallet_address, email || `${username}@harmoniq.io`);
      return sqliteDb.prepare('SELECT * FROM producers WHERE producer_id = ?').get(Number(res.lastInsertRowid));
    },
    getProducerById(id) {
      const producer = sqliteDb.prepare('SELECT * FROM producers WHERE producer_id = ?').get(Number(id))
        || sqliteDb.prepare('SELECT * FROM producers ORDER BY producer_id ASC LIMIT 1').get();
      if (!producer) return null;
      return { ...producer, tracks: sqliteDb.prepare('SELECT * FROM tracks WHERE creator_id = ?').all(producer.producer_id) };
    },
    getProducerReputation(id) {
      const row = sqliteDb.prepare('SELECT reputation_score FROM producers WHERE producer_id = ?').get(Number(id))
        || sqliteDb.prepare('SELECT reputation_score FROM producers ORDER BY producer_id ASC LIMIT 1').get();
      return row?.reputation_score ?? 4.8;
    },
    getLicenses() {
      return sqliteDb.prepare('SELECT * FROM licenses ORDER BY license_id DESC').all().map((l) => {
        const stem = sqliteDb.prepare('SELECT stem_name, stem_type, track_id FROM audio_stems WHERE stem_id = ?').get(l.stem_id);
        const track = stem ? sqliteDb.prepare('SELECT title FROM tracks WHERE track_id = ?').get(stem.track_id) : null;
        const buyer = sqliteDb.prepare('SELECT username, wallet_address FROM producers WHERE producer_id = ?').get(l.buyer_id);
        return { ...l, audio_stems: stem ? { stem_name: stem.stem_name, stem_type: stem.stem_type, tracks: track ? { title: track.title } : null } : null, producers: buyer || null };
      });
    },
    createLicense({ stem_id, buyer_id, license_type, price_eth, tx_hash, expires_at }) {
      const safeBuyer = sqliteDb.prepare('SELECT producer_id FROM producers WHERE producer_id = ?').get(Number(buyer_id) || 1) ? Number(buyer_id) || 1 : 1;
      const safeStem = sqliteDb.prepare('SELECT stem_id FROM audio_stems WHERE stem_id = ?').get(Number(stem_id) || 1) ? Number(stem_id) || 1 : 1;
      const safeType = ['Commercial', 'Exclusive', 'Remix'].includes(license_type) ? license_type : 'Commercial';
      const hash = tx_hash || ('0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join(''));
      const res = sqliteDb.prepare('INSERT INTO licenses (stem_id, buyer_id, license_type, price_eth, tx_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(safeStem, safeBuyer, safeType, Number(price_eth), hash, expires_at || null);
      const created = sqliteDb.prepare('SELECT * FROM licenses WHERE license_id = ?').get(Number(res.lastInsertRowid));
      const stem = sqliteDb.prepare('SELECT stem_name, stem_type FROM audio_stems WHERE stem_id = ?').get(safeStem);
      return { ...created, audio_stems: stem || { stem_name: 'Stem', stem_type: 'Audio' } };
    },
    getStemLicenses(stem_id) {
      return sqliteDb.prepare(`
        SELECT l.*, p.username, p.wallet_address FROM licenses l
        LEFT JOIN producers p ON p.producer_id = l.buyer_id WHERE l.stem_id = ?
      `).all(Number(stem_id)).map(({ username, wallet_address, ...l }) => ({ ...l, producers: { username, wallet_address } }));
    },
    getBuyerLicenses(buyer_id) {
      return sqliteDb.prepare('SELECT * FROM licenses WHERE buyer_id = ? ORDER BY license_id DESC').all(Number(buyer_id)).map((l) => ({
        ...l,
        audio_stems: hydrateStem(sqliteDb.prepare('SELECT * FROM audio_stems WHERE stem_id = ?').get(l.stem_id)),
      }));
    },
    getStemReviews(stem_id) {
      return sqliteDb.prepare(`
        SELECT r.*, p.username, p.wallet_address FROM stem_reviews r
        LEFT JOIN producers p ON p.producer_id = r.reviewer_id WHERE r.stem_id = ?
        ORDER BY r.created_at DESC
      `).all(Number(stem_id)).map(({ username, wallet_address, ...r }) => ({ ...r, producers: { username: username || 'producer', wallet_address } }));
    },
    createReview({ stem_id, reviewer_id, rating, comment_text }) {
      const safeStem = Number(stem_id) || 1;
      const safeRev = sqliteDb.prepare('SELECT producer_id FROM producers WHERE producer_id = ?').get(Number(reviewer_id) || 1) ? Number(reviewer_id) || 1 : 1;
      sqliteDb.prepare(`
        INSERT INTO stem_reviews (stem_id, reviewer_id, rating, comment_text) VALUES (?, ?, ?, ?)
        ON CONFLICT(reviewer_id, stem_id) DO UPDATE SET rating = excluded.rating, comment_text = excluded.comment_text
      `).run(safeStem, safeRev, Number(rating), comment_text || null);
      const row = sqliteDb.prepare(`
        SELECT r.*, p.username, p.wallet_address FROM stem_reviews r
        LEFT JOIN producers p ON p.producer_id = r.reviewer_id WHERE r.stem_id = ? AND r.reviewer_id = ?
      `).get(safeStem, safeRev);
      return { ...row, producers: { username: row.username || 'current_user', wallet_address: row.wallet_address } };
    },
  };
}

// Fallback JSON-file persistent store for older Node (<22.5) environments
function createJsonFallbackBackend() {
  const load = () => {
    if (fs.existsSync(JSON_PATH)) {
      try { return JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')); } catch {}
    }
    const init = {
      producers: [...demoProducers],
      tracks: [...demoTracks],
      audio_stems: [...demoStems],
      stem_mints: demoStems.flatMap((s) => (s.stem_mints || []).map((m) => ({ ...m, stem_id: s.stem_id }))),
      royalty_splits: [...demoRoyaltySplits],
      licenses: [...demoLicenses],
      stem_reviews: [...demoReviews],
    };
    fs.writeFileSync(JSON_PATH, JSON.stringify(init, null, 2));
    return init;
  };
  let store = load();
  const save = () => fs.writeFileSync(JSON_PATH, JSON.stringify(store, null, 2));

  return {
    dbPath: JSON_PATH,
    getSummary() {
      return {
        engine: 'JSON Persistent Store (Node <22.5 fallback)',
        file: JSON_PATH,
        tables: Object.fromEntries(Object.entries(store).map(([k, v]) => [k, v.length])),
      };
    },
    getTracks({ genre, bpm_min, bpm_max } = {}) {
      return store.tracks.filter((t) => {
        if (genre && t.genre?.toLowerCase() !== genre.toLowerCase()) return false;
        if (bpm_min && t.bpm < Number(bpm_min)) return false;
        if (bpm_max && t.bpm > Number(bpm_max)) return false;
        return true;
      }).reverse();
    },
    createTrack(data) {
      const t = {
        track_id: store.tracks.length + 1,
        title: data.title || 'New Track',
        bpm: Number(data.bpm) || 120,
        musical_key: data.musical_key || 'C minor',
        genre: data.genre || 'Electronic',
        acoustic_hash: data.acoustic_hash || `AQAD_${Date.now()}`,
        master_audio_url: data.master_audio_url || 'https://harmoniq.local/audio/master.wav',
        creator_id: Number(data.creator_id) || 1,
        created_at: new Date().toISOString(),
      };
      store.tracks.push(t);
      save();
      return t;
    },
    getTrackById(id) {
      const track = store.tracks.find((t) => String(t.track_id) === String(id)) || store.tracks[0];
      return {
        ...track,
        stems: store.audio_stems.filter((s) => String(s.track_id) === String(track.track_id)),
        royalty_splits: store.royalty_splits.filter((r) => String(r.track_id) === String(track.track_id)),
      };
    },
    getTrackStems(id) {
      return store.audio_stems.filter((s) => String(s.track_id) === String(id));
    },
    getStems({ stem_type, is_ai_generated } = {}) {
      return store.audio_stems.filter((s) => {
        if (stem_type && s.stem_type.toLowerCase() !== String(stem_type).toLowerCase()) return false;
        if (is_ai_generated !== undefined && String(s.is_ai_generated) !== String(is_ai_generated)) return false;
        return true;
      }).reverse();
    },
    getPopularStems() {
      return store.audio_stems.slice(0, 6).map((s, idx) => ({
        stem_id: s.stem_id, stem_name: s.stem_name, stem_type: s.stem_type,
        track_title: s.tracks?.title || 'Harmoniq Track', license_count: 5 - idx, total_revenue_eth: ((5 - idx) * 0.025).toFixed(3),
      }));
    },
    getStemById(id) {
      return store.audio_stems.find((s) => String(s.stem_id) === String(id)) || store.audio_stems[0];
    },
    createStem(data) {
      const track = store.tracks.find((t) => String(t.track_id) === String(data.track_id)) || store.tracks[0];
      const prod = store.producers.find((p) => p.producer_id === track?.creator_id) || store.producers[0];
      const s = {
        stem_id: store.audio_stems.length + 1,
        track_id: Number(data.track_id) || 1,
        stem_name: data.stem_name || 'New Stem',
        stem_type: data.stem_type || 'Melody',
        acoustic_hash: data.acoustic_hash || `AQAD_${Date.now()}`,
        file_url: data.file_url || 'https://harmoniq.local/audio/stem.wav',
        is_ai_generated: Boolean(data.is_ai_generated),
        prompt_seed_hash: data.is_ai_generated ? data.prompt_seed_hash : null,
        tracks: { ...track, producers: prod },
        stem_mints: [],
      };
      store.audio_stems.push(s);
      save();
      return s;
    },
    mintStem(data) {
      const m = { mint_id: store.stem_mints.length + 1, ...data, minted_at: new Date().toISOString() };
      store.stem_mints.push(m);
      const s = store.audio_stems.find((x) => Number(x.stem_id) === Number(data.stem_id));
      if (s) s.stem_mints = [m];
      save();
      return m;
    },
    getRoyaltySplits(track_id) {
      const splits = store.royalty_splits.filter((r) => String(r.track_id) === String(track_id));
      return splits.length ? splits : store.royalty_splits.slice(0, 2);
    },
    setRoyaltySplits(track_id, splits) {
      store.royalty_splits = store.royalty_splits.filter((r) => String(r.track_id) !== String(track_id));
      const added = splits.map((s, i) => ({ split_id: Date.now() + i, track_id: Number(track_id), ...s }));
      store.royalty_splits.push(...added);
      save();
      return added;
    },
    getProducers() { return store.producers; },
    createProducer(data) {
      const p = { producer_id: store.producers.length + 1, ...data, reputation_score: 5.0 };
      store.producers.push(p);
      save();
      return p;
    },
    getProducerById(id) {
      const p = store.producers.find((x) => String(x.producer_id) === String(id)) || store.producers[0];
      return { ...p, tracks: store.tracks.filter((t) => t.creator_id === p.producer_id) };
    },
    getProducerReputation(id) {
      return (store.producers.find((x) => String(x.producer_id) === String(id)) || store.producers[0])?.reputation_score ?? 4.8;
    },
    getLicenses() { return store.licenses; },
    createLicense(data) {
      const l = { license_id: store.licenses.length + 1, ...data, purchased_at: new Date().toISOString() };
      store.licenses.push(l);
      save();
      return l;
    },
    getStemLicenses(stem_id) { return store.licenses.filter((l) => String(l.stem_id) === String(stem_id)); },
    getBuyerLicenses(buyer_id) { return store.licenses.filter((l) => String(l.buyer_id) === String(buyer_id)); },
    getStemReviews(stem_id) {
      const r = store.stem_reviews.filter((x) => String(x.stem_id) === String(stem_id));
      return r.length ? r : store.stem_reviews;
    },
    createReview(data) {
      const rv = { review_id: store.stem_reviews.length + 1, ...data, created_at: new Date().toISOString(), producers: { username: 'current_user' } };
      store.stem_reviews.push(rv);
      save();
      return rv;
    },
  };
}

export const localDb = db ? createSqliteBackend(db) : createJsonFallbackBackend();
