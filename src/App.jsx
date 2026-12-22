import { useState, useMemo, useEffect, useRef } from 'react';
import scenarioData from './data/demo-15km.json';
import {
  MODE_COLORS,
  ICON,
  OK_PATH,
  NO_PATH,
  computeScales,
  getTimeframe,
  clampB,
  clampT,
  clampDays,
  eur,
  eurCompact,
  kg,
  fmtTime,
  ceilStep,
  joinList,
  minBy,
  maxBy,
  computeTradeoffs,
} from './utils/computeTradeoffs';
import ComparisonChart from './components/ComparisonChart';
import OnboardingGuide from './components/OnboardingGuide';
import RouteSearchBar from './components/RouteSearchBar';

const VALID_VIEWS = new Set(['all', 'slope', 'weighted', 'map', 'cost', 'time', 'co2']);
const DEFAULT_WEIGHTS = { cost: 34, time: 33, co2: 33 };

function Icon({ d, size = 20, sw = 1.9 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export default function App() {
  const q = new URLSearchParams(window.location.search);
  const isEval = q.get('eval') === '1';
  const isLocked = q.get('lock') === '1';
  const participantId = q.get('pid') || 'anon';

  const initialScales = computeScales(scenarioData.modes);
  const initialBudget = clampB(
    parseFloat(q.get('budget') ?? scenarioData.defaultPreferences.maxBudgetEUR),
    initialScales
  );
  const initialTime = clampT(
    parseFloat(q.get('time') ?? scenarioData.defaultPreferences.maxTimeMinutes),
    initialScales
  );
  const initialDays = clampDays(parseFloat(q.get('days') ?? '5'));
  const initialTf = q.get('tf') || 'trip';
  const rawView = q.get('view');
  const initialView = rawView && VALID_VIEWS.has(rawView) ? rawView : 'all';

  const [activeModes, setActiveModes] = useState(scenarioData.modes);
  const scales = useMemo(() => computeScales(activeModes), [activeModes]);

  const [budget, setBudget] = useState(initialBudget);
  const [time, setTime] = useState(initialTime);
  const [daysPerWeek, setDaysPerWeek] = useState(initialDays);
  const [timeframe, setTimeframe] = useState(initialTf);
  const [weights, setWeights] = useState(DEFAULT_WEIGHTS);
  const [selected, setSelected] = useState(() => q.get('select') || null);
  const [chosen, setChosen] = useState(null);
  const [view, setView] = useState(initialView);
  const [sort, setSort] = useState('fixed');
  const [hover, setHover] = useState(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [cardsOpen, setCardsOpen] = useState(false);

  const [routeInfo, setRouteInfo] = useState({
    heading: '15 km to campus',
    km: 15,
    isLive: false,
  });

  // Session Logger for Evaluations
  const sessionStartRef = useRef(Date.now());
  const eventsRef = useRef([
    {
      t: 0,
      type: 'session_start',
      pid: participantId,
      initialView,
      locked: isLocked,
      budget: initialBudget,
      time: initialTime,
      daysPerWeek: initialDays,
      timeframe: initialTf,
    },
  ]);
  const [eventCount, setEventCount] = useState(1);

  const logEvent = (type, detail = {}) => {
    const elapsedSec = Number(((Date.now() - sessionStartRef.current) / 1000).toFixed(2));
    eventsRef.current.push({ t: elapsedSec, type, ...detail });
    setEventCount(eventsRef.current.length);
  };

  const handleExportLog = () => {
    const payload = {
      participantId,
      exportedAt: new Date().toISOString(),
      durationSec: Number(((Date.now() - sessionStartRef.current) / 1000).toFixed(2)),
      finalState: {
        budget,
        time,
        daysPerWeek,
        timeframe,
        view,
        weights,
        selected,
        chosen,
        route: routeInfo,
      },
      events: eventsRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `session-${participantId}-${view}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Onboarding Guide
  const [guideOpen, setGuideOpen] = useState(() => {
    if (isEval || q.get('guide') === '1') return true;
    try {
      return localStorage.getItem('itt_guide_seen_v1') !== 'true';
    } catch {
      return true;
    }
  });
  const [guideStep, setGuideStep] = useState(0);

  const handleCloseGuide = () => {
    setGuideOpen(false);
    logEvent('guide_closed', { lastStep: guideStep + 1 });
    if (!isEval) {
      try {
        localStorage.setItem('itt_guide_seen_v1', 'true');
      } catch {
        // Ignore storage restrictions
      }
    }
  };

  const handleOpenGuide = () => {
    setAboutOpen(false);
    setGuideStep(0);
    setGuideOpen(true);
    logEvent('guide_opened');
  };

  const handleOpenAbout = () => {
    if (guideOpen) setGuideOpen(false);
    setAboutOpen(true);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setAboutOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const computed = useMemo(
    () => computeTradeoffs(activeModes, budget, time),
    [activeModes, budget, time]
  );
  const { modes, elig, n, lowCo2, highCo2, lowCost, fastest } = computed;
  const tf = getTimeframe(timeframe, daysPerWeek);
  const mult = tf.mult;
  const yearTrips = daysPerWeek * 2 * 30;
  const lowestAll = minBy(modes, 'kgCO2e');
  const highestAll = maxBy(modes, 'kgCO2e');

  const updateBudget = (val) => {
    const next = clampB(val, scales);
    setBudget(next);
    logEvent('budget_change', { budget: next });
  };

  const updateTime = (val) => {
    const next = clampT(val, scales);
    setTime(next);
    logEvent('time_change', { time: next });
  };

  const updateDays = (val) => {
    const next = clampDays(val);
    setDaysPerWeek(next);
    logEvent('days_change', { daysPerWeek: next });
  };

  const handleTimeframeChange = (tfId) => {
    setTimeframe(tfId);
    logEvent('timeframe_change', { timeframe: tfId });
  };

  const handleViewChange = (viewId) => {
    if (isLocked) return;
    setView(viewId);
    logEvent('view_change', { view: viewId });
  };

  const handleSortChange = (sortId) => {
    setSort(sortId);
    logEvent('sort_change', { sort: sortId });
  };

  const handleWeightsChange = (nextWeights) => {
    setWeights(nextWeights);
    logEvent('weights_change', { weights: nextWeights });
  };

  const handlePickMode = (id) => {
    setSelected((prev) => {
      const next = prev === id ? null : id;
      logEvent('mode_select', { mode: next });
      return next;
    });
    setChosen(null);
  };

  const handleReset = () => {
    setBudget(clampB(scenarioData.defaultPreferences.maxBudgetEUR, scales));
    setTime(clampT(scenarioData.defaultPreferences.maxTimeMinutes, scales));
    setDaysPerWeek(5);
    setTimeframe('trip');
    setWeights(DEFAULT_WEIGHTS);
    setSelected(null);
    setChosen(null);
    setSort('fixed');
    logEvent('filters_reset');
  };

  const handleWidenLimits = () => {
    const maxModeCost = Math.max(...activeModes.map((m) => m.costEUR));
    const maxModeTime = Math.max(...activeModes.map((m) => m.minutes));
    const nextB = clampB(ceilStep(maxModeCost, scales.costStep), scales);
    const nextT = clampT(ceilStep(maxModeTime, scales.timeStep), scales);
    setBudget(nextB);
    setTime(nextT);
    logEvent('limits_widened', { budget: nextB, time: nextT });
  };

  let insightA = '';
  let insightB = '';
  let insightC = '';
  let co2Sentence = '';

  const timeSpan = Math.max(1, scales.maxTime - scales.minTime);

  if (n === 0) {
    insightA = 'No option fits both limits.';
    const best = modes.reduce((acc, m) => {
      const score =
        Math.max(0, m.costEUR - budget) / scales.maxCost +
        Math.max(0, m.minutes - time) / timeSpan;
      return !acc || score < acc.score ? { m, score } : acc;
    }, null);
    const parts = [];
    if (!best.m.inBudget) parts.push(eur(ceilStep(best.m.costEUR, scales.costStep)));
    if (!best.m.inTime) parts.push(`${ceilStep(best.m.minutes, scales.timeStep)} min`);
    insightB = `Closest: ${best.m.label} needs ${joinList(parts)}.`;
    if (highestAll && lowestAll && highestAll.kgCO2e > lowestAll.kgCO2e + 1e-9) {
      co2Sentence = `At ${daysPerWeek} days/wk (${yearTrips} trips/yr), ${lowestAll.label} cuts ${kg(
        highestAll.kgCO2e - lowestAll.kgCO2e,
        yearTrips
      )} CO₂e vs ${highestAll.label}.`;
    }
  } else {
    insightA =
      n === 4
        ? 'All 4 modes fit your current limits.'
        : n === 1
        ? `Only ${elig[0].label} fits both limits.`
        : `${joinList(elig.map((m) => m.label))} fit both limits.`;

    if (n < 4) {
      const single = modes.filter((m) => !m.eligible && (m.inBudget || m.inTime));
      if (single.length) {
        const p = single.reduce((acc, m) => {
          const s = m.inBudget
            ? (m.minutes - time) / timeSpan
            : (m.costEUR - budget) / scales.maxCost;
          return !acc || s < acc.s ? { m, s } : acc;
        }, null).m;
        insightB = p.inBudget
          ? `Raise time to ${ceilStep(p.minutes, scales.timeStep)} min for ${p.label}.`
          : `Raise budget to ${eur(ceilStep(p.costEUR, scales.costStep))} for ${p.label}.`;
      } else {
        insightB = 'Others exceed both budget and time.';
      }
    }
    if (n >= 2) {
      insightC =
        lowCo2.id === fastest.id
          ? `Fastest & lowest CO₂e: ${lowCo2.label}.`
          : `Lowest CO₂e: ${lowCo2.label} (${kg(lowCo2.kgCO2e, mult)}). Fastest: ${fastest.label} (${fmtTime(
              fastest.minutes,
              mult
            )}).`;

      if (highCo2 && highCo2.kgCO2e > lowCo2.kgCO2e + 1e-9) {
        const diffYear = highCo2.kgCO2e - lowCo2.kgCO2e;
        const pct = Math.round((diffYear / highCo2.kgCO2e) * 100);
        co2Sentence = `Over 1 academic year (${yearTrips} trips), choosing ${lowCo2.label} over ${highCo2.label} saves ${kg(
          diffYear,
          yearTrips
        )} of CO₂e (${pct}% less).`;
      }
    } else if (n === 1) {
      const only = elig[0];
      if (highestAll && only.id !== highestAll.id && highestAll.kgCO2e > only.kgCO2e + 1e-9) {
        const diffYear = highestAll.kgCO2e - only.kgCO2e;
        const pct = Math.round((diffYear / highestAll.kgCO2e) * 100);
        co2Sentence = `Over 1 academic year (${yearTrips} trips), ${only.label} avoids ${kg(
          diffYear,
          yearTrips
        )} of CO₂e vs ${highestAll.label} (${pct}% less).`;
      } else if (lowestAll && lowestAll.kgCO2e < only.kgCO2e - 1e-9) {
        const diffYear = only.kgCO2e - lowestAll.kgCO2e;
        const pct = Math.round((diffYear / only.kgCO2e) * 100);
        co2Sentence = `Widening limits for ${lowestAll.label} could cut ${kg(
          diffYear,
          yearTrips
        )} CO₂e/year (${pct}% less).`;
      }
    }
  }

  const selMode = modes.find((m) => m.id === selected);
  const countText = `${n} of 4 fit`;
  const midTimeLabel =
    scales.minTime === 15 && scales.maxTime === 90
      ? '50'
      : String(Math.round((scales.minTime + scales.maxTime) / 2));

  return (
    <div className="wrap">
      {isEval && (
        <div
          style={{
            background: '#FEF3E4',
            border: '1.5px solid #EDD3B1',
            borderRadius: '14px',
            padding: '8px 14px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '13px',
            color: '#7A4A0C',
          }}
        >
          <span>
            <strong>Evaluation Mode</strong> · Participant: <strong>{participantId}</strong> · View:{' '}
            <strong>{view}</strong> {isLocked ? '(Locked)' : '(Unlocked)'} · Logged actions:{' '}
            <strong>{eventCount}</strong>
          </span>
          <button
            className="btn"
            onClick={handleExportLog}
            style={{ minHeight: '32px', padding: '4px 12px', fontSize: '13px' }}
          >
            Export Session Log (.json)
          </button>
        </div>
      )}

      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <svg width="38" height="38" viewBox="0 0 44 44" aria-hidden="true">
            <rect width="44" height="44" rx="12" fill="#02364B" />
            <path d="M10 31 C 16 31, 16 22, 22 22 S 28 13, 34 13" fill="none" stroke="#7FD1C7" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="10" cy="31" r="3.2" fill="#EEFBF9" />
            <circle cx="22" cy="22" r="3.2" fill="#EEFBF9" />
            <circle cx="34" cy="13" r="3.2" fill="#EEFBF9" />
          </svg>
          <div>
            <h1 style={{ fontSize: '21px', lineHeight: 1.15, letterSpacing: '-.01em' }}>Interactive Transit Trade-offs</h1>
            <p className="sub" style={{ marginTop: '1px', fontSize: '13.5px' }}>Balance travel time, cost, and CO₂e.</p>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <span
            className="pill"
            style={
              routeInfo.isLive
                ? { color: 'var(--ok)', background: 'var(--ok-bg)', border: '1px solid #B7DFC9' }
                : scenarioData.scenario.isSynthetic
                ? { color: '#7A4A0C', background: 'var(--warn-bg)', border: '1px solid var(--warn-border)' }
                : { color: 'var(--ok)', background: 'var(--ok-bg)', border: '1px solid #B7DFC9' }
            }
          >
            {routeInfo.isLive
              ? 'Live NS & ORS data'
              : scenarioData.scenario.isSynthetic
              ? 'Illustrative data'
              : 'Sourced Dutch data'}
          </span>
          <button className="btn" style={{ minHeight: '36px', padding: '6px 14px', fontSize: '13px' }} onClick={handleOpenGuide}>Quick guide</button>
          <button className="btn" style={{ minHeight: '36px', padding: '6px 14px', fontSize: '13px' }} onClick={handleOpenAbout}>About</button>
        </div>
      </header>

      <section
        aria-label="Scenario"
        style={{
          background: 'var(--navy)',
          color: '#fff',
          borderRadius: '16px',
          padding: '13px 20px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{ flex: '1 1 360px', minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '6px 14px' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '.1em', color: '#9FE0D6' }}>YOUR COMMUTE</span>
          <h2 style={{ color: '#fff', fontSize: '21px', lineHeight: 1.15 }}>{routeInfo.heading}</h2>
          <span style={{ color: '#D3ECEA', fontSize: '13.5px' }}>Set limits, compare trade-offs, and choose a mode.</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <span className="pill" style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.22)', fontSize: '12px', padding: '4px 10px' }}>
            {routeInfo.isLive ? `${routeInfo.km} km live route` : '15 km benchmark'}
          </span>
          <span className="pill" style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.22)', fontSize: '12px', padding: '4px 10px' }}>
            {tf.label} · {daysPerWeek}d/wk
          </span>
        </div>
      </section>

      {!isEval && (
        <RouteSearchBar
          isLive={routeInfo.isLive}
          onRouteLoaded={(data) => {
            const nextScales = computeScales(data.modes);
            setActiveModes(data.modes);
            setBudget((prev) => clampB(prev, nextScales));
            setTime((prev) => clampT(prev, nextScales));
            setRouteInfo({
              heading: `${data.distanceKm} km: ${data.fromName.split(',')[0]} → ${data.toName.split(',')[0]}`,
              km: data.distanceKm,
              isLive: true,
            });
            setSelected(null);
            setChosen(null);
            logEvent('live_route_loaded', {
              from: data.fromName,
              to: data.toName,
              distanceKm: data.distanceKm,
            });
          }}
          onResetBenchmark={() => {
            const benchScales = computeScales(scenarioData.modes);
            setActiveModes(scenarioData.modes);
            setBudget(clampB(scenarioData.defaultPreferences.maxBudgetEUR, benchScales));
            setTime(clampT(scenarioData.defaultPreferences.maxTimeMinutes, benchScales));
            setRouteInfo({ heading: '15 km to campus', km: 15, isLive: false });
            setSelected(null);
            setChosen(null);
            logEvent('benchmark_restored');
          }}
        />
      )}

      <div className="main-row">
        <section className="panel col-side" aria-labelledby="h-prio" data-tour="panel-priorities" style={{ gap: '15px' }}>
          <div>
            <h2 id="h-prio" style={{ fontSize: '18px' }}>Your priorities</h2>
            <p className="sub" style={{ fontSize: '13.5px' }}>Set your per-trip limits &amp; frequency.</p>
          </div>

          <div className="ctrl">
            <div className="ctrl-head">
              <label htmlFor="budget">Max budget</label>
              <span className="ctrl-val num">{eur(budget)}</span>
            </div>
            <div className="ctrl-row">
              <button
                className="btn icon-btn"
                disabled={budget <= 0}
                onClick={() => updateBudget(budget - scales.costStep)}
                aria-label={`Decrease budget by ${eur(scales.costStep)}`}
              >
                −
              </button>
              <input
                id="budget"
                type="range"
                min="0"
                max={scales.maxCost}
                step={scales.costStep}
                value={budget}
                onChange={(e) => updateBudget(parseFloat(e.target.value))}
              />
              <button
                className="btn icon-btn"
                disabled={budget >= scales.maxCost}
                onClick={() => updateBudget(budget + scales.costStep)}
                aria-label={`Increase budget by ${eur(scales.costStep)}`}
              >
                +
              </button>
            </div>
            <div className="markers" aria-hidden="true">
              {modes.map((m) => {
                const mc = MODE_COLORS[m.id];
                return (
                  <div
                    key={m.id}
                    className={`marker ${m.inBudget ? 'in' : 'out'}`}
                    style={{
                      left: `${(Math.min(scales.maxCost, Math.max(0, m.costEUR)) / scales.maxCost) * 100}%`,
                      background: m.inBudget ? mc.fill : '#FFFFFF',
                      color: m.inBudget ? '#FFFFFF' : mc.text,
                      border: m.inBudget ? '1.5px solid #FFFFFF' : '2px dashed #C9761A',
                      opacity: m.inBudget ? 1 : 0.88,
                    }}
                    title={`${m.label} ${eur(m.costEUR)}${m.inBudget ? '' : ' (over budget)'}`}
                  >
                    <Icon d={ICON[m.id]} size={13} sw={2} />
                  </div>
                );
              })}
            </div>
            <div className="scale num">
              <span>€0</span>
              <span>{eurCompact(scales.maxCost / 2, 1)}</span>
              <span>{eurCompact(scales.maxCost, 1)}</span>
            </div>
          </div>

          <div className="ctrl">
            <div className="ctrl-head">
              <label htmlFor="time">Max travel time</label>
              <span className="ctrl-val num">{time} min</span>
            </div>
            <div className="ctrl-row">
              <button
                className="btn icon-btn"
                disabled={time <= scales.minTime}
                onClick={() => updateTime(time - scales.timeStep)}
                aria-label={`Decrease travel time by ${scales.timeStep} minutes`}
              >
                −
              </button>
              <input
                id="time"
                type="range"
                min={scales.minTime}
                max={scales.maxTime}
                step={scales.timeStep}
                value={time}
                onChange={(e) => updateTime(parseFloat(e.target.value))}
              />
              <button
                className="btn icon-btn"
                disabled={time >= scales.maxTime}
                onClick={() => updateTime(time + scales.timeStep)}
                aria-label={`Increase travel time by ${scales.timeStep} minutes`}
              >
                +
              </button>
            </div>
            <div className="markers" aria-hidden="true">
              {modes.map((m) => {
                const mc = MODE_COLORS[m.id];
                return (
                  <div
                    key={m.id}
                    className={`marker ${m.inTime ? 'in' : 'out'}`}
                    style={{
                      left: `${((Math.min(scales.maxTime, Math.max(scales.minTime, m.minutes)) - scales.minTime) / timeSpan) * 100}%`,
                      background: m.inTime ? mc.fill : '#FFFFFF',
                      color: m.inTime ? '#FFFFFF' : mc.text,
                      border: m.inTime ? '1.5px solid #FFFFFF' : '2px dashed #C9761A',
                      opacity: m.inTime ? 1 : 0.88,
                    }}
                    title={`${m.label} ${m.minutes} min${m.inTime ? '' : ' (over time)'}`}
                  >
                    <Icon d={ICON[m.id]} size={13} sw={2} />
                  </div>
                );
              })}
            </div>
            <div className="scale num">
              <span>{scales.minTime} min</span>
              <span>{midTimeLabel}</span>
              <span>{scales.maxTime} min</span>
            </div>
          </div>

          <div className="ctrl" style={{ paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
            <div className="ctrl-head">
              <label htmlFor="days">Travel days / week</label>
              <span className="ctrl-val num" style={{ fontSize: '16px' }}>
                {daysPerWeek} {daysPerWeek === 1 ? 'day' : 'days'}
              </span>
            </div>
            <div className="ctrl-row">
              <button
                className="btn icon-btn"
                disabled={daysPerWeek <= 1}
                onClick={() => updateDays(daysPerWeek - 1)}
                aria-label="Decrease travel days per week"
              >
                −
              </button>
              <input
                id="days"
                type="range"
                min="1"
                max="7"
                step="1"
                value={daysPerWeek}
                onChange={(e) => updateDays(parseInt(e.target.value, 10))}
              />
              <button
                className="btn icon-btn"
                disabled={daysPerWeek >= 7}
                onClick={() => updateDays(daysPerWeek + 1)}
                aria-label="Increase travel days per week"
              >
                +
              </button>
            </div>
            <div className="scale num" style={{ justifyContent: 'space-between', margin: '0 4px' }}>
              <span>1 day</span>
              <span style={{ color: 'var(--muted2)', fontWeight: 600 }}>
                {daysPerWeek * 2} trips/wk · {yearTrips}/yr
              </span>
              <span>7 days</span>
            </div>
          </div>

          <div className="insight" aria-live="polite">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span className="kicker">SUMMARY</span>
              <span className="count num">{countText}</span>
            </div>
            <p style={{ fontWeight: 600 }}>{insightA}</p>
            {insightB && <p style={{ fontSize: '13px', color: 'var(--muted2)' }}>{insightB}</p>}
            {insightC && <p style={{ fontSize: '13px', color: 'var(--muted2)' }}>{insightC}</p>}
            {co2Sentence && (
              <p className="co2-callout">
                {co2Sentence}
              </p>
            )}
          </div>

          <button className="btn" onClick={handleReset} style={{ alignSelf: 'flex-start', minHeight: '36px', padding: '6px 14px', fontSize: '13px' }}>
            Reset filters
          </button>
        </section>

        <ComparisonChart
          computed={computed}
          scales={scales}
          budget={budget}
          time={time}
          timeframe={timeframe}
          daysPerWeek={daysPerWeek}
          weights={weights}
          view={view}
          sort={sort}
          selected={selected}
          hover={hover}
          locked={isLocked}
          routeKm={routeInfo.km}
          isLive={routeInfo.isLive}
          onTimeframeChange={handleTimeframeChange}
          onViewChange={handleViewChange}
          onSortChange={handleSortChange}
          onWeightsChange={handleWeightsChange}
          onPickMode={handlePickMode}
          onHoverMode={setHover}
          onReset={handleReset}
          onWidenLimits={handleWidenLimits}
        />

        <section className="panel col-side" aria-labelledby="h-sel" aria-live="polite" data-tour="panel-decision" style={{ gap: '14px' }}>
          <h2 id="h-sel" style={{ fontSize: '18px' }}>Selected option</h2>
          {!selMode ? (
            <div className="empty-sel">
              <p style={{ margin: 0, fontWeight: 600, fontSize: '14.5px' }}>Click a mode to inspect its trade-offs.</p>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted)' }}>
                Pick any row, line, or bubble in the chart.
              </p>
            </div>
          ) : (
            <SelectedDetailsPanel
              selMode={selMode}
              modes={modes}
              tf={tf}
              daysPerWeek={daysPerWeek}
              isChosen={chosen === selMode.id}
              onChoose={() => {
                setChosen(selMode.id);
                logEvent('mode_choose', {
                  mode: selMode.id,
                  budget,
                  time,
                  daysPerWeek,
                  timeframe,
                  view,
                });
              }}
              onClear={() => {
                setSelected(null);
                setChosen(null);
                logEvent('mode_cleared');
              }}
              onToggleSwitch={(open) => logEvent('switch_compare_toggle', { open, mode: selMode.id })}
            />
          )}
        </section>
      </div>

      <section aria-labelledby="h-modes" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="cards-bar">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px' }}>
            <h2 id="h-modes" style={{ fontSize: '16px' }}>Detailed mode cards ({tf.label})</h2>
            <span className="num" style={{ fontSize: '13px', color: 'var(--muted)' }}>
              {countText} · {tf.unit}
            </span>
          </div>
          <button
            type="button"
            className="btn"
            aria-expanded={cardsOpen}
            aria-controls="mode-cards-grid"
            onClick={() => {
              const next = !cardsOpen;
              setCardsOpen(next);
              logEvent('cards_toggle', { open: next });
            }}
            style={{ minHeight: '34px', padding: '5px 14px', fontSize: '13px' }}
          >
            {cardsOpen ? 'Hide cards ▲' : 'Show mode cards ▼'}
          </button>
        </div>

        {cardsOpen && (
          <div id="mode-cards-grid" className="cards">
            {modes.map((m) => {
              const isSel = selected === m.id;
              const mc = MODE_COLORS[m.id];
              const badges = [];
              if (n > 1 && lowCo2?.id === m.id) badges.push('Lowest CO₂e that fits');
              if (n > 1 && lowCost?.id === m.id) badges.push('Cheapest that fits');
              if (n > 1 && fastest?.id === m.id) badges.push('Fastest that fits');
              return (
                <button
                  key={m.id}
                  className={`card ${isSel ? 'is-sel' : ''} ${m.eligible ? '' : 'out'} ${hover === m.id ? 'is-hover' : ''}`}
                  style={{
                    borderColor: isSel ? mc.fill : hover === m.id ? mc.border : m.eligible ? 'var(--border)' : '#E8BF90',
                  }}
                  aria-pressed={isSel}
                  onClick={() => handlePickMode(m.id)}
                  onMouseEnter={() => setHover(m.id)}
                  onMouseLeave={() => setHover(null)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', width: '100%' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        className="mode-ic"
                        style={{
                          width: '38px',
                          height: '38px',
                          background: isSel ? mc.fill : mc.soft,
                          color: isSel ? '#FFFFFF' : mc.text,
                          border: `1.5px solid ${isSel ? mc.fill : mc.border}`,
                        }}
                      >
                        <Icon d={ICON[m.id]} size={20} />
                      </span>
                      <span style={{ fontSize: '17px', fontWeight: 700, color: 'var(--navy)' }}>{m.label}</span>
                    </span>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: isSel ? mc.text : 'var(--muted)' }}>
                      {isSel ? 'Selected' : 'Select'}
                    </span>
                  </span>
                  <span className={`chip ${m.eligible ? 'ok' : 'no'}`} style={{ alignSelf: 'flex-start' }}>
                    <Icon d={m.eligible ? OK_PATH : NO_PATH} size={12} sw={3} />
                    {m.eligible ? 'Within your limits' : m.reason}
                  </span>
                  <span className="facts num">
                    <span style={{ display: 'flex', flexDirection: 'column' }}>
                      <span>Cost</span>
                      <span className="fv" style={{ color: m.inBudget ? 'var(--ink)' : 'var(--warn)' }}>{eur(m.costEUR, mult)}</span>
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column' }}>
                      <span>Time</span>
                      <span className="fv" style={{ color: m.inTime ? 'var(--ink)' : 'var(--warn)' }}>{fmtTime(m.minutes, mult)}</span>
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column' }}>
                      <span>CO₂e</span>
                      <span className="fv">{kg(m.kgCO2e, mult)}{m.id === 'bicycle' ? '*' : ''}</span>
                    </span>
                  </span>
                  <span style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', minHeight: '22px' }}>
                    {badges.map((b) => <span key={b} className="badge">{b}</span>)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div className={`overlay ${aboutOpen ? 'open' : ''}`} onClick={(e) => e.target === e.currentTarget && setAboutOpen(false)}>
        <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="h-about">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <h2 id="h-about" style={{ fontSize: '22px' }}>About these estimates</h2>
            <button className="btn icon-btn" onClick={() => setAboutOpen(false)} aria-label="Close" style={{ width: '40px', height: '40px' }}>✕</button>
          </div>
          <p>{scenarioData.scenario.dataWarning}</p>
          <div>
            <h3 style={{ fontSize: '16px', marginBottom: '6px' }}>Timeframe assumptions ({daysPerWeek} days/week)</h3>
            <ul>
              <li>1 Week = {daysPerWeek} round trips ({daysPerWeek * 2} one-way commutes)</li>
              <li>1 Semester = 15 teaching weeks ({daysPerWeek * 30} one-way commutes)</li>
              <li>1 Year = 30 academic weeks ({yearTrips} one-way commutes)</li>
            </ul>
          </div>
          <div>
            <h3 style={{ fontSize: '16px', marginBottom: '6px' }}>Reference sources &amp; assumptions</h3>
            <ul>
              {(scenarioData.sources || [
                'NS and 9292: train and public-transport fares and durations',
                'Nibud: household and car running costs',
                'Milieu Centraal & CBS: emission factors per mode',
              ]).map((src) => (
                <li key={src}>{src}</li>
              ))}
            </ul>
          </div>
          <button className="btn btn-primary" onClick={() => setAboutOpen(false)} style={{ marginTop: 'auto' }}>
            Back to the comparison
          </button>
        </div>
      </div>

      <OnboardingGuide
        open={guideOpen}
        stepIndex={guideStep}
        onStepChange={(nextStep) => {
          setGuideStep(nextStep);
          logEvent('guide_step', { step: nextStep + 1 });
        }}
        onClose={handleCloseGuide}
      />
    </div>
  );
}

function SelectedDetailsPanel({ selMode, modes, tf, daysPerWeek, isChosen, onChoose, onClear, onToggleSwitch }) {
  const [showSwitch, setShowSwitch] = useState(false);
  const mult = tf.mult;
  const yearTrips = daysPerWeek * 2 * 30;
  const mc = MODE_COLORS[selMode.id];

  const sign = (d, fmt, same) => (Math.abs(d) < 1e-9 ? same : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d), mult)}`);
  const lowestAll = minBy(modes, 'kgCO2e');
  const highestAll = maxBy(modes, 'kgCO2e');
  const fastestAll = minBy(modes, 'minutes');
  const tp = (d) =>
    d > 0 ? `takes ${fmtTime(d, mult)} longer` : d < 0 ? `is ${fmtTime(-d, mult)} faster` : 'takes the same time';
  const cp = (d) =>
    d > 1e-9 ? `costs ${eur(d, mult)} more` : d < -1e-9 ? `costs ${eur(-d, mult)} less` : 'costs the same';

  let trade;
  let yearlyImpact = '';
  if (selMode.id === lowestAll.id) {
    trade = `${selMode.label} has the lowest estimated CO₂e.`;
    if (fastestAll.id !== selMode.id) {
      trade += ` vs ${fastestAll.label}: ${tp(selMode.minutes - fastestAll.minutes)}, ${cp(selMode.costEUR - fastestAll.costEUR)} (${tf.unit}).`;
    }
    if (highestAll && highestAll.kgCO2e > selMode.kgCO2e + 1e-9) {
      const saved = highestAll.kgCO2e - selMode.kgCO2e;
      const pct = Math.round((saved / highestAll.kgCO2e) * 100);
      yearlyImpact = `Over 1 academic year (${daysPerWeek} days/wk, ${yearTrips} trips), picking ${selMode.label} instead of ${highestAll.label} avoids ${kg(saved, yearTrips)} of CO₂e (${pct}% less).`;
    }
  } else {
    const lower = modes.filter((m) => m.kgCO2e < selMode.kgCO2e - 1e-9);
    const lf = lower.filter((m) => m.eligible);
    const alt = minBy(lf.length ? lf : lower, 'kgCO2e');
    const saved = selMode.kgCO2e - alt.kgCO2e;
    const pct = selMode.kgCO2e > 1e-9 ? Math.round((saved / selMode.kgCO2e) * 100) : 0;
    trade = `Switching to ${alt.label} cuts ${kg(saved, mult)} CO₂e (${tf.unit}); it ${tp(alt.minutes - selMode.minutes)}, ${cp(alt.costEUR - selMode.costEUR)}.`;
    yearlyImpact = `Over 1 academic year (${daysPerWeek} days/wk, ${yearTrips} trips), switching from ${selMode.label} to ${alt.label} cuts ${kg(saved, yearTrips)} of CO₂e (${pct}% less).`;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span
          className="mode-ic"
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            background: mc.fill,
            color: '#FFFFFF',
          }}
        >
          <Icon d={ICON[selMode.id]} size={24} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--navy)', lineHeight: 1.1 }}>{selMode.label}</div>
          <span className={`chip ${selMode.eligible ? 'ok' : 'no'}`} style={{ marginTop: '4px' }}>
            <Icon d={selMode.eligible ? OK_PATH : NO_PATH} size={12} sw={3} />
            {selMode.eligible ? 'Within your limits' : selMode.reason}
          </span>
        </div>
        <button className="btn icon-btn" onClick={onClear} aria-label="Clear selection">✕</button>
      </div>

      <div className="tiles num">
        <div className="tile"><div className="a">Cost</div><div className="b">{eur(selMode.costEUR, mult)}</div><div className="c">{tf.unit}</div></div>
        <div className="tile"><div className="a">Time</div><div className="b">{fmtTime(selMode.minutes, mult)}</div><div className="c">{tf.unit}</div></div>
        <div className="tile"><div className="a">CO₂e</div><div className="b">{kg(selMode.kgCO2e, mult).replace(' kg', '')}{selMode.id === 'bicycle' ? '*' : ''}</div><div className="c">kg {tf.unit}</div></div>
      </div>

      <div style={{ background: mc.soft, border: `1px solid ${mc.border}`, borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
        <div className="kicker" style={{ color: mc.text }}>TRADE-OFF ({tf.label.toUpperCase()})</div>
        <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--ink)' }}>{trade}</p>
        {yearlyImpact && (
          <p className="co2-callout" style={{ margin: 0 }}>
            {yearlyImpact}
          </p>
        )}
      </div>

      <div>
        <button
          type="button"
          className="switch-toggle"
          aria-expanded={showSwitch}
          onClick={() => {
            const next = !showSwitch;
            setShowSwitch(next);
            onToggleSwitch?.(next);
          }}
        >
          <span>If you switched to another mode…</span>
          <span aria-hidden="true" style={{ fontSize: '11px' }}>{showSwitch ? '▲' : '▼'}</span>
        </button>

        {showSwitch && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
            {modes.filter((m) => m.id !== selMode.id).map((m) => {
              const otherColor = MODE_COLORS[m.id];
              return (
                <div key={m.id} className="cmp">
                  <span style={{ color: otherColor.text, marginTop: '2px' }}><Icon d={ICON[m.id]} size={18} /></span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '13.5px', fontWeight: 700, color: 'var(--navy)' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span className="sw-dot" style={{ background: otherColor.fill }} />
                        {m.label}
                      </span>
                      <span style={{ fontSize: '10.5px', color: m.eligible ? 'var(--ok)' : 'var(--warn)' }}>
                        {m.eligible ? 'FITS' : m.reason.toUpperCase()}
                      </span>
                    </div>
                    <div className="num" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: '12.5px', color: 'var(--muted2)' }}>
                      <span>{sign(m.costEUR - selMode.costEUR, eur, 'same cost')}</span>
                      <span>{sign(m.minutes - selMode.minutes, fmtTime, 'same time')}</span>
                      <span>{sign(m.kgCO2e - selMode.kgCO2e, (v, mlt) => `${kg(v, mlt)} CO₂e`, 'same CO₂e')}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isChosen ? (
        <div role="status" style={{ background: 'var(--ok-bg)', borderRadius: '12px', padding: '10px 12px', color: 'var(--ok)', fontSize: '13.5px' }}>
          <strong>You chose {selMode.label}.</strong> Try adjusting limits, days/week, or timeframes to compare.
        </div>
      ) : (
        <button className="btn btn-primary" style={{ minHeight: '40px' }} onClick={onChoose}>
          Choose {selMode.label} for this trip
        </button>
      )}
    </div>
  );
}