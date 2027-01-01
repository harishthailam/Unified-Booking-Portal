import React, { useContext, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import '../styles/NewTrain.css';
import api, { getErrorMessage } from '../api';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner, Spinner } from './UI';
import { MetroIcon, PlusIcon, TrainIcon, TrashIcon } from './Icons';

const ServiceForm = ({ mode = 'train', isEdit = false }) => {
  const isMetro = mode === 'metro';
  const label = isMetro ? 'Metro' : 'Train';
  const { id } = useParams();
  const navigate = useNavigate();
  const { showToast } = useContext(GeneralContext);

  const [knownStations, setKnownStations] = useState([]);
  const [loading, setLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [arrivalTime, setArrivalTime] = useState('');
  const [basePrice, setBasePrice] = useState('');
  const [pricePerKm, setPricePerKm] = useState('');
  const [totalSeats, setTotalSeats] = useState('');
  const [stops, setStops] = useState([]);

  // Dynamic station suggestions directly from MongoDB (zero hardcoded lists!)
  useEffect(() => {
    api
      .get('/fetch-stations', { params: { mode: 'all' } })
      .then((res) => setKnownStations(Array.isArray(res.data) ? res.data : []))
      .catch(() => {});
  }, []);

  // Load existing train/metro when editing
  useEffect(() => {
    if (!isEdit || !id) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const endpoint = isMetro ? `/fetch-metro/${id}` : `/fetch-train/${id}`;
        const res = await api.get(endpoint);
        if (!active) return;
        const d = res.data;
        setName(isMetro ? d.metroName || '' : d.trainName || '');
        setNumber(isMetro ? d.metroNumber || '' : d.trainNumber || '');
        setOrigin(d.origin || '');
        setDestination(d.destination || '');
        setDepartureTime(d.departureTime || '');
        setArrivalTime(d.arrivalTime || '');
        setBasePrice(String(d.basePrice ?? ''));
        setPricePerKm(d.pricePerKm ? String(d.pricePerKm) : '');
        setTotalSeats(String(d.totalSeats ?? ''));
        setStops(
          Array.isArray(d.stops)
            ? d.stops.map((s) => ({
                station: s.station || '',
                stationCode: s.stationCode || '',
                distanceFromOrigin: String(s.distanceFromOrigin ?? 0),
                arrivalTime: s.arrivalTime || '',
                departureTime: s.departureTime || '',
                day: Number(s.day) || 1,
                usualPlatform: s.usualPlatform || '',
                lat: typeof s.lat === 'number' ? s.lat : null,
                lng: typeof s.lng === 'number' ? s.lng : null,
              }))
            : []
        );
      } catch (err) {
        if (!active) return;
        setError(getErrorMessage(err, `Failed to load ${mode} details.`));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [isEdit, id, isMetro, mode]);

  const handleAddStop = () => {
    setStops((prev) => [
      ...prev,
      { station: '', distanceFromOrigin: '', arrivalTime: '', departureTime: '' },
    ]);
  };

  const handleSyncTerminals = () => {
    if (!origin.trim() || !destination.trim()) {
      setError('Enter origin and destination stations first to initialize stops.');
      return;
    }
    setError('');
    setStops((prev) => {
      const intermediates = prev.filter((s) => {
        const st = s.station.trim().toLowerCase();
        return st && st !== origin.trim().toLowerCase() && st !== destination.trim().toLowerCase();
      });
      const lastDist = intermediates.length > 0
        ? Math.max(...intermediates.map((i) => Number(i.distanceFromOrigin) || 0)) + 10
        : '';
      return [
        { station: origin.trim(), distanceFromOrigin: '0', arrivalTime: '', departureTime },
        ...intermediates,
        { station: destination.trim(), distanceFromOrigin: String(lastDist), arrivalTime, departureTime: '' },
      ];
    });
  };

  const updateStop = (index, key, value) => {
    setStops((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [key]: value };
      return next;
    });
  };

  const removeStop = (index) => {
    setStops((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim() || !number.trim()) {
      setError(`${label} name and number are required.`);
      return;
    }
    if (!origin.trim() || !destination.trim()) {
      setError('Origin and destination stations are required.');
      return;
    }
    if (origin.trim().toLowerCase() === destination.trim().toLowerCase()) {
      setError('Origin and destination stations cannot be the same.');
      return;
    }
    if (!departureTime || !arrivalTime) {
      setError('Departure and arrival times are required.');
      return;
    }
    if (Number(basePrice) <= 0) {
      setError('Base price must be greater than 0.');
      return;
    }
    if (!Number.isInteger(Number(totalSeats)) || Number(totalSeats) <= 0) {
      setError('Total seats must be a positive whole number.');
      return;
    }

    const cleanedStops = stops
      .filter((s) => s.station.trim())
      .map((s) => ({
        station: s.station.trim(),
        stationCode: s.stationCode || '',
        distanceFromOrigin: Math.max(0, Number(s.distanceFromOrigin) || 0),
        arrivalTime: s.arrivalTime || '',
        departureTime: s.departureTime || '',
        day: Math.max(1, Number(s.day) || 1),
        usualPlatform: s.usualPlatform || '',
        lat: typeof s.lat === 'number' ? s.lat : null,
        lng: typeof s.lng === 'number' ? s.lng : null,
      }));

    const payload = isMetro
      ? {
          ...(isEdit ? { metroId: id } : {}),
          metroName: name.trim(),
          metroNumber: number.trim(),
          origin: origin.trim(),
          destination: destination.trim(),
          departureTime,
          arrivalTime,
          basePrice: Number(basePrice),
          pricePerKm: Number(pricePerKm) || 0,
          totalSeats: Number(totalSeats),
          stops: cleanedStops,
        }
      : {
          ...(isEdit ? { trainId: id } : {}),
          trainName: name.trim(),
          trainNumber: number.trim(),
          origin: origin.trim(),
          destination: destination.trim(),
          departureTime,
          arrivalTime,
          basePrice: Number(basePrice),
          pricePerKm: Number(pricePerKm) || 0,
          totalSeats: Number(totalSeats),
          stops: cleanedStops,
        };

    setSubmitting(true);
    try {
      if (isEdit) {
        await api.put(isMetro ? '/update-metro' : '/update-train', payload);
        showToast(`${label} updated successfully!`, 'success');
      } else {
        await api.post(isMetro ? '/add-metro' : '/add-train', payload);
        showToast(`${label} added successfully!`, 'success');
      }
      navigate(isMetro ? '/all-metro' : '/all-trains');
    } catch (err) {
      setError(getErrorMessage(err, `Failed to ${isEdit ? 'update' : 'add'} ${mode}.`));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rc-page-shell">
        <Spinner label={`Loading ${mode} details...`} />
      </div>
    );
  }

  return (
    <div className="rc-page-shell">
      <div className="rc-container-narrow">
        <div className="rc-page-header">
          <div>
            <span className={`rc-badge rc-badge-${mode}`} style={{ marginBottom: 10 }}>
              {isMetro ? <MetroIcon size={14} /> : <TrainIcon size={14} />}
              {isEdit ? `Edit ${label}` : `New ${label}`}
            </span>
            <h1>{isEdit ? `Update ${label} Route` : `Add New ${label} Route`}</h1>
            <p>Configure schedules, fares, and dynamic intermediate stops backed by MongoDB.</p>
          </div>
          <button
            type="button"
            className="rc-btn rc-btn-ghost"
            onClick={() => navigate(isMetro ? '/all-metro' : '/all-trains')}
          >
            ← Back to {isMetro ? 'Metros' : 'Trains'}
          </button>
        </div>

        <form className="rc-card rc-service-form" onSubmit={handleSubmit} noValidate>
          <datalist id="rc-station-suggestions">
            {knownStations.map((st) => (
              <option key={st} value={st} />
            ))}
          </datalist>

          <AlertBanner type="error" message={error} onClose={() => setError('')} />

          <div className="rc-form-section">
            <h3>Basic Details</h3>
            <div className="rc-form-grid-2">
              <div className="rc-field">
                <label htmlFor="svcName">{label} Name</label>
                <input
                  id="svcName"
                  type="text"
                  className="rc-input"
                  placeholder={isMetro ? 'e.g. Hyderabad Metro Green Line' : 'e.g. Shatabdi Express'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="rc-field">
                <label htmlFor="svcNumber">{label} Number / Code</label>
                <input
                  id="svcNumber"
                  type="text"
                  className="rc-input"
                  placeholder={isMetro ? 'e.g. HYD-G1' : 'e.g. 12007'}
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          <div className="rc-form-section">
            <h3>Route &amp; Timings</h3>
            <div className="rc-form-grid-2">
              <div className="rc-field">
                <label htmlFor="svcOrigin">Origin Station</label>
                <input
                  id="svcOrigin"
                  type="text"
                  list="rc-station-suggestions"
                  className="rc-input"
                  placeholder="Type or select origin station"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  required
                />
              </div>
              <div className="rc-field">
                <label htmlFor="svcDepTime">Departure Time</label>
                <input
                  id="svcDepTime"
                  type="time"
                  className="rc-input"
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  required
                />
              </div>
              <div className="rc-field">
                <label htmlFor="svcDest">Destination Station</label>
                <input
                  id="svcDest"
                  type="text"
                  list="rc-station-suggestions"
                  className="rc-input"
                  placeholder="Type or select destination station"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  required
                />
              </div>
              <div className="rc-field">
                <label htmlFor="svcArrTime">Arrival Time</label>
                <input
                  id="svcArrTime"
                  type="time"
                  className="rc-input"
                  value={arrivalTime}
                  onChange={(e) => setArrivalTime(e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          <div className="rc-form-section">
            <h3>Pricing &amp; Capacity</h3>
            <div className="rc-form-grid-3">
              <div className="rc-field">
                <label htmlFor="svcBasePrice">Full Route Fare (₹)</label>
                <input
                  id="svcBasePrice"
                  type="number"
                  min="1"
                  className="rc-input"
                  placeholder="e.g. 850"
                  value={basePrice}
                  onChange={(e) => setBasePrice(e.target.value)}
                  required
                />
              </div>
              <div className="rc-field">
                <label htmlFor="svcPerKm">Price per km (₹ optional)</label>
                <input
                  id="svcPerKm"
                  type="number"
                  step="0.05"
                  min="0"
                  className="rc-input"
                  placeholder="0 = auto from fare"
                  value={pricePerKm}
                  onChange={(e) => setPricePerKm(e.target.value)}
                />
              </div>
              <div className="rc-field">
                <label htmlFor="svcSeats">Total Seats</label>
                <input
                  id="svcSeats"
                  type="number"
                  min="1"
                  className="rc-input"
                  placeholder="e.g. 480"
                  value={totalSeats}
                  onChange={(e) => setTotalSeats(e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          {/* Dynamic Stops Builder */}
          <div className="rc-form-section">
            <div className="rc-stops-header">
              <div>
                <h3>Intermediate Stops ({stops.length})</h3>
                <p>Add ordered stops with km distance for accurate stop-to-stop pricing.</p>
              </div>
              <div className="rc-stops-header-btns">
                <button
                  type="button"
                  className="rc-btn rc-btn-ghost rc-btn-sm"
                  onClick={handleSyncTerminals}
                >
                  Sync Origin/Dest
                </button>
                <button
                  type="button"
                  className="rc-btn rc-btn-ghost rc-btn-sm"
                  onClick={handleAddStop}
                >
                  <PlusIcon size={14} />
                  <span>Add Stop</span>
                </button>
              </div>
            </div>

            {stops.length === 0 ? (
              <div className="rc-stops-empty">
                No intermediate stops configured — route will operate as a direct trip from origin
                to destination. Click <strong>Sync Origin/Dest</strong> or <strong>Add Stop</strong>{' '}
                to enable segment-based booking.
              </div>
            ) : (
              <div className="rc-stops-editor">
                {stops.map((stop, idx) => (
                  <div className="rc-stop-edit-row" key={idx}>
                    <div className="rc-field">
                      <label>Station #{idx + 1}</label>
                      <input
                        type="text"
                        list="rc-station-suggestions"
                        className="rc-input"
                        placeholder="Station name"
                        value={stop.station}
                        onChange={(e) => updateStop(idx, 'station', e.target.value)}
                      />
                    </div>
                    <div className="rc-field">
                      <label>Dist (km)</label>
                      <input
                        type="number"
                        min="0"
                        className="rc-input"
                        placeholder="0"
                        value={stop.distanceFromOrigin}
                        onChange={(e) => updateStop(idx, 'distanceFromOrigin', e.target.value)}
                      />
                    </div>
                    <div className="rc-field">
                      <label>Arr</label>
                      <input
                        type="time"
                        className="rc-input"
                        value={stop.arrivalTime}
                        onChange={(e) => updateStop(idx, 'arrivalTime', e.target.value)}
                      />
                    </div>
                    <div className="rc-field">
                      <label>Dep</label>
                      <input
                        type="time"
                        className="rc-input"
                        value={stop.departureTime}
                        onChange={(e) => updateStop(idx, 'departureTime', e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className="rc-btn rc-btn-danger rc-btn-sm rc-stop-remove"
                      onClick={() => removeStop(idx)}
                      title="Remove stop"
                      aria-label="Remove stop"
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rc-form-submit-row">
            <button
              type="button"
              className="rc-btn rc-btn-ghost"
              onClick={() => navigate(isMetro ? '/all-metro' : '/all-trains')}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`rc-btn rc-btn-lg ${isMetro ? 'rc-btn-emerald' : 'rc-btn-primary'}`}
              disabled={submitting}
            >
              {submitting
                ? isEdit
                  ? 'Saving Changes...'
                  : `Adding ${label}...`
                : isEdit
                ? `Save ${label} Changes`
                : `Create ${label} Route`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ServiceForm;
