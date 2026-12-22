export const MODE_COLORS = {
  car: {
    fill: '#C83E3B',
    soft: '#FCECEB',
    border: '#F0C2C0',
    text: '#A52E2B',
  },
  train: {
    fill: '#1D6FA5',
    soft: '#E8F3FA',
    border: '#B8D7EA',
    text: '#15537C',
  },
  bus: {
    fill: '#7B4EA3',
    soft: '#F2ECF8',
    border: '#D4C2E6',
    text: '#5E3880',
  },
  bicycle: {
    fill: '#1F8A5B',
    soft: '#E6F5EE',
    border: '#B2DFCA',
    text: '#166844',
  },
};

export const ICON = {
  car: 'M3 15.5V12l1.8-4.6A2 2 0 0 1 6.7 6h10.6a2 2 0 0 1 1.9 1.4L21 12v3.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z M3 12h18 M6 16.5V19 M18 16.5V19 M7 14h1.5 M15.5 14H17',
  train: 'M7 3h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z M4 10h16 M12 3v7 M8 13.5h.01 M16 13.5h.01 M8 17l-2 4 M16 17l2 4',
  bus: 'M6 3h12a2 2 0 0 1 2 2v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2Z M4 7h16 M4 12h16 M7 18v2.5 M17 18v2.5 M7.5 15h1 M15.5 15h1',
  bicycle: 'M2 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0Z M15 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0Z M5.5 17.5 9 10h7.5l2 7.5 M9 10l3 7.5H5.5 M12 17.5 16.5 10 M8 7h3 M15.5 6.5h2l-1 3.5',
};

export const OK_PATH = 'M5 12.5l4.5 4.5L19 7.5';
export const NO_PATH = 'M6 6l12 12M18 6 6 18';

export const BENCHMARK_SCALES = {
  maxCost: 10,
  costStep: 0.5,
  minTime: 15,
  maxTime: 90,
  timeStep: 5,
  maxCo2: 3,
};

export const ceilStep = (v, step = 1) => Math.ceil((v - 1e-9) / step) * step;

export function computeScales(rawModes = []) {
  if (!rawModes.length) return BENCHMARK_SCALES;
  const peakCost = Math.max(...rawModes.map((m) => m.costEUR || 0));
  const peakTime = Math.max(...rawModes.map((m) => m.minutes || 0));
  const lowTime = Math.min(...rawModes.map((m) => m.minutes || 0));
  const peakCo2 = Math.max(...rawModes.map((m) => m.kgCO2e || 0));

  let maxCost = 10;
  let costStep = 0.5;
  if (peakCost > 10) {
    maxCost =
      peakCost <= 20
        ? ceilStep(peakCost, 5)
        : peakCost <= 50
        ? ceilStep(peakCost, 10)
        : ceilStep(peakCost, 20);
    costStep = maxCost > 40 ? 2 : maxCost > 20 ? 1 : 0.5;
  }

  let maxTime = 90;
  let timeStep = 5;
  const minTime = lowTime < 15 ? 5 : 15;
  if (peakTime > 90) {
    maxTime = peakTime <= 180 ? ceilStep(peakTime, 30) : ceilStep(peakTime, 60);
    timeStep = maxTime > 240 ? 15 : maxTime > 120 ? 10 : 5;
  }

  let maxCo2 = 3;
  if (peakCo2 > 3) {
    maxCo2 =
      peakCo2 <= 12
        ? ceilStep(peakCo2, 3)
        : peakCo2 <= 30
        ? ceilStep(peakCo2, 5)
        : ceilStep(peakCo2, 10);
  }

  return { maxCost, costStep, minTime, maxTime, timeStep, maxCo2 };
}

export const clampDays = (v) =>
  Number.isFinite(v) ? Math.min(7, Math.max(1, Math.round(v))) : 5;

export function getTimeframes(daysPerWeek = 5) {
  const days = clampDays(daysPerWeek);
  const weekTrips = days * 2;
  const semTrips = weekTrips * 15;
  const yearTrips = weekTrips * 30;
  return [
    { id: 'trip', label: '1 Trip', unit: 'per trip', mult: 1 },
    { id: 'week', label: '1 Week', unit: `per week (${weekTrips} trips)`, mult: weekTrips },
    { id: 'semester', label: '1 Semester', unit: `per semester (${semTrips} trips)`, mult: semTrips },
    { id: 'year', label: '1 Year', unit: `per year (${yearTrips} trips)`, mult: yearTrips },
  ];
}

export const getTimeframe = (id, daysPerWeek = 5) => {
  const list = getTimeframes(daysPerWeek);
  return list.find((t) => t.id === id) || list[0];
};

export const clampB = (v, scales = BENCHMARK_SCALES) => {
  const { maxCost, costStep } = scales;
  if (!Number.isFinite(v)) return Math.min(maxCost, 6);
  const snapped = Math.round(v / costStep) * costStep;
  return Math.min(maxCost, Math.max(0, Number(snapped.toFixed(2))));
};

export const clampT = (v, scales = BENCHMARK_SCALES) => {
  const { minTime, maxTime, timeStep } = scales;
  if (!Number.isFinite(v)) return Math.min(maxTime, Math.max(minTime, 60));
  const snapped = Math.round(v / timeStep) * timeStep;
  return Math.min(maxTime, Math.max(minTime, snapped));
};

export const eur = (v, mult = 1) => {
  const scaled = v * mult;
  return scaled >= 100
    ? `€${Math.round(scaled).toLocaleString('en-US')}`
    : `€${scaled.toFixed(2)}`;
};

export const eurCompact = (v, mult = 1) => {
  const scaled = v * mult;
  if (Math.abs(scaled) < 1e-6) return '€0';
  if (Math.abs(scaled - Math.round(scaled)) < 1e-6) {
    return `€${Math.round(scaled).toLocaleString('en-US')}`;
  }
  return scaled >= 100
    ? `€${Math.round(scaled).toLocaleString('en-US')}`
    : `€${scaled.toFixed(2)}`;
};

export const kg = (v, mult = 1) => {
  const scaled = v * mult;
  return scaled >= 100
    ? `${Math.round(scaled).toLocaleString('en-US')} kg`
    : `${scaled.toFixed(2)} kg`;
};

export const kgCompact = (v, mult = 1, withUnit = true) => {
  const scaled = v * mult;
  const numStr =
    Math.abs(scaled) < 1e-6
      ? '0'
      : Math.abs(scaled - Math.round(scaled)) < 1e-6
      ? Math.round(scaled).toLocaleString('en-US')
      : scaled >= 10
      ? Math.round(scaled).toLocaleString('en-US')
      : scaled.toFixed(1);
  return withUnit ? `${numStr} kg` : numStr;
};

export const fmtTime = (mins, mult = 1) => {
  const scaled = mins * mult;
  if (mult === 1) return `${Math.round(scaled)} min`;
  const hrs = scaled / 60;
  return hrs >= 100
    ? `${Math.round(hrs).toLocaleString('en-US')} hrs`
    : `${hrs.toFixed(1)} hrs`;
};

export const fmtTimeCompact = (mins, mult = 1, withUnit = true) => {
  const scaled = mult === 1 ? mins : (mins * mult) / 60;
  const numStr =
    Math.abs(scaled) < 1e-6
      ? '0'
      : Math.abs(scaled - Math.round(scaled)) < 1e-6
      ? Math.round(scaled).toLocaleString('en-US')
      : scaled >= 100
      ? Math.round(scaled).toLocaleString('en-US')
      : scaled.toFixed(1);
  if (!withUnit) return numStr;
  return `${numStr}${mult === 1 ? ' min' : ' hrs'}`;
};

export const joinList = (a) =>
  a.length <= 1 ? a[0] || '' : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;

export const minBy = (list, key) =>
  list.reduce((a, b) => (a === null || b[key] < a[key] ? b : a), null);

export const maxBy = (list, key) =>
  list.reduce((a, b) => (a === null || b[key] > a[key] ? b : a), null);

export function computeTradeoffs(rawModes, budget, time) {
  const modes = rawModes.map((m) => {
    const inBudget = m.costEUR <= budget + 1e-9;
    const inTime = m.minutes <= time;
    const eligible = inBudget && inTime;
    const reason = eligible
      ? 'Within your limits'
      : !inBudget && !inTime
      ? 'Over budget and time'
      : !inBudget
      ? 'Over budget'
      : 'Over time';

    const isPareto = !rawModes.some(
      (other) =>
        other.id !== m.id &&
        other.costEUR <= m.costEUR + 1e-9 &&
        other.minutes <= m.minutes &&
        (other.costEUR < m.costEUR - 1e-9 || other.minutes < m.minutes)
    );

    return { ...m, inBudget, inTime, eligible, reason, isPareto };
  });

  const elig = modes.filter((m) => m.eligible);
  return {
    modes,
    elig,
    n: elig.length,
    lowCo2: minBy(elig, 'kgCO2e'),
    highCo2: maxBy(elig, 'kgCO2e'),
    lowCost: minBy(elig, 'costEUR'),
    fastest: minBy(elig, 'minutes'),
  };
}