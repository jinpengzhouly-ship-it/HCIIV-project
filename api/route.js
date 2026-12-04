module.exports = async function handler(req, res) {
  const { fromLat, fromLon, toLat, toLon, fromName = 'Origin', toName = 'Destination' } = req.query;

  if (!fromLat || !fromLon || !toLat || !toLon) {
    return res.status(400).json({ error: 'Missing coordinates (fromLat, fromLon, toLat, toLon)' });
  }

  const ORS_KEY = process.env.ORS_API_KEY;
  const NS_KEY = process.env.NS_API_KEY;

  if (!ORS_KEY || !NS_KEY) {
    return res.status(500).json({
      error: `Missing server API keys in Vercel Environment Variables (${!ORS_KEY ? 'ORS_API_KEY ' : ''}${!NS_KEY ? 'NS_API_KEY' : ''}). Redeploy after adding them.`,
    });
  }

  // Straight-line Haversine distance fallback (km)
  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  const fallbackKm = Math.max(1, haversineKm(Number(fromLat), Number(fromLon), Number(toLat), Number(toLon)) * 1.25);

  async function getOrsRoute(profile) {
    try {
      const url = `https://api.openrouteservice.org/v2/directions/${profile}?api_key=${ORS_KEY}&start=${fromLon},${fromLat}&end=${toLon},${toLat}`;
      const r = await fetch(url);
      if (!r.ok) {
        return {
          km: fallbackKm,
          minutes: Math.round(profile === 'driving-car' ? (fallbackKm / 75) * 60 + 8 : (fallbackKm / 17) * 60),
        };
      }
      const data = await r.json();
      const summary = data.features?.[0]?.properties?.summary;
      return {
        km: summary ? summary.distance / 1000 : fallbackKm,
        minutes: summary
          ? Math.round(summary.duration / 60)
          : Math.round(profile === 'driving-car' ? (fallbackKm / 75) * 60 + 8 : (fallbackKm / 17) * 60),
      };
    } catch {
      return {
        km: fallbackKm,
        minutes: Math.round(profile === 'driving-car' ? (fallbackKm / 75) * 60 + 8 : (fallbackKm / 17) * 60),
      };
    }
  }

  async function getNsTransit() {
    try {
      const url = `https://gateway.apiportal.ns.nl/reisinformatie-api/api/v3/trips?originLat=${fromLat}&originLng=${fromLon}&destinationLat=${toLat}&destinationLng=${toLon}`;
      const r = await fetch(url, {
        headers: { 'Ocp-Apim-Subscription-Key': NS_KEY },
      });
      if (!r.ok) return null;
      const data = await r.json();
      const trip = data.trips?.[0];
      if (!trip) return null;

      const fareCents = trip.fares?.[0]?.priceInCents ?? trip.productFare?.priceInCents;
      const legs = trip.legs || [];
      const usesTrain = legs.some((l) => l.product?.type === 'TRAIN');

      return {
        minutes: trip.actualDurationInMinutes ?? trip.plannedDurationInMinutes ?? Math.round(12 + fallbackKm * 1.1),
        costEUR: fareCents ? Number((fareCents / 100).toFixed(2)) : null,
        usesTrain,
      };
    } catch {
      return null;
    }
  }

  try {
    const [carRoute, bikeRoute, nsTrip] = await Promise.all([
      getOrsRoute('driving-car'),
      getOrsRoute('cycling-regular'),
      getNsTransit(),
    ]);

    const distKm = Number(carRoute.km.toFixed(1));

    const modes = [
      {
        id: 'car',
        label: 'Car',
        costEUR: Number((distKm * 0.143).toFixed(2)),
        minutes: carRoute.minutes,
        kgCO2e: Number((distKm * 0.148).toFixed(2)),
      },
      {
        id: 'train',
        label: 'Train',
        costEUR: nsTrip?.costEUR ?? Number((0.90 + distKm * 0.169).toFixed(2)),
        minutes: nsTrip?.usesTrain ? nsTrip.minutes : Math.round(12 + distKm * 1.1),
        kgCO2e: Number((distKm * 0.015).toFixed(2)),
      },
      {
        id: 'bus',
        label: 'Bus',
        costEUR:
          !nsTrip?.usesTrain && nsTrip?.costEUR
            ? nsTrip.costEUR
            : Number((1.16 + distKm * 0.20).toFixed(2)),
        minutes:
          !nsTrip?.usesTrain && nsTrip?.minutes
            ? nsTrip.minutes
            : Math.round(10 + distKm * 1.85),
        kgCO2e: Number((distKm * 0.083).toFixed(2)),
      },
      {
        id: 'bicycle',
        label: 'Bicycle',
        costEUR: Number((bikeRoute.km * 0.013).toFixed(2)),
        minutes: bikeRoute.minutes,
        kgCO2e: 0.0,
      },
    ];

    return res.status(200).json({ distanceKm: distKm, fromName, toName, modes });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to calculate live route', details: err.message });
  }
};