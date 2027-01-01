import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import '../styles/BookTrain.css';
import api, {
  METRO_CLASSES,
  TRAIN_CLASSES,
  calcDuration,
  formatCurrency,
  getErrorMessage,
  getTodayInputValue,
  getTomorrowInputValue,
} from '../api';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner, EmptyState, Spinner } from './UI';
import { ArrowRightIcon, ClockIcon, MetroIcon, TrainIcon } from './Icons';
import PaymentModal from './PaymentModal';

const BookingCheckout = ({ mode = 'train' }) => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, bookingDraft, showToast } = useContext(GeneralContext);

  const classOptions = mode === 'metro' ? METRO_CLASSES : TRAIN_CLASSES;
  const defaultClass = mode === 'metro' ? 'standard' : 'sleeper';

  const initialFrom = searchParams.get('from') || (bookingDraft?.mode === mode ? bookingDraft.from : '');
  const initialTo = searchParams.get('to') || (bookingDraft?.mode === mode ? bookingDraft.to : '');
  const initialDate =
    searchParams.get('date') ||
    (bookingDraft?.mode === mode ? bookingDraft.journeyDate : '') ||
    getTomorrowInputValue();

  const [service, setService] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [startStation, setStartStation] = useState(initialFrom);
  const [destinationStation, setDestinationStation] = useState(initialTo);
  const [journeyDate, setJourneyDate] = useState(initialDate);

  const [email, setEmail] = useState(user?.email || localStorage.getItem('email') || '');
  const [mobile, setMobile] = useState('');
  const [coachType, setCoachType] = useState(defaultClass);
  const [numberOfPassengers, setNumberOfPassengers] = useState(1);
  const [passengerDetails, setPassengerDetails] = useState([{ name: '', age: '' }]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [paymentOrder, setPaymentOrder] = useState(null);
  const [paymentOpen, setPaymentOpen] = useState(false);

  // Fetch route + real segment pricing + real available seats from backend
  useEffect(() => {
    let active = true;
    const fetchService = async () => {
      setLoading((prev) => (service ? prev : true));
      setLoadError('');
      try {
        const endpoint = mode === 'metro' ? `/fetch-metro/${id}` : `/fetch-train/${id}`;
        const params = {};
        if (startStation && destinationStation && startStation !== destinationStation) {
          params.from = startStation;
          params.to = destinationStation;
        }
        if (journeyDate) params.date = journeyDate;

        const res = await api.get(endpoint, { params });
        if (!active) return;
        const data = res.data;
        setService(data);

        if (!startStation) setStartStation(data.searchOrigin || data.origin);
        if (!destinationStation) setDestinationStation(data.searchDestination || data.destination);
        if (Array.isArray(data.availableClasses) && data.availableClasses.length > 0) {
          setCoachType((prev) =>
            data.availableClasses.includes(prev) ? prev : data.headlineClass || data.availableClasses[0]
          );
        }
      } catch (err) {
        if (!active) return;
        setLoadError(getErrorMessage(err, `Failed to load ${mode} details.`));
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchService();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, mode, startStation, destinationStation, journeyDate]);

  const stopNames = useMemo(() => {
    if (!service) return [];
    if (Array.isArray(service.stops) && service.stops.length > 0) {
      return service.stops.map((s) => (typeof s === 'string' ? s : s.station)).filter(Boolean);
    }
    return [service.origin, service.destination].filter(Boolean);
  }, [service]);

  const availableDestinationStops = useMemo(() => {
    const idx = stopNames.indexOf(startStation);
    if (idx === -1) return stopNames;
    return stopNames.slice(idx + 1);
  }, [stopNames, startStation]);

  const handleOriginChange = (newOrigin) => {
    setStartStation(newOrigin);
    const newIdx = stopNames.indexOf(newOrigin);
    const destIdx = stopNames.indexOf(destinationStation);
    if (destIdx <= newIdx && stopNames[newIdx + 1]) {
      setDestinationStation(stopNames[stopNames.length - 1]);
    }
  };

  const updatePassengerCount = (nextCount) => {
    const clamped = Math.max(1, Math.min(10, nextCount));
    setNumberOfPassengers(clamped);
    setPassengerDetails((prev) => {
      const next = [...prev];
      while (next.length < clamped) next.push({ name: '', age: '' });
      return next.slice(0, clamped);
    });
  };

  const handlePassengerChange = (index, key, value) => {
    setPassengerDetails((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [key]: value };
      return next;
    });
  };

  const allowedClassOptions = useMemo(() => {
    if (!service?.availableClasses?.length) return classOptions;
    const filtered = classOptions.filter((c) => service.availableClasses.includes(c.key));
    return filtered.length > 0 ? filtered : classOptions;
  }, [classOptions, service]);

  const selectedClassObj =
    allowedClassOptions.find((c) => c.key === coachType) || allowedClassOptions[0];
  const fareBreakdown = service?.classFares?.[selectedClassObj.key] || null;
  const perPassengerFare = fareBreakdown
    ? Number(fareBreakdown.total) || 0
    : Math.round((Number(service?.segmentPrice ?? service?.basePrice) || 0) * (selectedClassObj.multiplier || 1));
  const totalPrice = perPassengerFare * numberOfPassengers;
  const availableSeats = service
    ? typeof service.availableSeats === 'number'
      ? service.availableSeats
      : service.totalSeats
    : 0;
  const notRunningOnDate = service?.runsOnSelectedDate === false;

  const handleBook = async (e) => {
    e.preventDefault();
    setFormError('');

    const userId = user?._id || localStorage.getItem('userId');
    if (!userId) {
      navigate('/auth');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter a valid email address for ticket confirmation.');
      return;
    }
    if (!mobile.trim() || !/^[+]?[\d\s-]{7,15}$/.test(mobile.trim())) {
      setFormError('Please enter a valid mobile number (7–15 digits).');
      return;
    }
    if (!journeyDate || journeyDate < getTodayInputValue()) {
      setFormError('Please choose a valid journey date (today or later).');
      return;
    }
    if (startStation === destinationStation) {
      setFormError('Boarding and destination stations cannot be the same.');
      return;
    }
    if (numberOfPassengers > availableSeats) {
      setFormError(`Only ${availableSeats} seat${availableSeats === 1 ? '' : 's'} remaining on this date.`);
      return;
    }

    for (let i = 0; i < numberOfPassengers; i++) {
      const p = passengerDetails[i];
      if (!p?.name?.trim() || p.name.trim().length < 2) {
        setFormError(`Please enter a valid full name for passenger ${i + 1}.`);
        return;
      }
      const ageNum = Number(p?.age);
      if (!Number.isInteger(ageNum) || ageNum < 1 || ageNum > 120) {
        setFormError(`Please enter a valid age (1–120) for passenger ${i + 1}.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const orderRes = await api.post('/create-payment-order', {
        train: id,
        mode,
        StartStation: startStation,
        destinationStation,
        journeyDate,
        coachClass: coachType,
        passengerCount: numberOfPassengers,
      });
      setPaymentOrder(orderRes.data);
      setPaymentOpen(true);
    } catch (err) {
      setFormError(getErrorMessage(err, 'Unable to start checkout. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPayment = async ({ paymentMethod, paymentDetail }) => {
    const userId = user?._id || localStorage.getItem('userId');
    try {
      const res = await api.post('/book-ticket', {
        user: userId,
        train: id,
        mode,
        StartStation: startStation,
        destinationStation,
        email: email.trim(),
        mobile: mobile.trim(),
        passengers: passengerDetails.slice(0, numberOfPassengers).map((p) => ({
          name: p.name.trim(),
          age: Number(p.age),
        })),
        journeyDate,
        coachClass: coachType,
        paymentMethod,
        paymentDetail,
      });
      return res.data?.booking;
    } catch (err) {
      throw new Error(getErrorMessage(err, 'Booking confirmation failed after payment.'));
    }
  };

  const handlePaymentClose = (bookedTicket) => {
    setPaymentOpen(false);
    if (bookedTicket) {
      showToast(
        bookedTicket.pnr
          ? `Confirmed! PNR ${bookedTicket.pnr} · Seats ${bookedTicket.seats}`
          : 'Ticket booked successfully!',
        'success'
      );
      navigate('/bookings');
    }
  };

  if (loading && !service) {
    return (
      <div className="rc-page-shell">
        <Spinner label={`Loading ${mode} details...`} />
      </div>
    );
  }

  if (loadError && !service) {
    return (
      <div className="rc-page-shell">
        <div className="rc-container-narrow">
          <EmptyState
            icon={mode === 'metro' ? <MetroIcon size={28} /> : <TrainIcon size={28} />}
            title={`Unable to load ${mode}`}
            description={loadError}
            actionLabel="Back to Search"
            onAction={() => navigate('/')}
          />
        </div>
      </div>
    );
  }

  const serviceName = service.trainName || service.metroName;
  const serviceNumber = service.trainNumber || service.metroNumber;
  const duration = service.durationLabel || calcDuration(service.departureTime, service.arrivalTime);

  return (
    <div className="rc-page-shell">
      <div className="rc-container">
        <div className="rc-page-header">
          <div>
            <span className={`rc-badge rc-badge-${mode}`} style={{ marginBottom: 10 }}>
              {mode === 'metro' ? <MetroIcon size={14} /> : <TrainIcon size={14} />}
              {mode === 'metro' ? 'Metro Booking' : 'Train Booking'} · #{serviceNumber}
            </span>
            <h1>{serviceName}</h1>
            <p>
              {startStation} <ArrowRightIcon size={14} /> {destinationStation}
              {service.distanceKm > 0 ? ` · ${service.distanceKm} km` : ''}
            </p>
          </div>
          <button type="button" className="rc-btn rc-btn-ghost" onClick={() => navigate('/')}>
            ← Change Route
          </button>
        </div>

        <form className="rc-checkout-layout" onSubmit={handleBook} noValidate>
          <div className="rc-checkout-main">
            {/* Journey Card */}
            <div className="rc-card rc-section-card">
              <h3>Journey Details</h3>
              <div className="rc-journey-banner">
                <div>
                  <small>Departure</small>
                  <strong className="rc-mono">{service.departureTime}</strong>
                  <span>{service.searchOrigin || startStation}</span>
                </div>
                <div className="rc-journey-mid">
                  <ClockIcon size={14} />
                  <span>{duration || 'Scheduled'}</span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <small>Arrival</small>
                  <strong className="rc-mono">
                    {service.arrivalTime}
                    {service.dayOffset > 0 && <em className="rc-day-plus">+{service.dayOffset}d</em>}
                  </strong>
                  <span>{service.searchDestination || destinationStation}</span>
                </div>
              </div>
              {service.liveStatus && (
                <div className={`rc-live-status-line ${service.liveStatus.state}`} style={{ marginBottom: 16 }}>
                  <i className="rc-live-dot" />
                  <span>
                    <strong>{service.liveStatus.badge}:</strong> {service.liveStatus.message} · Runs {service.runningDaysLabel}
                  </span>
                </div>
              )}

              <div className="rc-form-grid-3">
                <div className="rc-field">
                  <label htmlFor="boardingSelect">Boarding Station</label>
                  <select
                    id="boardingSelect"
                    className="rc-select"
                    value={startStation}
                    onChange={(e) => handleOriginChange(e.target.value)}
                  >
                    {stopNames.slice(0, -1).map((stop) => (
                      <option key={stop} value={stop}>
                        {stop}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rc-field">
                  <label htmlFor="destSelect">Destination Station</label>
                  <select
                    id="destSelect"
                    className="rc-select"
                    value={destinationStation}
                    onChange={(e) => setDestinationStation(e.target.value)}
                  >
                    {availableDestinationStops.map((stop) => (
                      <option key={stop} value={stop}>
                        {stop}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rc-field">
                  <label htmlFor="checkoutDate">Journey Date</label>
                  <input
                    id="checkoutDate"
                    type="date"
                    min={getTodayInputValue()}
                    className="rc-input"
                    value={journeyDate}
                    onChange={(e) => setJourneyDate(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Coach / Pass Selection */}
            <div className="rc-card rc-section-card">
              <h3>Select {mode === 'metro' ? 'Travel Pass' : 'Coach Class'}</h3>
              <div className="rc-class-grid">
                {allowedClassOptions.map((cls) => {
                  const classPrice =
                    service?.classFares?.[cls.key]?.total ??
                    Math.round((Number(service?.segmentPrice ?? service?.basePrice) || 0) * cls.multiplier);
                  const active = coachType === cls.key;
                  return (
                    <button
                      type="button"
                      key={cls.key}
                      className={`rc-class-card ${active ? 'active' : ''} ${mode}`}
                      onClick={() => setCoachType(cls.key)}
                    >
                      <div className="rc-class-top">
                        <span className="rc-class-short rc-mono">{cls.short}</span>
                        <strong>{formatCurrency(classPrice)}</strong>
                      </div>
                      <span className="rc-class-name">{cls.label}</span>
                      <small>{cls.desc}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Contact Details */}
            <div className="rc-card rc-section-card">
              <h3>Contact Information</h3>
              <div className="rc-form-grid-2">
                <div className="rc-field">
                  <label htmlFor="contactEmail">Email Address</label>
                  <input
                    id="contactEmail"
                    type="email"
                    className="rc-input"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="rc-field">
                  <label htmlFor="contactMobile">Mobile Number</label>
                  <input
                    id="contactMobile"
                    type="tel"
                    className="rc-input"
                    placeholder="e.g. 9876543210"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>

            {/* Passengers */}
            <div className="rc-card rc-section-card">
              <div className="rc-passengers-head">
                <h3>Passengers ({numberOfPassengers})</h3>
                <div className="rc-stepper">
                  <button
                    type="button"
                    onClick={() => updatePassengerCount(numberOfPassengers - 1)}
                    disabled={numberOfPassengers <= 1}
                    aria-label="Remove passenger"
                  >
                    −
                  </button>
                  <span className="rc-mono">{numberOfPassengers}</span>
                  <button
                    type="button"
                    onClick={() => updatePassengerCount(numberOfPassengers + 1)}
                    disabled={numberOfPassengers >= Math.min(10, Math.max(1, availableSeats))}
                    aria-label="Add passenger"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="rc-passenger-list">
                {Array.from({ length: numberOfPassengers }).map((_, idx) => (
                  <div className="rc-passenger-row" key={idx}>
                    <span className="rc-passenger-num rc-mono">#{idx + 1}</span>
                    <div className="rc-field">
                      <label htmlFor={`pName-${idx}`}>Full Name</label>
                      <input
                        id={`pName-${idx}`}
                        type="text"
                        className="rc-input"
                        placeholder="Passenger full name"
                        value={passengerDetails[idx]?.name || ''}
                        onChange={(e) => handlePassengerChange(idx, 'name', e.target.value)}
                        required
                      />
                    </div>
                    <div className="rc-field">
                      <label htmlFor={`pAge-${idx}`}>Age</label>
                      <input
                        id={`pAge-${idx}`}
                        type="number"
                        min="1"
                        max="120"
                        className="rc-input"
                        placeholder="Age"
                        value={passengerDetails[idx]?.age || ''}
                        onChange={(e) => handlePassengerChange(idx, 'age', e.target.value)}
                        required
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sticky Summary Sidebar */}
          <aside className="rc-checkout-sidebar">
            <div className="rc-card rc-summary-card">
              <h3>Fare Summary</h3>

              <div className="rc-summary-availability">
                <span className={`rc-badge ${availableSeats > 0 ? 'rc-badge-confirmed' : 'rc-badge-cancelled'}`}>
                  {availableSeats > 0 ? `${availableSeats} seats available` : 'Sold out'}
                </span>
                <small>for {journeyDate}</small>
              </div>

              <div className="rc-summary-rows">
                {fareBreakdown ? (
                  <>
                    <div>
                      <span>
                        Base Fare ({fareBreakdown.chargeableKm} km slab)
                      </span>
                      <strong>{formatCurrency(fareBreakdown.baseFare)}</strong>
                    </div>
                    {fareBreakdown.reservationCharge > 0 && (
                      <div>
                        <span>Reservation Charge</span>
                        <strong>{formatCurrency(fareBreakdown.reservationCharge)}</strong>
                      </div>
                    )}
                    {fareBreakdown.superfastCharge > 0 && (
                      <div>
                        <span>Superfast Surcharge</span>
                        <strong>{formatCurrency(fareBreakdown.superfastCharge)}</strong>
                      </div>
                    )}
                    {fareBreakdown.dynamicSurge > 0 && (
                      <div>
                        <span>Flexi-Fare Surge (+{fareBreakdown.surgePercent}%)</span>
                        <strong style={{ color: '#fcd34d' }}>
                          {formatCurrency(fareBreakdown.dynamicSurge)}
                        </strong>
                      </div>
                    )}
                    {fareBreakdown.gst > 0 && (
                      <div>
                        <span>GST ({fareBreakdown.gstRatePercent}% on AC)</span>
                        <strong>{formatCurrency(fareBreakdown.gst)}</strong>
                      </div>
                    )}
                    <div>
                      <span>Per Passenger ({selectedClassObj.short})</span>
                      <strong>{formatCurrency(perPassengerFare)}</strong>
                    </div>
                  </>
                ) : (
                  <div>
                    <span>Fare ({selectedClassObj.label})</span>
                    <strong>{formatCurrency(perPassengerFare)}</strong>
                  </div>
                )}
                <div>
                  <span>Passengers</span>
                  <strong>× {numberOfPassengers}</strong>
                </div>
                <div className="rc-summary-divider" />
                <div className="rc-summary-total">
                  <span>Total Payable</span>
                  <strong>{formatCurrency(totalPrice)}</strong>
                </div>
              </div>

              <p className="rc-summary-note">
                {mode === 'train'
                  ? 'Calculated via IRCTC distance-slab rules (rounded to nearest ₹5) with live seat occupancy.'
                  : 'Calculated from live metro distance slabs.'}
              </p>

              {notRunningOnDate && (
                <AlertBanner
                  type="error"
                  message={`This service does not operate on the selected day. Schedule: ${service.runningDaysLabel}.`}
                />
              )}

              <AlertBanner type="error" message={formError} onClose={() => setFormError('')} />

              <button
                type="submit"
                className={`rc-btn rc-btn-lg rc-summary-btn ${
                  mode === 'metro' ? 'rc-btn-emerald' : 'rc-btn-primary'
                }`}
                disabled={submitting || availableSeats <= 0 || notRunningOnDate}
              >
                {submitting
                  ? 'Initializing Payment...'
                  : notRunningOnDate
                  ? `Runs ${service.runningDaysLabel}`
                  : availableSeats <= 0
                  ? 'Sold Out'
                  : `Proceed to Pay ${formatCurrency(totalPrice)}`}
              </button>
            </div>
          </aside>
        </form>
      </div>

      <PaymentModal
        open={paymentOpen}
        order={paymentOrder}
        mode={mode}
        journeyDate={journeyDate}
        classLabel={selectedClassObj.label}
        onClose={handlePaymentClose}
        onConfirmPayment={handleConfirmPayment}
      />
    </div>
  );
};

export default BookingCheckout;
