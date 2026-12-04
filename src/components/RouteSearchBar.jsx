import { useState } from 'react';

async function searchDutchPlace(query) {
  if (!query || query.trim().length < 3) return [];
  const url = `https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=${encodeURIComponent(query)}&rows=5`;
  const res = await fetch(url);
  const data = await res.json();
  return (data.response?.docs || [])
    .map((doc) => {
      const match = doc.centroide_ll?.match(/POINT\(([\d.]+)\s+([\d.]+)\)/);
      return {
        id: doc.id,
        label: doc.weergavenaam,
        lon: match ? parseFloat(match[1]) : null,
        lat: match ? parseFloat(match[2]) : null,
      };
    })
    .filter((d) => d.lat !== null && d.lon !== null);
}

export default function RouteSearchBar({ onRouteLoaded, onResetBenchmark, isLive }) {
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [fromOpts, setFromOpts] = useState([]);
  const [toOpts, setToOpts] = useState([]);
  const [origin, setOrigin] = useState(null);
  const [dest, setDest] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const handleFromInput = async (val) => {
    setFromText(val);
    setOrigin(null);
    setFromOpts(await searchDutchPlace(val));
  };

  const handleToInput = async (val) => {
    setToText(val);
    setDest(null);
    setToOpts(await searchDutchPlace(val));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!origin || !dest) {
      setErr('Pick both a starting point and destination from the dropdown suggestions.');
      return;
    }
    setErr('');
    setLoading(true);
    try {
      const params = new URLSearchParams({
        fromLat: origin.lat,
        fromLon: origin.lon,
        toLat: dest.lat,
        toLon: dest.lon,
        fromName: origin.label,
        toName: dest.label,
      });
      const res = await fetch(`/api/route?${params}`);
      const data = await res.json();
      if (!res.ok || !data.modes) throw new Error(data.error || 'Route lookup failed');
      onRouteLoaded(data);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={{
        background: '#ffffff',
        border: '1px solid var(--border)',
        borderRadius: '16px',
        padding: '14px 18px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        gap: '12px',
      }}
    >
      <div style={{ flex: '1 1 220px', position: 'relative' }}>
        <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--navy)', marginBottom: '4px' }}>
          FROM (DUTCH ADDRESS OR STATION)
        </label>
        <input
          type="text"
          value={fromText}
          onChange={(e) => handleFromInput(e.target.value)}
          placeholder="e.g. Den Haag Centraal"
          style={{ width: '100%', padding: '8px 12px', borderRadius: '10px', border: '1px solid #b9deda' }}
        />
        {fromOpts.length > 0 && !origin && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid var(--border)', borderRadius: '10px', zIndex: 50, boxShadow: 'var(--shadow)' }}>
            {fromOpts.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => { setOrigin(opt); setFromText(opt.label); setFromOpts([]); }}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '13px' }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ flex: '1 1 220px', position: 'relative' }}>
        <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--navy)', marginBottom: '4px' }}>
          TO (DESTINATION)
        </label>
        <input
          type="text"
          value={toText}
          onChange={(e) => handleToInput(e.target.value)}
          placeholder="e.g. Leiden Snellius"
          style={{ width: '100%', padding: '8px 12px', borderRadius: '10px', border: '1px solid #b9deda' }}
        />
        {toOpts.length > 0 && !dest && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid var(--border)', borderRadius: '10px', zIndex: 50, boxShadow: 'var(--shadow)' }}>
            {toOpts.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => { setDest(opt); setToText(opt.label); setToOpts([]); }}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '13px' }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <button type="submit" className="btn btn-primary" disabled={loading} style={{ minHeight: '40px' }}>
        {loading ? 'Calculating…' : 'Calculate live route'}
      </button>

      {isLive && (
        <button
          type="button"
          className="btn"
          onClick={() => { setFromText(''); setToText(''); setOrigin(null); setDest(null); onResetBenchmark(); }}
          style={{ minHeight: '40px' }}
        >
          Back to 15 km benchmark
        </button>
      )}

      {err && <div style={{ width: '100%', fontSize: '13px', color: 'var(--warn)' }}>{err}</div>}
    </form>
  );
}