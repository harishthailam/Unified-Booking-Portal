import React, { useContext, useEffect, useMemo, useState } from 'react';
import '../styles/LandingPage.css';
import { useNavigate } from 'react-router-dom';
import api, {
  calcDuration,
  formatCurrency,
  getErrorMessage,
  getTodayInputValue,
  getTomorrowInputValue,
} from '../api';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner, EmptyState, Spinner } from '../components/UI';
import {
  ArrowRightIcon,
  ClockIcon,
  MetroIcon,
  SearchIcon,
  SwapIcon,
  TrainIcon,
} from '../components/Icons';

const getStopNames = (item) => {
  if (Array.isArray(item.stops) && item.stops.length > 0) {
    return item.stops
      .map((s) => (typeof s === 'string' ? s : s?.station))
      .filter(Boolean);
  }
  return [item.origin, item.destination].filter(Boolean);
};

const LandingPage = () => {
  const [mode, setMode] = useState('train');
  const [isReturn, setIsReturn] = useState(false);

  const [stations, setStations] = useState([]);
  const [allModeRoutes, setAllModeRoutes] = useState([]);
  const [networkCounts, setNetworkCounts] = useState({ trains: 0, metros: 0, stations: 0 });
  const [liveClock, setLiveClock] = useState('');
  const [loadingInit, setLoadingInit] = useState(true);

  const [departureStation, setDepartureStation] = useState('');
  const [destinationStation, setDestinationStation] = useState('');
  const [departureDate, setDepartureDate] = useState(getTomorrowInputValue);
  const [returnDate, setReturnDate] = useState('');

  const [outboundResults, setOutboundResults] = useState([]);
  const [returnResults, setReturnResults] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [expandedCard, setExpandedCard] = useState(null);

  const navigate = useNavigate();
  const { user, setBookingDraft } = useContext(GeneralContext);
  const userType = user?.usertype || localStorage.getItem('userType');
  const userId = user?._id || localStorage.getItem('userId');

  useEffect(() => {
    if (userType === 'admin') {
      navigate('/admin', { replace: true });
    }
  }, [userType, navigate]);

  // Load real network counts once from MongoDB & live IST clock
  useEffect(() => {
    const loadCounts = async () => {
      try {
        const [trainsRes, metrosRes, stationsRes, clockRes] = await Promise.all([
          api.get('/fetch-trains'),
          api.get('/fetch-metro'),
          api.get('/fetch-stations', { params: { mode: 'all' } }),
          api.get('/clock'),
        ]);
        setNetworkCounts({
          trains: Array.isArray(trainsRes.data) ? trainsRes.data.length : 0,
          metros: Array.isArray(metrosRes.data) ? metrosRes.data.length : 0,
          stations: Array.isArray(stationsRes.data) ? stationsRes.data.length : 0,
        });
        if (clockRes.data?.timeLabel) setLiveClock(clockRes.data.timeLabel);
      } catch {
        // handled silently; mode loader surfaces server error
      }
    };
    loadCounts();
    const timer = setInterval(() => {
      const now = new Date();
      const formatted = now.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      setLiveClock(`${formatted} IST`);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Load dynamic stations & featured routes whenever mode switches
  useEffect(() => {
    let active = true;
    const loadModeData = async () => {
      setLoadingInit(true);
      setError('');
      try {
        const endpoint = mode === 'train' ? '/fetch-trains' : '/fetch-metro';
        const [stationsRes, routesRes] = await Promise.all([
          api.get('/fetch-stations', { params: { mode } }),
          api.get(endpoint),
        ]);
        if (!active) return;
        setStations(Array.isArray(stationsRes.data) ? stationsRes.data : []);
        setAllModeRoutes(Array.isArray(routesRes.data) ? routesRes.data : []);
      } catch (err) {
        if (!active) return;
        setError(getErrorMessage(err, 'Failed to load live routes from the server.'));
        setStations([]);
        setAllModeRoutes([]);
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    loadModeData();
    return () => {
      active = false;
    };
  }, [mode]);

  const executeSearch = async (fromVal, toVal, depDateVal, retDateVal, returnFlag) => {
    if (!fromVal || !toVal || !depDateVal || (returnFlag && !retDateVal)) {
      setError('Please select departure station, destination station, and journey date(s).');
      return;
    }
    if (fromVal === toVal) {
      setError('Departure and destination stations cannot be the same.');
      return;
    }

    const today = getTodayInputValue();
    if (depDateVal < today) {
      setError('Journey date cannot be in the past.');
      return;
    }
    if (returnFlag && retDateVal <= depDateVal) {
      setError('Return date must be after the departure date.');
      return;
    }

    setError('');
    setSearching(true);
    setHasSearched(true);
    setExpandedCard(null);

    const endpoint = mode === 'train' ? '/fetch-trains' : '/fetch-metro';

    try {
      if (returnFlag) {
        const [outRes, inRes] = await Promise.all([
          api.get(endpoint, { params: { from: fromVal, to: toVal, date: depDateVal } }),
          api.get(endpoint, { params: { from: toVal, to: fromVal, date: retDateVal } }),
        ]);
        setOutboundResults(Array.isArray(outRes.data) ? outRes.data : []);
        setReturnResults(Array.isArray(inRes.data) ? inRes.data : []);
      } else {
        const res = await api.get(endpoint, {
          params: { from: fromVal, to: toVal, date: depDateVal },
        });
        setOutboundResults(Array.isArray(res.data) ? res.data : []);
        setReturnResults([]);
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to search routes.'));
      setOutboundResults([]);
      setReturnResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    executeSearch(departureStation, destinationStation, departureDate, returnDate, isReturn);
  };

  const handleSwapStations = () => {
    setDepartureStation(destinationStation);
    setDestinationStation(departureStation);
  };

  const handleModeSwitch = (newMode) => {
    if (newMode === mode) return;
    setMode(newMode);
    setDepartureStation('');
    setDestinationStation('');
    setOutboundResults([]);
    setReturnResults([]);
    setHasSearched(false);
    setExpandedCard(null);
    setError('');
  };

  const handleQuickExplore = (route) => {
    setDepartureStation(route.origin);
    setDestinationStation(route.destination);
    const chosenDate = departureDate || getTomorrowInputValue();
    setDepartureDate(chosenDate);
    executeSearch(route.origin, route.destination, chosenDate, returnDate, false);
    setIsReturn(false);
    setTimeout(() => {
      document.getElementById('rc-results-anchor')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleBookRoute = (route, legType) => {
    const legFrom = legType === 'return' ? destinationStation : departureStation;
    const legTo = legType === 'return' ? departureStation : destinationStation;
    const legDate = legType === 'return' ? returnDate : departureDate;

    setBookingDraft({
      mode,
      from: route.searchOrigin || legFrom || route.origin,
      to: route.searchDestination || legTo || route.destination,
      journeyDate: legDate || getTomorrowInputValue(),
    });

    if (!userId) {
      navigate('/auth');
      return;
    }

    const params = new URLSearchParams({
      from: route.searchOrigin || legFrom || route.origin,
      to: route.searchDestination || legTo || route.destination,
      date: legDate || getTomorrowInputValue(),
    });
    navigate(`/book-${mode}/${route._id}?${params.toString()}`);
  };

  const allCombinedCount = outboundResults.length + returnResults.length;

  const destinationOptions = useMemo(
    () => stations.filter((s) => s !== departureStation),
    [stations, departureStation]
  );

  const renderRouteCard = (r, legType) => {
    const cardKey = `${legType}-${r._id}`;
    const isExpanded = expandedCard === cardKey;
    const serviceName = r.trainName || r.metroName;
    const serviceNumber = r.trainNumber || r.metroNumber;
    const fromLabel = r.searchOrigin || (legType === 'return' ? destinationStation : departureStation) || r.origin;
    const toLabel = r.searchDestination || (legType === 'return' ? departureStation : destinationStation) || r.destination;
    const duration = r.durationLabel || calcDuration(r.departureTime, r.arrivalTime);
    const stopsToShow = Array.isArray(r.segmentStops) && r.segmentStops.length > 0 ? r.segmentStops : r.stops || [];
    const avail = typeof r.availableSeats === 'number' ? r.availableSeats : r.totalSeats;
    const lowSeats = avail > 0 && avail <= 20;
    const soldOut = avail <= 0;
    const notRunning = r.runsOnSelectedDate === false;
    const departed = r.departedToday === true;
    const blocked = soldOut || notRunning || departed;
    const headlineShort = r.classFares?.[r.headlineClass]?.label?.match(/\(([^)]+)\)/)?.[1] || (mode === 'metro' ? 'STD' : 'SL');
    const live = r.liveStatus;

    return (
      <article className={`rc-route-card ${mode}`} key={cardKey}>
        <div className="rc-route-main">
          <div className="rc-route-identity">
            <div className="rc-route-badges">
              <span className={`rc-badge rc-badge-${mode}`}>
                {mode === 'train' ? <TrainIcon size={13} /> : <MetroIcon size={13} />}
                #{serviceNumber}
              </span>
              {r.trainCategory && mode === 'train' && (
                <span className="rc-badge rc-badge-violet">
                  {r.trainCategory.replace('_', ' ')}
                </span>
              )}
              {isReturn && (
                <span className={`rc-badge ${legType === 'outbound' ? 'rc-badge-train' : 'rc-badge-amber'}`}>
                  {legType === 'outbound' ? 'Outbound' : 'Return Leg'}
                </span>
              )}
              <span
                className={`rc-badge ${
                  notRunning || departed || soldOut
                    ? 'rc-badge-cancelled'
                    : lowSeats
                    ? 'rc-badge-amber'
                    : 'rc-badge-confirmed'
                }`}
              >
                {notRunning
                  ? `Runs ${r.runningDaysLabel}`
                  : departed
                  ? 'Departed today'
                  : soldOut
                  ? 'Sold out'
                  : `${avail} seats left`}
              </span>
            </div>
            <h3>{serviceName}</h3>
            <p className="rc-route-stops-preview">
              {stopsToShow.length > 2
                ? `${stopsToShow.length} stops · via ${stopsToShow
                    .slice(1, -1)
                    .slice(0, 2)
                    .map((s) => s.station || s)
                    .join(', ')}${stopsToShow.length > 4 ? '…' : ''}`
                : 'Direct non-stop service'}
              {r.runningDaysLabel && ` · ${r.runningDaysLabel}`}
            </p>
            {live && (
              <p className={`rc-live-status-line ${live.state}`}>
                <i className="rc-live-dot" />
                <strong>{live.badge}:</strong> {live.message}
              </p>
            )}
          </div>

          <div className="rc-route-timeline">
            <div className="rc-time-block">
              <strong className="rc-mono">{r.departureTime}</strong>
              <span>{fromLabel}</span>
            </div>
            <div className="rc-timeline-track">
              <span className="rc-duration-pill">
                <ClockIcon size={12} />
                {duration || 'Scheduled'}
              </span>
              <div className="rc-track-line">
                <i className="rc-track-dot" />
                <span className="rc-track-dash" />
                <i className="rc-track-dot end" />
              </div>
              {r.distanceKm > 0 && <small>{r.distanceKm} km</small>}
            </div>
            <div className="rc-time-block end">
              <strong className="rc-mono">
                {r.arrivalTime}
                {r.dayOffset > 0 && <em className="rc-day-plus">+{r.dayOffset}d</em>}
              </strong>
              <span>{toLabel}</span>
            </div>
          </div>

          <div className="rc-route-price-col">
            <div className="rc-price-display">
              <small>{headlineShort} starts at</small>
              <strong>{formatCurrency(r.segmentPrice ?? r.basePrice)}</strong>
            </div>
            <button
              type="button"
              className={`rc-btn ${mode === 'metro' ? 'rc-btn-emerald' : 'rc-btn-primary'}`}
              disabled={blocked}
              onClick={() => handleBookRoute(r, legType)}
            >
              {notRunning
                ? 'Not Running'
                : departed
                ? 'Departed'
                : soldOut
                ? 'Full'
                : userId
                ? 'Book Ticket'
                : 'Sign in to Book'}
              {!blocked && <ArrowRightIcon size={15} />}
            </button>
          </div>
        </div>

        <div className="rc-route-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="rc-stops-toggle"
              onClick={() => setExpandedCard(isExpanded ? null : cardKey)}
            >
              {isExpanded ? 'Hide route stops ▲' : `View all ${stopsToShow.length} stops ▼`}
            </button>
            {mode === 'train' && (
              <button
                type="button"
                className="rc-stops-toggle"
                style={{ color: '#6ee7b7' }}
                onClick={() => navigate(`/track/${serviceNumber}`)}
              >
                Track on Map →
              </button>
            )}
          </div>
          <span className="rc-full-route-note">
            Full line: {r.origin} → {r.destination}
          </span>
        </div>

        {isExpanded && (
          <div className="rc-stops-drawer">
            {stopsToShow.map((stop, idx) => (
              <div className="rc-stop-row" key={`${stop.station || stop}-${idx}`}>
                <span className={`rc-stop-node ${idx === 0 || idx === stopsToShow.length - 1 ? 'terminal' : ''}`} />
                <div className="rc-stop-info">
                  <strong>{stop.station || stop}</strong>
                  {stop.day > 1 && <span className="rc-day-chip">Day {stop.day}</span>}
                  {typeof stop.distanceFromOrigin === 'number' && (
                    <small>{stop.distanceFromOrigin} km</small>
                  )}
                </div>
                <div className="rc-stop-times rc-mono">
                  {stop.arrivalTime && <span>Arr {stop.arrivalTime}</span>}
                  {stop.departureTime && <span>Dep {stop.departureTime}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="rc-landing">
      <section className="rc-hero">
        <div className="rc-hero-bg" />
        <div className="rc-container rc-hero-content">
          <div className="rc-hero-top">
            <div className="rc-mode-switcher" role="tablist" aria-label="Travel mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'train'}
                className={mode === 'train' ? 'active train' : ''}
                onClick={() => handleModeSwitch('train')}
              >
                <TrainIcon size={17} />
                <span>Trains</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'metro'}
                className={mode === 'metro' ? 'active metro' : ''}
                onClick={() => handleModeSwitch('metro')}
              >
                <MetroIcon size={17} />
                <span>Metro</span>
              </button>
            </div>

            <div className="rc-live-pill">
              <span className="rc-live-dot" />
              <span>
                {networkCounts.trains} IR Trains · {networkCounts.metros} Metro Lines ·{' '}
                {networkCounts.stations} Stations
                {liveClock ? ` · ${liveClock}` : ''}
              </span>
            </div>
          </div>

          <div className="rc-hero-heading">
            <h1>
              Smart rail &amp; metro travel,{' '}
              <span className={mode === 'metro' ? 'text-emerald-grad' : 'text-cyan-grad'}>
                booked in seconds.
              </span>
            </h1>
            <p>
              Real-time MongoDB schedules, accurate stop-to-stop distance pricing, and live seat
              allocation across express railways and city metro networks.
            </p>
          </div>

          <form className="rc-search-box rc-card" onSubmit={handleSearchSubmit}>
            <div className="rc-search-top-row">
              <label className="rc-switch-label">
                <input
                  type="checkbox"
                  checked={isReturn}
                  onChange={(e) => {
                    setIsReturn(e.target.checked);
                    if (!e.target.checked) setReturnDate('');
                  }}
                />
                <span className="rc-switch-track" />
                <span>Round trip (return journey)</span>
              </label>
              <span className="rc-search-hint">
                Showing {stations.length} active {mode} station{stations.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className={`rc-search-grid ${isReturn ? 'with-return' : ''}`}>
              <div className="rc-field">
                <label htmlFor="departureSelect">From</label>
                <select
                  id="departureSelect"
                  className="rc-select"
                  value={departureStation}
                  onChange={(e) => setDepartureStation(e.target.value)}
                  disabled={loadingInit}
                >
                  <option value="">{loadingInit ? 'Loading stations...' : 'Select origin'}</option>
                  {stations.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                className="rc-swap-btn"
                onClick={handleSwapStations}
                title="Swap stations"
                aria-label="Swap departure and destination"
              >
                <SwapIcon size={17} />
              </button>

              <div className="rc-field">
                <label htmlFor="destinationSelect">To</label>
                <select
                  id="destinationSelect"
                  className="rc-select"
                  value={destinationStation}
                  onChange={(e) => setDestinationStation(e.target.value)}
                  disabled={loadingInit}
                >
                  <option value="">
                    {loadingInit ? 'Loading stations...' : 'Select destination'}
                  </option>
                  {destinationOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rc-field">
                <label htmlFor="journeyDateInput">Journey Date</label>
                <input
                  id="journeyDateInput"
                  type="date"
                  min={getTodayInputValue()}
                  className="rc-input"
                  value={departureDate}
                  onChange={(e) => setDepartureDate(e.target.value)}
                />
              </div>

              {isReturn && (
                <div className="rc-field">
                  <label htmlFor="returnDateInput">Return Date</label>
                  <input
                    id="returnDateInput"
                    type="date"
                    min={departureDate || getTodayInputValue()}
                    className="rc-input"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                  />
                </div>
              )}

              <button
                type="submit"
                className={`rc-btn rc-btn-lg rc-search-submit ${
                  mode === 'metro' ? 'rc-btn-emerald' : 'rc-btn-primary'
                }`}
                disabled={searching || loadingInit}
              >
                <SearchIcon size={17} />
                <span>{searching ? 'Searching...' : `Search ${mode === 'train' ? 'Trains' : 'Metro'}`}</span>
              </button>
            </div>

            {error && (
              <div style={{ marginTop: 14 }}>
                <AlertBanner type="error" message={error} onClose={() => setError('')} />
              </div>
            )}
          </form>
        </div>
      </section>

      <section className="rc-content-section" id="rc-results-anchor">
        <div className="rc-container">
          {searching ? (
            <Spinner label={`Searching live ${mode} routes...`} />
          ) : hasSearched ? (
            <div>
              <div className="rc-section-head">
                <div>
                  <h2>
                    {allCombinedCount > 0
                      ? `${allCombinedCount} Available ${mode === 'train' ? 'Train' : 'Metro'} Option${
                          allCombinedCount === 1 ? '' : 's'
                        }`
                      : `No ${mode === 'train' ? 'Trains' : 'Metro Routes'} Found`}
                  </h2>
                  <p>
                    {departureStation} → {destinationStation}
                    {isReturn && returnDate ? ` (Round trip)` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="rc-btn rc-btn-ghost rc-btn-sm"
                  onClick={() => {
                    setHasSearched(false);
                    setOutboundResults([]);
                    setReturnResults([]);
                  }}
                >
                  Browse All {mode === 'train' ? 'Trains' : 'Metros'}
                </button>
              </div>

              {allCombinedCount === 0 ? (
                <EmptyState
                  icon={mode === 'train' ? <TrainIcon size={28} /> : <MetroIcon size={28} />}
                  title={`No direct ${mode} serves this segment`}
                  description={`We couldn't find a ${mode} running from ${departureStation} to ${destinationStation}. Try reversing the direction or browsing available routes below.`}
                  actionLabel="View All Active Routes"
                  onAction={() => {
                    setHasSearched(false);
                    setOutboundResults([]);
                    setReturnResults([]);
                  }}
                />
              ) : (
                <div className="rc-results-stack">
                  {outboundResults.map((r) => renderRouteCard(r, 'outbound'))}
                  {returnResults.map((r) => renderRouteCard(r, 'return'))}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="rc-section-head">
                <div>
                  <h2>
                    Active {mode === 'train' ? 'Express Trains' : 'City Metro Lines'}
                  </h2>
                  <p>
                    Live routes directly from the database — pick any service to check segment fares
                    and book seats.
                  </p>
                </div>
              </div>

              {loadingInit ? (
                <Spinner label={`Loading active ${mode} routes...`} />
              ) : allModeRoutes.length === 0 ? (
                <EmptyState
                  icon={mode === 'train' ? <TrainIcon size={28} /> : <MetroIcon size={28} />}
                  title={`No ${mode} routes available yet`}
                  description="An administrator can add new routes and intermediate stops from the Admin Console."
                />
              ) : (
                <div className="rc-explore-grid">
                  {allModeRoutes.map((route) => {
                    const name = route.trainName || route.metroName;
                    const number = route.trainNumber || route.metroNumber;
                    const stops = getStopNames(route);
                    return (
                      <div
                        key={route._id}
                        className={`rc-explore-card rc-card ${mode}`}
                        onClick={() => handleQuickExplore(route)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => e.key === 'Enter' && handleQuickExplore(route)}
                      >
                        <div className="rc-explore-top">
                          <span className={`rc-badge rc-badge-${mode}`}>
                            {mode === 'train' ? <TrainIcon size={13} /> : <MetroIcon size={13} />}
                            #{number}
                          </span>
                          <span className="rc-explore-price">
                            {formatCurrency(route.basePrice)}
                          </span>
                        </div>
                        <h3>{name}</h3>
                        <div className="rc-explore-route">
                          <span>{route.origin}</span>
                          <ArrowRightIcon size={14} />
                          <span>{route.destination}</span>
                        </div>
                        <div className="rc-explore-meta">
                          <span className="rc-mono">
                            {route.departureTime} – {route.arrivalTime}
                            {route.dayOffset > 0 ? ` (+${route.dayOffset}d)` : ''}
                          </span>
                          <span>{route.durationLabel || 'Daily'}</span>
                          <span>{route.totalDistanceKm ? `${route.totalDistanceKm} km` : `${stops.length} stops`}</span>
                        </div>
                        {route.liveStatus && (
                          <div className={`rc-live-status-line ${route.liveStatus.state}`}>
                            <i className="rc-live-dot" />
                            <span>{route.liveStatus.badge} · {route.liveStatus.message}</span>
                          </div>
                        )}
                        <div className="rc-explore-cta">
                          <span>Search &amp; check seats</span>
                          <ArrowRightIcon size={15} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default LandingPage;
