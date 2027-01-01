import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import '../styles/LiveTrack.css';
import api, { getErrorMessage } from '../api';
import LiveTrainMap from '../components/LiveTrainMap';
import { AlertBanner, EmptyState, Spinner } from '../components/UI';
import { ArrowRightIcon, ClockIcon, SearchIcon, TrainIcon } from '../components/Icons';

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Keyless official Google Maps embed URL rendered directly INSIDE the app (never opens an outside tab!)
function buildGoogleMapsEmbedUrl({ stops, focusStation }) {
  if (focusStation && typeof focusStation.lat === 'number' && typeof focusStation.lng === 'number') {
    const q = encodeURIComponent(`${focusStation.station} railway station India`);
    return `https://maps.google.com/maps?q=${q}&ll=${focusStation.lat},${focusStation.lng}&z=13&output=embed`;
  }
  const valid = (stops || []).filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number');
  if (valid.length < 2) return null;
  const origin = `${valid[0].lat},${valid[0].lng}`;
  const dest = `${valid[valid.length - 1].lat},${valid[valid.length - 1].lng}`;
  return `https://maps.google.com/maps?saddr=${encodeURIComponent(origin)}&daddr=${encodeURIComponent(dest)}&z=6&output=embed`;
}

const LiveTrack = () => {
  const { trainNumber: paramTrainNo } = useParams();
  const navigate = useNavigate();

  // Map view mode: 'interactive' (Leaflet + OpenStreetMap/Satellite/Terrain + OpenRailwayMap) | 'google' (Embedded in-app Google Maps!)
  const [mapEngine, setMapEngine] = useState('interactive');
  const [mapStyle, setMapStyle] = useState('dark'); // dark | light | satellite | terrain
  const [showRailTracks, setShowRailTracks] = useState(true);

  const [searchMode, setSearchMode] = useState('train');
  const [query, setQuery] = useState('');
  const [trainList, setTrainList] = useState([]);
  const [filteredTrains, setFilteredTrains] = useState([]);

  const [selectedTrainNo, setSelectedTrainNo] = useState(paramTrainNo || '');
  const [tracking, setTracking] = useState(null);
  const [pnrBooking, setPnrBooking] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Genuine device GPS onboard tracking
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [deviceGps, setDeviceGps] = useState(null);
  const [gpsError, setGpsError] = useState('');
  const gpsWatchRef = useRef(null);

  const [autoRefresh, setAutoRefresh] = useState(true);
  const [countdown, setCountdown] = useState(25);
  const [focusedStop, setFocusedStop] = useState(null);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [centerTrainTrigger, setCenterTrainTrigger] = useState(0);
  const [showApiHelp, setShowApiHelp] = useState(false);
  const [providerStatus, setProviderStatus] = useState(null);
  const [testingApi, setTestingApi] = useState(false);
  const refreshTimerRef = useRef(null);

  const checkLiveApiProvider = async () => {
    setTestingApi(true);
    try {
      const res = await api.get('/tracking/provider');
      setProviderStatus(res.data?.provider || null);
      if (selectedTrainNo) {
        await fetchLiveTracking(selectedTrainNo, true);
      }
    } catch {
      setProviderStatus({ id: 'error', label: 'Unable to reach backend /tracking/provider' });
    } finally {
      setTestingApi(false);
    }
  };

  useEffect(() => {
    const loadDirectory = async () => {
      try {
        const res = await api.get('/tracking/search');
        const list = Array.isArray(res.data) ? res.data : [];
        setTrainList(list);
        setFilteredTrains(list);
        if (!paramTrainNo && list.length > 0 && !selectedTrainNo) {
          setSelectedTrainNo(list[0].trainNumber);
        }
      } catch {
        try {
          const fallbackRes = await api.get('/fetch-trains');
          const list = (Array.isArray(fallbackRes.data) ? fallbackRes.data : []).map((t) => ({
            _id: t._id,
            trainNumber: t.trainNumber,
            trainName: t.trainName,
            trainCategory: t.trainCategory || 'superfast',
            origin: t.origin,
            destination: t.destination,
            departureTime: t.departureTime,
            arrivalTime: t.arrivalTime,
            runningDaysLabel: t.runningDaysLabel || 'Daily',
            stopsCount: Array.isArray(t.stops) ? t.stops.length : 0,
          }));
          setTrainList(list);
          setFilteredTrains(list);
          if (!paramTrainNo && list.length > 0 && !selectedTrainNo) {
            setSelectedTrainNo(list[0].trainNumber);
          }
        } catch {
          // surfaced cleanly by fetch error banner
        }
      }
    };
    loadDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (paramTrainNo && paramTrainNo !== selectedTrainNo) {
      setSelectedTrainNo(paramTrainNo);
      setPnrBooking(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramTrainNo]);

  useEffect(() => {
    if (searchMode !== 'train') return;
    const q = query.trim().toLowerCase();
    if (!q) {
      setFilteredTrains(trainList);
      return;
    }
    setFilteredTrains(
      trainList.filter((t) =>
        `${t.trainNumber} ${t.trainName} ${t.origin} ${t.destination}`.toLowerCase().includes(q)
      )
    );
  }, [query, trainList, searchMode]);

  const fetchLiveTracking = useCallback(async (trainNo, silent = false) => {
    if (!trainNo) return;
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await api.get(`/tracking/train/${encodeURIComponent(trainNo)}`);
      setTracking(res.data);
      setCountdown(res.data?.refreshIntervalSeconds || 25);
    } catch (err) {
      const msg = getErrorMessage(err, 'Unable to fetch live train tracking data.');
      setError(
        err?.response?.status === 404 && msg === 'API endpoint not found'
          ? 'The backend server needs a restart to load live tracking routes (`cd server && npm run dev`).'
          : msg
      );
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedTrainNo) fetchLiveTracking(selectedTrainNo, false);
  }, [selectedTrainNo, fetchLiveTracking]);

  useEffect(() => {
    if (!autoRefresh || !selectedTrainNo) return;
    refreshTimerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          fetchLiveTracking(selectedTrainNo, true);
          return tracking?.refreshIntervalSeconds || 25;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(refreshTimerRef.current);
  }, [autoRefresh, selectedTrainNo, fetchLiveTracking, tracking?.refreshIntervalSeconds]);

  // Genuine onboard phone GPS
  useEffect(() => {
    if (!gpsEnabled) {
      if (gpsWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
        gpsWatchRef.current = null;
      }
      setDeviceGps(null);
      return;
    }
    if (!navigator.geolocation) {
      setGpsError('Your browser does not support GPS geolocation.');
      setGpsEnabled(false);
      return;
    }
    setGpsError('');
    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const speedMs = position.coords.speed;
        const speedKmph =
          typeof speedMs === 'number' && !Number.isNaN(speedMs) && speedMs >= 0
            ? Math.round(speedMs * 3.6)
            : null;
        const heading =
          typeof position.coords.heading === 'number' && !Number.isNaN(position.coords.heading)
            ? position.coords.heading
            : 0;

        let nearestStation = null;
        let nearestKm = null;
        for (const s of tracking?.stops || []) {
          if (typeof s.lat === 'number' && typeof s.lng === 'number') {
            const d = haversineKm(lat, lng, s.lat, s.lng);
            if (nearestKm === null || d < nearestKm) {
              nearestKm = Number(d.toFixed(1));
              nearestStation = s.station;
            }
          }
        }
        setDeviceGps({
          lat,
          lng,
          speedKmph,
          heading,
          nearestStation,
          nearestKm,
          updatedAt: new Date().toISOString(),
        });
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Location permission denied. Allow location access in your browser to use Onboard GPS.'
            : 'Unable to read device GPS signal right now.'
        );
        setGpsEnabled(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => {
      if (gpsWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
        gpsWatchRef.current = null;
      }
    };
  }, [gpsEnabled, tracking?.stops]);

  const handleSelectTrain = (trainNo) => {
    setPnrBooking(null);
    setSelectedTrainNo(trainNo);
    setFocusedStop(null);
    navigate(`/track/${trainNo}`, { replace: true });
  };

  const handleSearchSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmed = query.trim();
    if (!trimmed) return;

    if (searchMode === 'pnr') {
      setLoading(true);
      try {
        const res = await api.get(`/tracking/pnr/${encodeURIComponent(trimmed)}`);
        const data = res.data;
        if (data.booking) setPnrBooking(data.booking);
        if (data.tracking?.train?.trainNumber) {
          setTracking(data.tracking);
          setSelectedTrainNo(data.tracking.train.trainNumber);
          navigate(`/track/${data.tracking.train.trainNumber}`, { replace: true });
        } else if (data.message) {
          setError(data.message);
        }
      } catch (err) {
        setError(getErrorMessage(err, 'PNR lookup failed.'));
      } finally {
        setLoading(false);
      }
      return;
    }

    const exactNo = trainList.find((t) => t.trainNumber === trimmed);
    if (exactNo) handleSelectTrain(exactNo.trainNumber);
    else if (filteredTrains.length > 0) handleSelectTrain(filteredTrains[0].trainNumber);
    else handleSelectTrain(trimmed);
  };

  const statusTone = (status = '') => {
    const s = status.toLowerCase();
    if (s.includes('on time') || s.includes('on schedule')) return 'rc-badge-confirmed';
    if (s.includes('delay') || s.includes('cancel')) return 'rc-badge-cancelled';
    if (s.includes('halt') || s.includes('boarding') || s.includes('reschedul')) return 'rc-badge-amber';
    return 'rc-badge-train';
  };

  const coordsCount = (tracking?.stops || []).filter(
    (s) => typeof s.lat === 'number' && typeof s.lng === 'number'
  ).length;

  const googleEmbedUrl = useMemo(
    () =>
      buildGoogleMapsEmbedUrl({
        stops: tracking?.stops || [],
        focusStation: focusedStop,
      }),
    [tracking?.stops, focusedStop]
  );

  return (
    <div className="rc-page-shell rc-track-page">
      <div className="rc-container">
        {/* Header */}
        <div className="rc-page-header rc-track-header">
          <div>
            <div className="rc-track-eyebrow">
              <span className={`rc-live-dot ${tracking?.liveAvailable || gpsEnabled ? '' : 'offline'}`} />
              <span>
                {gpsEnabled
                  ? 'ONBOARD DEVICE GPS ACTIVE'
                  : tracking?.liveAvailable
                  ? `LIVE GPS FEED · ${tracking.provider}`
                  : `VERIFIED TIMETABLE MODE · ${tracking?.istTime || 'IST'}`}
              </span>
            </div>
            <h1>Live Train Tracking</h1>
            <p>
              Real Indian Railways routes &amp; stations on integrated OpenStreetMap, Satellite,
              Terrain, OpenRailwayMap tracks, and embedded Google Maps — all inside the app.
            </p>
          </div>

          <div className="rc-track-head-controls">
            <button
              type="button"
              className={`rc-btn rc-btn-sm ${gpsEnabled ? 'rc-btn-emerald' : 'rc-btn-ghost'}`}
              onClick={() => {
                setMapEngine('interactive');
                setGpsEnabled((prev) => !prev);
              }}
            >
              {gpsEnabled ? 'Stop Onboard GPS' : 'Use My GPS (Onboard)'}
            </button>
            <button
              type="button"
              className={`rc-btn rc-btn-sm ${autoRefresh ? 'rc-btn-emerald' : 'rc-btn-ghost'}`}
              onClick={() => setAutoRefresh((prev) => !prev)}
            >
              {autoRefresh ? `Auto-refresh ${countdown}s` : 'Auto-refresh Paused'}
            </button>
            <button
              type="button"
              className="rc-btn rc-btn-primary rc-btn-sm"
              disabled={loading || !selectedTrainNo}
              onClick={() => fetchLiveTracking(selectedTrainNo, false)}
            >
              Refresh Now
            </button>
          </div>
        </div>

        {/* Search Panel */}
        <form className="rc-card rc-track-search-bar" onSubmit={handleSearchSubmit}>
          <div className="rc-track-search-tabs">
            <button
              type="button"
              className={searchMode === 'train' ? 'active' : ''}
              onClick={() => {
                setSearchMode('train');
                setQuery('');
                setError('');
              }}
            >
              Train No / Name
            </button>
            <button
              type="button"
              className={searchMode === 'pnr' ? 'active' : ''}
              onClick={() => {
                setSearchMode('pnr');
                setQuery('');
                setError('');
              }}
            >
              PNR Number
            </button>
          </div>

          <div className="rc-track-search-input-wrap">
            <SearchIcon size={18} />
            <input
              type="text"
              className="rc-input"
              placeholder={
                searchMode === 'pnr'
                  ? 'Enter RailConnect PNR (e.g. IR...) or 10-digit IR PNR'
                  : 'Search train number or name (e.g. 12622, Rajdhani, Godavari)...'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <button type="submit" className="rc-btn rc-btn-primary" disabled={loading}>
            Track Train
          </button>
        </form>

        {/* Quick-Pick Chips */}
        <div className="rc-track-chips">
          {(searchMode === 'train' ? filteredTrains : trainList).map((t) => (
            <button
              type="button"
              key={t.trainNumber}
              className={`rc-track-chip ${selectedTrainNo === t.trainNumber ? 'active' : ''}`}
              onClick={() => handleSelectTrain(t.trainNumber)}
            >
              <TrainIcon size={13} />
              <span className="rc-mono">#{t.trainNumber}</span>
              <strong>
                {t.trainName.replace(' Superfast Express', ' Exp').replace(' Express', ' Exp')}
              </strong>
            </button>
          ))}
        </div>

        <AlertBanner type="error" message={error} onClose={() => setError('')} />
        <AlertBanner type="error" message={gpsError} onClose={() => setGpsError('')} />

        {pnrBooking && (
          <div className="rc-alert rc-alert-info">
            <span>
              <strong>PNR {pnrBooking.pnr}:</strong> {pnrBooking.trainName} (#{pnrBooking.trainNumber}) ·{' '}
              {pnrBooking.StartStation} → {pnrBooking.destinationStation} · Seats:{' '}
              {pnrBooking.seats || '—'} · Status: {pnrBooking.bookingStatus}
            </span>
          </div>
        )}

        {tracking && !tracking.liveAvailable && !gpsEnabled && (
          <div className="rc-track-info-strip">
            <div>
              <strong>Real Timetable Tracking Active ({tracking.istTime})</strong>
              <small>
                {tracking.statusMessage}. Live delay &amp; real-time GPS require an external API
                key in <code>server/.env</code>.
              </small>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="rc-badge rc-badge-train">Timetable IST</span>
              <button
                type="button"
                className="rc-btn rc-btn-ghost rc-btn-sm"
                onClick={() => setShowApiHelp((v) => !v)}
              >
                {showApiHelp ? 'Hide Setup' : 'Connect Live API'}
              </button>
            </div>
          </div>
        )}

        {showApiHelp && (
          <div className="rc-card rc-api-setup-panel">
            <div className="rc-api-setup-head">
              <div>
                <h3>Connect Genuine Live Delay &amp; GPS API</h3>
                <p>
                  RailConnect never fakes delays or GPS coordinates. Add one key to{' '}
                  <code>server/.env</code> — the server reloads automatically with <code>nodemon</code>:
                </p>
              </div>
              <button
                type="button"
                className="rc-btn rc-btn-primary rc-btn-sm"
                disabled={testingApi}
                onClick={checkLiveApiProvider}
              >
                {testingApi ? 'Checking...' : 'Test Connection'}
              </button>
            </div>
            <div className="rc-api-setup-grid">
              <div>
                <strong>Option 1 — RailRadar (Free tier)</strong>
                <pre className="rc-mono">RAILRADAR_API_KEY=rg_your_key_here</pre>
              </div>
              <div>
                <strong>Option 2 — RapidAPI IRCTC</strong>
                <pre className="rc-mono">
                  RAPIDAPI_KEY=your_rapidapi_key_here{'\n'}RAPIDAPI_IRCTC_HOST=irctc1.p.rapidapi.com
                </pre>
              </div>
            </div>
            {providerStatus && (
              <p className="rc-api-setup-status">
                Status:{' '}
                <strong style={{ color: providerStatus.id === 'none' || providerStatus.id === 'error' ? '#fcd34d' : '#6ee7b7' }}>
                  {providerStatus.label}
                </strong>
              </p>
            )}
          </div>
        )}

        {loading && !tracking ? (
          <Spinner label="Fetching real train route and tracking status..." />
        ) : !tracking ? (
          <EmptyState
            icon={<TrainIcon size={28} />}
            title="Select a train to track"
            description="Pick any Indian Railways train above or search by train number, name, or PNR."
          />
        ) : (
          <div className="rc-track-workspace">
            {/* Map & Timeline */}
            <div className="rc-track-map-col">
              <div className="rc-card rc-map-card">
                <div className="rc-map-toolbar">
                  {/* Switch between Interactive Leaflet Map & In-App Google Maps Embed */}
                  <div className="rc-map-engine-switch">
                    <button
                      type="button"
                      className={mapEngine === 'interactive' ? 'active' : ''}
                      onClick={() => setMapEngine('interactive')}
                    >
                      Interactive Rail Map
                    </button>
                    <button
                      type="button"
                      className={mapEngine === 'google' ? 'active' : ''}
                      onClick={() => setMapEngine('google')}
                    >
                      Google Maps View
                    </button>
                  </div>

                  {mapEngine === 'interactive' ? (
                    <>
                      <div className="rc-map-style-switch">
                        {[
                          { key: 'dark', label: 'Dark' },
                          { key: 'light', label: 'Street' },
                          { key: 'satellite', label: 'Satellite' },
                          { key: 'terrain', label: 'Terrain' },
                        ].map((s) => (
                          <button
                            type="button"
                            key={s.key}
                            className={mapStyle === s.key ? 'active' : ''}
                            onClick={() => setMapStyle(s.key)}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>

                      <div className="rc-map-btns">
                        <button
                          type="button"
                          className={`rc-btn rc-btn-sm ${showRailTracks ? 'rc-btn-emerald' : 'rc-btn-ghost'}`}
                          onClick={() => setShowRailTracks((v) => !v)}
                        >
                          {showRailTracks ? 'Tracks: ON' : 'Tracks: OFF'}
                        </button>
                        {(tracking.currentPosition || deviceGps) && (
                          <button
                            type="button"
                            className="rc-btn rc-btn-primary rc-btn-sm"
                            onClick={() => setCenterTrainTrigger((n) => n + 1)}
                          >
                            Center Train
                          </button>
                        )}
                        <button
                          type="button"
                          className="rc-btn rc-btn-ghost rc-btn-sm"
                          onClick={() => setFitTrigger((n) => n + 1)}
                        >
                          Fit Route
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="rc-map-btns">
                      {focusedStop && (
                        <button
                          type="button"
                          className="rc-btn rc-btn-ghost rc-btn-sm"
                          onClick={() => setFocusedStop(null)}
                        >
                          Show Full Route
                        </button>
                      )}
                      <span className="rc-badge rc-badge-confirmed">Embedded In-App</span>
                    </div>
                  )}
                </div>

                {mapEngine === 'interactive' ? (
                  <LiveTrainMap
                    tracking={tracking}
                    mapStyle={mapStyle}
                    showRailTracks={showRailTracks}
                    deviceGps={deviceGps}
                    focusedStop={focusedStop}
                    fitTrigger={fitTrigger}
                    centerTrainTrigger={centerTrainTrigger}
                  />
                ) : (
                  <div className="rc-gmap-embed-wrap">
                    {googleEmbedUrl ? (
                      <iframe
                        key={googleEmbedUrl}
                        title={`Google Maps Route - ${tracking.train.trainName}`}
                        src={googleEmbedUrl}
                        className="rc-gmap-iframe"
                        loading="lazy"
                        allowFullScreen
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    ) : (
                      <div className="rc-map-empty-overlay">
                        <strong>Google Maps route unavailable</strong>
                        <span>Station coordinates are required to render the route.</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="rc-map-legend-bar">
                  <div className="rc-map-legend">
                    <span>
                      <i style={{ background: '#10b981' }} /> Completed
                    </span>
                    <span>
                      <i style={{ background: '#38bdf8' }} /> Remaining
                    </span>
                    <span>
                      <i style={{ background: '#f59e0b' }} />{' '}
                      {tracking.liveAvailable ? 'Current Stop' : 'Scheduled Position (IST)'}
                    </span>
                    <small className="rc-mono">
                      {coordsCount}/{tracking.stops.length} real stops plotted
                    </small>
                  </div>
                  <small style={{ color: 'var(--text-muted)' }}>
                    {mapEngine === 'google'
                      ? focusedStop
                        ? `Focused: ${focusedStop.station}`
                        : `Route: ${tracking.train.origin} → ${tracking.train.destination}`
                      : 'Click any station below to zoom'}
                  </small>
                </div>
              </div>

              {/* Station Timeline */}
              <div className="rc-card rc-timeline-card">
                <div className="rc-timeline-head">
                  <div>
                    <h3>Station Timetable &amp; Route Progress</h3>
                    <p>
                      Click any station to focus it right inside the{' '}
                      {mapEngine === 'google' ? 'Google Maps view' : 'interactive map'} ·{' '}
                      {tracking.train.totalDistanceKm} km · {tracking.train.durationLabel} ·{' '}
                      {tracking.train.runningDaysLabel}
                    </p>
                  </div>
                </div>

                <div className="rc-station-timeline">
                  {tracking.stops.map((stop, idx) => (
                    <button
                      type="button"
                      key={`${stop.station}-${idx}`}
                      className={`rc-tl-row ${stop.status}`}
                      onClick={() => setFocusedStop({ ...stop, _clickTs: Date.now() })}
                    >
                      <div className="rc-tl-rail">
                        <span className="rc-tl-line top" />
                        <span className="rc-tl-node" />
                        <span className="rc-tl-line bottom" />
                      </div>

                      <div className="rc-tl-main">
                        <div className="rc-tl-title">
                          <strong>{stop.station}</strong>
                          <span className="rc-day-chip">Day {stop.day}</span>
                          {stop.platform ? (
                            <span className="rc-badge rc-badge-confirmed">Live PF {stop.platform}</span>
                          ) : stop.usualPlatform ? (
                            <span className="rc-badge rc-badge-train">Usual PF {stop.usualPlatform}</span>
                          ) : null}
                          {typeof stop.delayMinutes === 'number' && (
                            <span
                              className={`rc-badge ${
                                stop.delayMinutes > 5 ? 'rc-badge-cancelled' : 'rc-badge-confirmed'
                              }`}
                            >
                              {stop.delayMinutes > 0 ? `+${stop.delayMinutes}m` : 'On Time'}
                            </span>
                          )}
                        </div>
                        <small className="rc-tl-sub">
                          {stop.stationCode ? `${stop.stationCode} · ` : ''}
                          {stop.distanceFromOrigin} km
                          {typeof stop.lat === 'number'
                            ? ` · ${stop.lat.toFixed(3)}, ${stop.lng.toFixed(3)}`
                            : ''}
                        </small>
                      </div>

                      <div className="rc-tl-times rc-mono">
                        <div>
                          <small>Arr</small>
                          <strong>{stop.actualArrival || stop.scheduledArrival || 'Source'}</strong>
                          {stop.actualArrival && stop.scheduledArrival && (
                            <del>{stop.scheduledArrival}</del>
                          )}
                        </div>
                        <div>
                          <small>Dep</small>
                          <strong>{stop.actualDeparture || stop.scheduledDeparture || 'Dest'}</strong>
                          {stop.actualDeparture && stop.scheduledDeparture && (
                            <del>{stop.scheduledDeparture}</del>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Live Info Panel */}
            <aside className="rc-track-info-col">
              <div className="rc-card rc-info-panel">
                <div className="rc-info-top">
                  <span className="rc-badge rc-badge-train rc-mono">
                    #{tracking.train.trainNumber}
                  </span>
                  <span className={`rc-badge ${gpsEnabled ? 'rc-badge-confirmed' : statusTone(tracking.runningStatus)}`}>
                    {gpsEnabled ? 'Onboard GPS' : tracking.runningStatus}
                  </span>
                </div>

                <h2>{tracking.train.trainName}</h2>
                <p className="rc-info-route">
                  {tracking.train.origin} <ArrowRightIcon size={14} /> {tracking.train.destination}
                </p>

                <div className="rc-info-progress">
                  <div className="rc-info-progress-head">
                    <span>
                      Route Progress{' '}
                      {!tracking.liveAvailable && <small style={{ color: 'var(--text-muted)' }}>(IST)</small>}
                    </span>
                    <strong className="rc-mono">
                      {typeof tracking.progressPercent === 'number'
                        ? `${tracking.progressPercent}%`
                        : '0%'}
                    </strong>
                  </div>
                  <div className="rc-bar-track">
                    <div
                      className="rc-bar-fill train"
                      style={{
                        width:
                          typeof tracking.progressPercent === 'number'
                            ? `${tracking.progressPercent}%`
                            : '0%',
                      }}
                    />
                  </div>
                </div>

                <div className="rc-info-metrics">
                  <div className="rc-metric-span-2">
                    <small>Current Location</small>
                    <strong>
                      {deviceGps
                        ? deviceGps.nearestStation
                          ? `Near ${deviceGps.nearestStation} (${deviceGps.nearestKm} km)`
                          : `${deviceGps.lat.toFixed(4)}, ${deviceGps.lng.toFixed(4)}`
                        : tracking.currentLocationLabel}
                    </strong>
                  </div>
                  <div>
                    <small>Location Source</small>
                    <strong>
                      {deviceGps
                        ? 'Phone / Device GPS'
                        : tracking.locationSource === 'gps'
                        ? 'Live API GPS'
                        : tracking.locationSource === 'station_report'
                        ? 'Station Report'
                        : 'Official Timetable'}
                    </strong>
                  </div>
                  <div>
                    <small>
                      {deviceGps && typeof deviceGps.speedKmph === 'number'
                        ? 'GPS Speed'
                        : typeof tracking.speedKmph === 'number'
                        ? 'Live Speed'
                        : 'Avg Scheduled Speed'}
                    </small>
                    <strong className="rc-mono">
                      {deviceGps && typeof deviceGps.speedKmph === 'number'
                        ? `${deviceGps.speedKmph} km/h`
                        : typeof tracking.speedKmph === 'number'
                        ? `${tracking.speedKmph} km/h`
                        : typeof tracking.avgSpeedKmph === 'number'
                        ? `${tracking.avgSpeedKmph} km/h`
                        : '—'}
                    </strong>
                  </div>
                  <div>
                    <small>Previous Station</small>
                    <strong>{tracking.previousStation?.station || 'Origin'}</strong>
                  </div>
                  <div>
                    <small>Next Station</small>
                    <strong>{tracking.nextStation?.station || 'Destination'}</strong>
                  </div>
                  <div>
                    <small>Next Arrival (Sch/Est)</small>
                    <strong className="rc-mono">{tracking.expectedNextArrival || '—'}</strong>
                  </div>
                  <div>
                    <small>Distance Remaining</small>
                    <strong className="rc-mono">
                      {typeof tracking.distanceRemainingKm === 'number'
                        ? `${tracking.distanceRemainingKm} km`
                        : `${tracking.train.totalDistanceKm} km`}
                    </strong>
                  </div>
                  <div>
                    <small>Distance Covered</small>
                    <strong className="rc-mono">
                      {typeof tracking.distanceCoveredKm === 'number'
                        ? `${tracking.distanceCoveredKm} km`
                        : '0 km'}
                    </strong>
                  </div>
                  <div>
                    <small>Last Updated</small>
                    <strong className="rc-mono">
                      {deviceGps?.updatedAt
                        ? new Date(deviceGps.updatedAt).toLocaleTimeString('en-IN')
                        : tracking.lastUpdated
                        ? new Date(tracking.lastUpdated).toLocaleTimeString('en-IN')
                        : tracking.istTime}
                    </strong>
                  </div>
                  <div>
                    <small>Live Delay</small>
                    <strong className="rc-mono">
                      {typeof tracking.delayMinutes === 'number'
                        ? tracking.delayMinutes > 0
                          ? `+${tracking.delayMinutes} min`
                          : 'On Time'
                        : 'Key Required'}
                    </strong>
                    {typeof tracking.delayMinutes !== 'number' && (
                      <button
                        type="button"
                        className="rc-inline-link"
                        onClick={() => setShowApiHelp(true)}
                      >
                        Setup live API →
                      </button>
                    )}
                  </div>
                  <div>
                    <small>
                      {tracking.platform ? 'Live Platform' : 'Usual Platform'}
                    </small>
                    <strong className="rc-mono">
                      {tracking.platform
                        ? `PF ${tracking.platform}`
                        : tracking.usualPlatform
                        ? `PF ${tracking.usualPlatform}`
                        : 'No Live Key'}
                    </strong>
                    {!tracking.platform && tracking.usualPlatformStation && (
                      <small style={{ marginTop: 2, textTransform: 'none', letterSpacing: 0 }}>
                        {tracking.usualPlatformStation}
                      </small>
                    )}
                  </div>
                </div>

                {/* Quick In-App Map Switch Actions */}
                <div className="rc-ext-trackers">
                  <small>In-App Map Modes</small>
                  <div className="rc-ext-grid">
                    <button
                      type="button"
                      className={mapEngine === 'interactive' && mapStyle === 'dark' ? 'active' : ''}
                      onClick={() => {
                        setMapEngine('interactive');
                        setMapStyle('dark');
                      }}
                    >
                      Dark Rail Map
                    </button>
                    <button
                      type="button"
                      className={mapEngine === 'interactive' && mapStyle === 'satellite' ? 'active' : ''}
                      onClick={() => {
                        setMapEngine('interactive');
                        setMapStyle('satellite');
                      }}
                    >
                      Satellite Map
                    </button>
                    <button
                      type="button"
                      className={mapEngine === 'google' ? 'active' : ''}
                      onClick={() => setMapEngine('google')}
                    >
                      Google Maps
                    </button>
                    <button
                      type="button"
                      className={gpsEnabled ? 'active' : ''}
                      onClick={() => {
                        setMapEngine('interactive');
                        setGpsEnabled((prev) => !prev);
                      }}
                    >
                      {gpsEnabled ? 'GPS Active' : 'Phone GPS'}
                    </button>
                  </div>
                </div>

                <div className="rc-info-footer">
                  <ClockIcon size={14} />
                  <span>
                    {tracking.provider} · {tracking.istTime}
                  </span>
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
};

export default LiveTrack;
