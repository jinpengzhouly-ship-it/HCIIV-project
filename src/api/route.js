export default async function handler(req, res) {
  const { fromLat, fromLon, toLat, toLon, fromName = 'Origin', toName = 'Destination' } = req.query;

  if (!fromLat || !fromLon || !toLat || !toLon) {
    return res.status(400).json({ error: 'Missing coordinates' });
  }

  const ORS_KEY = process.env.ORS_API_KEY;
  const NS_KEY = process.env.NS_API_KEY;

  async function getOrsRoute(profile) {
    const url = `https://api.openrouteservice.org/v2/directions/${profile}?api_key=${ORS_KEY}&start=${fromLon},${fromLat}&end=${toLon},${toLat}`;
    const r = await fetch(url);
    const data = await r.json();
    const summary = data.features?.[0]?.properties?.summary;
    return {
      km: summary ? summary.distance / 1000 : 15,
      minutes: summary ? Math.round(summary.duration / 60) : profile === 'driving-car' ? 22 : 55,
    };
  }

  async function getNsTransit() {
    const url = `https://gateway.apiportal.ns.nl/reisinformatie-api/api/v3/trips?originLat=${fromLat}&originLng=${fromLon}&destinationLat=${toLat}&destinationLng=${toLon}`;
    const r = await fetch(url, {
      headers: { 'Ocp-Apim-Subscription-Key': NS_KEY },
    });
    const data = await r.json();
    const trip = data.trips?.[0];
    if (!trip) return null;

    const fareCents = trip.fares?.[0]?.priceInCents ?? trip.productFare?.priceInCents;
    const legs = trip.legs || [];
    const usesTrain = legs.some((l) => l.product?.type === 'TRAIN');

    return {
      minutes: trip.actualDurationInMinutes ?? trip.plannedDurationInMinutes ?? 28,
      costEUR: fareCents ? Number((fareCents / 100).toFixed(2)) : null,
      usesTrain,
    };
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
        costEUR: !nsTrip?.usesTrain && nsTrip?.costEUR
          ? nsTrip.costEUR
          : Number((1.16 + distKm * 0.20).toFixed(2)),
        minutes: !nsTrip?.usesTrain && nsTrip?.minutes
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

    res.status(200).json({ distanceKm: distKm, fromName, toName, modes });
  } catch (err) {
    res.status(500).json({ error: 'Failed to calculate live route', details: err.message });
  }
}