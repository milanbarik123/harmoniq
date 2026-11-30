import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { fetchTracks, createTrack, createStem, setRoyaltySplits } from '../api/harmoniq.js';

const API_BASE =
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname === 'localhost'
    ? 'http://localhost:3001'
    : 'https://harmoniq-api-taupe.vercel.app');

export default function Upload() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(1); // 1: Track Metadata, 2: Stem Audio
  const [existingTracks, setExistingTracks] = useState([]);
  const [useExistingTrack, setUseExistingTrack] = useState(false);

  // Live DBMS Status
  const [dbStatus, setDbStatus] = useState(null);

  // Remix Studio Exports
  const [studioSongs, setStudioSongs] = useState([]);
  const [selectedStudioIdx, setSelectedStudioIdx] = useState(0);
  const [importedRemix, setImportedRemix] = useState(null);
  const [publishingRemix, setPublishingRemix] = useState(false);

  // Track Form State
  const [trackForm, setTrackForm] = useState({
    title: '',
    bpm: 124,
    musical_key: 'F minor',
    genre: 'Synthwave',
    creator_id: 1,
  });

  const [selectedTrackId, setSelectedTrackId] = useState('');

  // Stem Form State
  const [stemForm, setStemForm] = useState({
    stem_name: '',
    stem_type: 'Melody',
    file_url: 'https://harmoniq.local/audio/stem-preview.wav',
    acoustic_hash: '',
    is_ai_generated: false,
    prompt_seed_hash: '',
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadDbAndTracks = async () => {
    try {
      const [tracks, dbRes] = await Promise.all([
        fetchTracks(),
        fetch(`${API_BASE}/api/db/status`).then((r) => r.json()).catch(() => null),
      ]);
      setExistingTracks(tracks || []);
      if (tracks?.length > 0 && !selectedTrackId) setSelectedTrackId(tracks[0].track_id);
      if (dbRes) setDbStatus(dbRes);
    } catch (err) {
      console.log('Could not load tracks:', err);
    }
  };

  useEffect(() => {
    loadDbAndTracks();

    // Load songs created in Remix Studio (/studio)
    try {
      const exportsList = JSON.parse(localStorage.getItem('harmoniq_studio_exports') || '[]');
      const latestDraft = JSON.parse(localStorage.getItem('harmoniq_latest_studio_song') || 'null');
      const combined = [];
      if (latestDraft) combined.push({ ...latestDraft, _badge: 'Latest Studio Mix' });
      for (const item of exportsList) {
        if (!combined.some((x) => x.merkleRoot === item.merkleRoot && x.title === item.title)) {
          combined.push({ ...item, _badge: 'Saved Export' });
        }
      }
      setStudioSongs(combined);

      // Auto-load into form if navigated via "Send to Upload Studio"
      if (searchParams.get('from') === 'studio' && combined.length > 0) {
        applyRemixToForm(combined[0]);
      }
    } catch (_) {}
  }, []);

  const applyRemixToForm = (song) => {
    if (!song) return;
    setImportedRemix(song);
    setUseExistingTrack(false);
    setTrackForm({
      title: song.title || 'Remix Studio Composite Track',
      bpm: Number(song.bpm) || 124,
      musical_key: song.musical_key || 'F minor',
      genre: song.genre || 'Collaborative Remix',
      creator_id: 1,
    });
    setStemForm({
      stem_name: `${song.title || 'Remix'} (3-Stem Composite)`,
      stem_type: song.hasUserVoice ? 'Vocal' : 'Melody',
      file_url: `https://harmoniq.local/studio/${song.id || 'composite'}.wav`,
      acoustic_hash: song.merkleRoot || '',
      is_ai_generated: false,
      prompt_seed_hash: '',
    });
  };

  // 1-Click Publish directly from Remix Studio card into SQLite DBMS + Marketplace
  const handleQuickPublishRemix = async (song) => {
    if (!song) return;
    setPublishingRemix(true);
    setError(null);
    try {
      const newTrack = await createTrack({
        title: song.title,
        bpm: Number(song.bpm) || 124,
        musical_key: song.musical_key || 'F minor',
        genre: song.genre || 'Collaborative Remix',
        acoustic_hash: song.merkleRoot,
        master_audio_url: `https://harmoniq.local/studio/${song.id || Date.now()}.wav`,
        creator_id: 1,
      });

      if (song.stems?.length) {
        await setRoyaltySplits(
          newTrack.track_id,
          song.stems.map((s) => ({
            collaborator_name: s.creator,
            collaborator_wallet: s.creatorWallet,
            share_percentage: s.share_percentage ?? Number((s.bps / 100).toFixed(2)),
          }))
        );
      }

      const newStem = await createStem({
        track_id: newTrack.track_id,
        stem_name: `${song.title} (3-Stem Composite)`,
        stem_type: song.hasUserVoice ? 'Vocal' : 'Melody',
        acoustic_hash: song.merkleRoot,
        file_url: `https://harmoniq.local/studio/${song.id || Date.now()}.wav`,
        is_ai_generated: false,
      });

      const targetId = newStem?.stem_id || newTrack?.track_id || 1;
      navigate(`/stems/${targetId}`);
    } catch (err) {
      console.error('Publish error:', err);
      setError(err.response?.data?.error || err.message || 'Failed to publish Remix Studio song');
    } finally {
      setPublishingRemix(false);
    }
  };

  // Hash local file bytes in Step 2 if user chooses a local audio file
  const handleLocalFileHash = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ab = await file.arrayBuffer();
    const dg = await crypto.subtle.digest('SHA-256', ab);
    const hex = Array.from(new Uint8Array(dg)).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    setStemForm((prev) => ({
      ...prev,
      stem_name: prev.stem_name || file.name.replace(/\.[^.]+$/, ''),
      file_url: `https://harmoniq.local/uploads/${encodeURIComponent(file.name)}`,
      acoustic_hash: `AQAD_${hex.slice(0, 32)}`,
    }));
  };

  const handleTrackSubmit = async (e) => {
    e.preventDefault();
    if (useExistingTrack) {
      setStep(2);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const acoustic_hash =
        importedRemix?.merkleRoot ||
        'AQAD' +
          Array.from({ length: 32 }, () =>
            Math.floor(Math.random() * 16).toString(16)
          ).join('');
      const master_audio_url =
        'https://harmoniq.local/audio/master-' + Date.now() + '.wav';

      const newTrack = await createTrack({
        ...trackForm,
        bpm: Number(trackForm.bpm),
        acoustic_hash,
        master_audio_url,
      });

      if (importedRemix?.stems?.length) {
        await setRoyaltySplits(
          newTrack.track_id,
          importedRemix.stems.map((s) => ({
            collaborator_name: s.creator,
            collaborator_wallet: s.creatorWallet,
            share_percentage: s.share_percentage ?? Number((s.bps / 100).toFixed(2)),
          }))
        );
      }

      setSelectedTrackId(newTrack.track_id);
      await loadDbAndTracks();
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to create track');
    } finally {
      setLoading(false);
    }
  };

  const handleStemSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const stem_acoustic_hash =
        stemForm.acoustic_hash ||
        importedRemix?.merkleRoot ||
        'AQAD' +
          Array.from({ length: 32 }, () =>
            Math.floor(Math.random() * 16).toString(16)
          ).join('');
      const seedHash = stemForm.is_ai_generated
        ? stemForm.prompt_seed_hash ||
          'seed' +
            Array.from({ length: 32 }, () =>
              Math.floor(Math.random() * 16).toString(16)
            ).join('')
        : null;

      const newStem = await createStem({
        track_id: Number(selectedTrackId),
        stem_name: stemForm.stem_name,
        stem_type: stemForm.stem_type,
        acoustic_hash: stem_acoustic_hash,
        file_url: stemForm.file_url,
        is_ai_generated: stemForm.is_ai_generated,
        prompt_seed_hash: seedHash,
      });

      navigate(`/stems/${newStem.stem_id}`);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to upload audio stem');
    } finally {
      setLoading(false);
    }
  };

  const activeStudioSong = studioSongs[selectedStudioIdx] || null;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      {/* ─── Header ─────────────────────────────────────────────────────── */}
      <div className="text-center space-y-3">
        <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-purple-950/80 text-purple-300 border border-purple-800/80">
          Studio Stem Ingestion
        </span>
        <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
          Upload Master & Stems
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 max-w-lg mx-auto">
          Extract cryptographic acoustic hashes, store relational metadata in the DBMS, and publish to Marketplace as ERC-721 NFTs.
        </p>

        {/* Live DBMS Connection Pill */}
        {dbStatus && (
          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 text-[11px] font-mono text-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-bold">DBMS Active: {dbStatus.engine}</span>
            <span className="text-slate-400">&bull;</span>
            <span>{dbStatus.tables?.tracks ?? 0} Tracks</span>
            <span>&middot;</span>
            <span>{dbStatus.tables?.audio_stems ?? 0} Stems</span>
            <span>&middot;</span>
            <span>{dbStatus.tables?.royalty_splits ?? 0} Royalty Splits</span>
          </div>
        )}
      </div>

      {/* ─── IMPORT FROM REMIX STUDIO PANEL ─────────────────────────────── */}
      {studioSongs.length > 0 ? (
        <div className="bg-gradient-to-br from-[#10172b] via-[#131a32] to-[#0b101d] border border-cyan-500/40 rounded-3xl p-6 shadow-2xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-950 text-cyan-300 border border-cyan-700/60">
                  ⚡ REMIX STUDIO SONG READY
                </span>
                {importedRemix && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/60">
                    ✓ Loaded in Form
                  </span>
                )}
              </div>
              <h2 className="text-base sm:text-lg font-black text-white mt-1">
                Upload Song Made in Remix Studio
              </h2>
            </div>

            {studioSongs.length > 1 && (
              <select
                value={selectedStudioIdx}
                onChange={(e) => setSelectedStudioIdx(Number(e.target.value))}
                className="bg-[#080b11] border border-cyan-500/30 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none"
              >
                {studioSongs.map((s, idx) => (
                  <option key={`${s.id}-${idx}`} value={idx}>
                    [{s._badge}] {s.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeStudioSong && (
            <div className="space-y-3">
              <div className="bg-[#070a12] border border-white/10 rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">{activeStudioSong.title}</span>
                  <span className="text-[11px] font-mono text-slate-400">
                    {activeStudioSong.bpm} BPM &bull; {activeStudioSong.musical_key} &bull; {activeStudioSong.genre}
                  </span>
                </div>

                {/* 3 Combined Parent Hashes */}
                {activeStudioSong.stems?.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {activeStudioSong.stems.map((st, idx) => (
                      <div key={st.key || idx} className="bg-black/40 border border-white/5 rounded-xl p-2.5 text-[10px] font-mono space-y-0.5">
                        <div className="flex justify-between text-slate-300 font-bold">
                          <span className="truncate">{st.name}</span>
                          <span className="text-cyan-300">{st.share_percentage}%</span>
                        </div>
                        <div className="text-slate-500 truncate">{st.creator}</div>
                        <div className="text-purple-300 truncate">{st.hash}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-[11px] font-mono bg-purple-950/30 border border-purple-500/30 rounded-xl px-3 py-2 text-purple-200 break-all">
                  <span className="text-slate-400 mr-1.5">Merkle Root:</span>
                  {activeStudioSong.merkleRoot}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  disabled={publishingRemix}
                  onClick={() => handleQuickPublishRemix(activeStudioSong)}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-xs text-white bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 shadow-lg transition-all disabled:opacity-50"
                >
                  {publishingRemix
                    ? '⏳ Saving Track, 3 Royalty Splits & Stem to DBMS...'
                    : '🚀 1-Click Publish Remix Song to DBMS & Marketplace'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyRemixToForm(activeStudioSong);
                    setStep(1);
                  }}
                  className="py-3 px-4 rounded-xl font-bold text-xs text-cyan-200 bg-white/5 hover:bg-white/10 border border-cyan-500/30 transition-all"
                >
                  📥 Load Into Form to Edit
                </button>
              </div>

              {error && (
                <div className="p-3 bg-rose-950/40 border border-rose-500/40 rounded-xl text-center text-xs text-rose-300 font-mono">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-surface-card border border-white/10 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            <strong className="text-white">Made a song in Remix Studio?</strong> Combine 3 samples (or your voice) in Remix Studio and send it straight here.
          </div>
          <Link
            to="/studio"
            className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white whitespace-nowrap"
          >
            ⚡ Open Remix Studio →
          </Link>
        </div>
      )}

      {/* ─── Step Indicator ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-center gap-3">
        <div
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold border transition-all ${
            step === 1
              ? 'bg-purple-600 text-white border-purple-500 shadow-lg shadow-purple-900/30'
              : 'bg-surface-card text-slate-400 border-white/5'
          }`}
        >
          <span>01</span>
          <span>Master Track</span>
        </div>
        <span className="text-slate-600 font-bold">&bull; &bull; &bull;</span>
        <div
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-mono font-bold border transition-all ${
            step === 2
              ? 'bg-purple-600 text-white border-purple-500 shadow-lg shadow-purple-900/30'
              : 'bg-surface-card text-slate-400 border-white/5'
          }`}
        >
          <span>02</span>
          <span>Stem & Proof-of-Stem™</span>
        </div>
      </div>

      {/* ─── STEP 1: Master Track ───────────────────────────────────────── */}
      {step === 1 && (
        <form
          onSubmit={handleTrackSubmit}
          className="bg-surface-card border border-white/5 rounded-3xl p-8 shadow-2xl space-y-6"
        >
          <div className="flex items-center justify-between pb-4 border-b border-white/5">
            <div>
              <h3 className="text-base font-bold text-white">Step 1: Master Track Audio</h3>
              <p className="text-xs text-slate-400 mt-0.5">Define master composition metadata</p>
            </div>
            {existingTracks.length > 0 && (
              <button
                type="button"
                onClick={() => setUseExistingTrack(!useExistingTrack)}
                className="text-xs font-mono font-bold text-purple-400 hover:text-purple-300 transition-colors"
              >
                {useExistingTrack ? 'Create New Track' : 'Link to Existing Track'}
              </button>
            )}
          </div>

          {useExistingTrack ? (
            <div>
              <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                Select Existing Track:
              </label>
              <select
                value={selectedTrackId}
                onChange={(e) => setSelectedTrackId(e.target.value)}
                className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-purple-500/60 font-mono"
              >
                {existingTracks.map((t) => (
                  <option key={t.track_id} value={t.track_id}>
                    #{t.track_id} &bull; {t.title} ({t.genre || 'Music'})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                  Track Title:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Neon Horizon"
                  value={trackForm.title}
                  onChange={(e) => setTrackForm({ ...trackForm, title: e.target.value })}
                  required
                  className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-purple-500/60"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                    Tempo (BPM):
                  </label>
                  <input
                    type="number"
                    min="40"
                    max="240"
                    value={trackForm.bpm}
                    onChange={(e) => setTrackForm({ ...trackForm, bpm: e.target.value })}
                    required
                    className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-purple-500/60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                    Musical Key:
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. F minor"
                    value={trackForm.musical_key}
                    onChange={(e) =>
                      setTrackForm({ ...trackForm, musical_key: e.target.value })
                    }
                    required
                    className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-purple-500/60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                    Genre:
                  </label>
                  <select
                    value={trackForm.genre}
                    onChange={(e) => setTrackForm({ ...trackForm, genre: e.target.value })}
                    className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-purple-500/60 font-mono"
                  >
                    <option value="Synthwave">Synthwave</option>
                    <option value="Lo-fi">Lo-fi</option>
                    <option value="Electronic">Electronic</option>
                    <option value="Ambient">Ambient</option>
                    <option value="Pop">Pop</option>
                    <option value="House">House</option>
                    <option value="Hip-Hop">Hip-Hop</option>
                    <option value="Collaborative Remix">Collaborative Remix</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-4">
            <button
              type="submit"
              disabled={loading}
              className="px-8 py-3 rounded-xl font-bold text-xs text-white bg-purple-600 hover:bg-purple-500 transition-all shadow-lg shadow-purple-900/30 disabled:opacity-50"
            >
              {loading ? 'Saving to DBMS...' : 'Proceed to Stem Upload →'}
            </button>
          </div>

          {error && <p className="text-xs text-rose-400 font-mono text-center">{error}</p>}
        </form>
      )}

      {/* ─── STEP 2: Stem Audio & Proof-of-Stem ──────────────────────────── */}
      {step === 2 && (
        <form
          onSubmit={handleStemSubmit}
          className="bg-surface-card border border-white/5 rounded-3xl p-8 shadow-2xl space-y-6"
        >
          <div className="flex items-center justify-between pb-4 border-b border-white/5">
            <div>
              <h3 className="text-base font-bold text-white">Step 2: Isolated Audio Stem</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Attach an isolated vocal, bass, drum, melody, or Remix Studio composite stem
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="text-xs font-mono text-slate-400 hover:text-white"
            >
              ← Back to Track
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                Stem Name:
              </label>
              <input
                type="text"
                placeholder="e.g. Lead Synth Loop"
                value={stemForm.stem_name}
                onChange={(e) => setStemForm({ ...stemForm, stem_name: e.target.value })}
                required
                className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-purple-500/60"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                  Stem Type:
                </label>
                <select
                  value={stemForm.stem_type}
                  onChange={(e) => setStemForm({ ...stemForm, stem_type: e.target.value })}
                  className="w-full bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-purple-500/60 font-mono"
                >
                  <option value="Vocal">Vocal 🎤</option>
                  <option value="Bass">Bass 🔊</option>
                  <option value="Drum">Drum 🥁</option>
                  <option value="Melody">Melody 🎹</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-mono font-semibold text-slate-300 mb-1.5">
                  Audio URL or Local File Hash:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={stemForm.file_url}
                    onChange={(e) => setStemForm({ ...stemForm, file_url: e.target.value })}
                    required
                    className="flex-1 bg-[#080b11] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-purple-500/60"
                  />
                  <label className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono text-cyan-300 cursor-pointer whitespace-nowrap">
                    📁 File
                    <input type="file" accept="audio/*" onChange={handleLocalFileHash} className="hidden" />
                  </label>
                </div>
              </div>
            </div>

            {stemForm.acoustic_hash && (
              <div className="p-3 rounded-xl bg-purple-950/30 border border-purple-500/30 text-[11px] font-mono text-purple-200 break-all">
                <span className="text-slate-400 mr-1.5">Verified Hash:</span>
                {stemForm.acoustic_hash}
              </div>
            )}

            {/* AI Generated Stem Toggle */}
            <div className="p-4 rounded-2xl bg-[#080b11] border border-white/5 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stemForm.is_ai_generated}
                  onChange={(e) =>
                    setStemForm({ ...stemForm, is_ai_generated: e.target.checked })
                  }
                  className="w-4 h-4 rounded bg-slate-800 text-purple-600 focus:ring-0 accent-purple-500"
                />
                <div>
                  <span className="text-xs font-bold text-white block">
                    Is this stem synthesized using Generative AI?
                  </span>
                  <span className="text-[11px] text-slate-400 block">
                    Harmoniq indexes AI synthesis prompt seeds for verifiable provenance.
                  </span>
                </div>
              </label>

              {stemForm.is_ai_generated && (
                <div className="pt-2">
                  <label className="block text-[11px] font-mono text-purple-300 mb-1">
                    Prompt Seed or Model Checksum (Optional):
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. seed847291048 or model:stable-audio-open"
                    value={stemForm.prompt_seed_hash}
                    onChange={(e) =>
                      setStemForm({ ...stemForm, prompt_seed_hash: e.target.value })
                    }
                    className="w-full bg-surface-card border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-purple-500"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-4">
            <button
              type="submit"
              disabled={loading}
              className="px-8 py-3.5 rounded-xl font-bold text-xs text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 transition-all shadow-xl shadow-purple-900/30 disabled:opacity-50"
            >
              {loading ? 'Fingerprinting & Saving to DBMS...' : 'Extract Fingerprint & Publish Stem 🚀'}
            </button>
          </div>

          {error && <p className="text-xs text-rose-400 font-mono text-center">{error}</p>}
        </form>
      )}
    </div>
  );
}
