export default async function handler(req, res) {
  const { q = '' } = req.query || {};
  const query = q.trim();

  if (query.length < 2) {
    return res.status(200).json([]);
  }

  const PLACES_KEY = process.env.NS_PLACES_KEY || process.env.NS_API_KEY;
  const NS_KEY = process.env.NS_API_KEY;

  // 1. Primary: NS Places API v2 (stations, bus/tram stops, addresses, POIs)
  async function getNsPlacesV2() {
    if (!PLACES_KEY) return [];
    try {
      const url = `https://gateway.apiportal.ns.nl/places-api/v2/places?q=${encodeURIComponent(query)}&type=station,stop,address,poi&limit=7`;
      const r = await fetch(url, {
        headers: { 'Ocp-Apim-Subscription-Key': PLACES_KEY },
      });
      if (!r.ok) return [];
      const data = await r.json();

      // Places v2 returns either a flat payload list or categorized lists with locations
      const items = Array.isArray(data.payload)
        ? data.payload.flatMap((group) => (Array.isArray(group.locations) ? group.locations : [group]))
        : [];

      return items
        .map((loc, idx) => {
          const lat = loc.lat ?? loc.latitude ?? loc.coordinates?.lat;
          const lon = loc.lng ?? loc.lon ?? loc.longitude ?? loc.coordinates?.lng;
          const name = loc.name || loc.namen?.lang || loc.label;
          const rawType = (loc.type || loc.category || '').toLowerCase();
          const isTransit = rawType.includes('station') || rawType.includes('stop') || rawType.includes('halte');

          return {
            id: loc.id || loc.uicCode || `ns-place-${idx}`,
            label: loc.city && name && !name.includes(loc.city) ? `${name}, ${loc.city}` : name,
            type: isTransit ? 'station' : 'address',
            lat: lat !== undefined ? Number(lat) : null,
            lon: lon !== undefined ? Number(lon) : null,
          };
        })
        .filter((d) => d.label && d.lat !== null && d.lon !== null && !Number.isNaN(d.lat));
    } catch {
      return [];
    }
  }

  // 2. Fallback: NS Reisinformatie Stations + PDOK Locatieserver
  async function getFallbackPlaces() {
    const [stations, addresses] = await Promise.all([
      (async () => {
        if (!NS_KEY) return [];
        try {
          const url = `https://gateway.apiportal.ns.nl/reisinformatie-api/api/v2/stations?q=${encodeURIComponent(query)}&limit=4`;
          const r = await fetch(url, { headers: { 'Ocp-Apim-Subscription-Key': NS_KEY } });
          if (!r.ok) return [];
          const data = await r.json();
          return (data.payload || [])
            .filter((st) => st.land === 'NL' && st.lat && st.lng)
            .slice(0, 4)
            .map((st) => ({
              id: `ns-${st.code}`,
              label: `Station ${st.namen?.lang || st.code}`,
              type: 'station',
              lat: Number(st.lat),
              lon: Number(st.lng),
            }));
        } catch {
          return [];
        }
      })(),
      (async () => {
        try {
          const url = `https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=${encodeURIComponent(query)}&fq=type:(adres OR weg OR woonplaats)&rows=5`;
          const r = await fetch(url);
          if (!r.ok) return [];
          const data = await r.json();
          return (data.response?.docs || [])
            .map((doc) => {
              const match = doc.centroide_ll?.match(/POINT\(([\d.]+)\s+([\d.]+)\)/);
              return {
                id: `pdok-${doc.id}`,
                label: doc.weergavenaam,
                type: 'address',
                lon: match ? parseFloat(match[1]) : null,
                lat: match ? parseFloat(match[2]) : null,
              };
            })
            .filter((d) => d.lat !== null && d.lon !== null);
        } catch {
          return [];
        }
      })(),
    ]);

    return [...stations, ...addresses];
  }

  const placesV2 = await getNsPlacesV2();
  const results = placesV2.length > 0 ? placesV2 : await getFallbackPlaces();

  return res.status(200).json(results.slice(0, 7));
}