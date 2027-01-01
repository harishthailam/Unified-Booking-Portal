import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../styles/Bookings.css';
import api, { formatCurrency, formatDate, getClassLabel, getErrorMessage } from '../api';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner, EmptyState, Spinner } from '../components/UI';
import { ArrowRightIcon, MetroIcon, TicketIcon, TrainIcon } from '../components/Icons';

const AllBookings = () => {
  const { showToast } = useContext(GeneralContext);
  const navigate = useNavigate();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  const fetchBookings = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/fetch-bookings');
      setBookings(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to fetch bookings.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBookings();
  }, []);

  const handleCancel = async (id) => {
    setCancellingId(id);
    try {
      await api.put(`/cancel-ticket/${id}`);
      showToast('Booking cancelled and seats released.', 'success');
      setConfirmCancelId(null);
      await fetchBookings();
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not cancel booking.'), 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings.filter((b) => {
      const mode = b.mode === 'metro' ? 'metro' : 'train';
      if (statusFilter !== 'all' && b.bookingStatus !== statusFilter) return false;
      if (modeFilter !== 'all' && mode !== modeFilter) return false;
      if (!q) return true;
      return [
        b.pnr,
        b._id,
        b.trainName,
        b.trainNumber,
        b.StartStation,
        b.destinationStation,
        b.email,
        b.mobile,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [bookings, statusFilter, modeFilter, query]);

  const confirmedRevenue = useMemo(
    () =>
      filtered
        .filter((b) => b.bookingStatus === 'confirmed')
        .reduce((sum, b) => sum + (Number(b.totalPrice) || 0), 0),
    [filtered]
  );

  return (
    <div className="rc-page-shell">
      <div className="rc-container">
        <div className="rc-page-header">
          <div>
            <h1>All Bookings</h1>
            <p>Manage every train and metro reservation across the portal.</p>
          </div>
          <span className="rc-badge rc-badge-confirmed" style={{ fontSize: '0.88rem', padding: '8px 14px' }}>
            Filtered Revenue: {formatCurrency(confirmedRevenue)}
          </span>
        </div>

        <AlertBanner type="error" message={error} onClose={() => setError('')} />

        <div className="rc-toolbar">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="rc-filter-pills">
              {['all', 'confirmed', 'cancelled'].map((s) => (
                <button
                  type="button"
                  key={s}
                  className={statusFilter === s ? 'active' : ''}
                  onClick={() => setStatusFilter(s)}
                >
                  {s === 'all' ? 'All Status' : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              ))}
            </div>
            <div className="rc-filter-pills">
              {['all', 'train', 'metro'].map((m) => (
                <button
                  type="button"
                  key={m}
                  className={modeFilter === m ? 'active' : ''}
                  onClick={() => setModeFilter(m)}
                >
                  {m === 'all' ? 'All Modes' : m === 'train' ? 'Trains' : 'Metros'}
                </button>
              ))}
            </div>
          </div>

          <input
            type="search"
            className="rc-input rc-toolbar-search"
            placeholder="Search PNR, email, route..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {loading ? (
          <Spinner label="Loading all bookings..." />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<TicketIcon size={28} />}
            title="No bookings match your filters"
            description="Try resetting your status, mode, or search filters."
          />
        ) : (
          <div className="rc-tickets-grid">
            {filtered.map((booking) => {
              const mode = booking.mode === 'metro' ? 'metro' : 'train';
              const confirmed = booking.bookingStatus === 'confirmed';
              return (
                <article
                  className={`rc-ticket-card rc-card ${confirmed ? '' : 'cancelled'}`}
                  key={booking._id}
                >
                  <div className="rc-ticket-top">
                    <div className="rc-ticket-badges">
                      <span className={`rc-badge rc-badge-${mode}`}>
                        {mode === 'metro' ? <MetroIcon size={13} /> : <TrainIcon size={13} />}
                        {mode}
                      </span>
                      <span className={`rc-badge ${confirmed ? 'rc-badge-confirmed' : 'rc-badge-cancelled'}`}>
                        {booking.bookingStatus}
                      </span>
                    </div>
                    <span className="rc-pnr rc-mono">
                      {booking.pnr || booking._id.slice(-8).toUpperCase()}
                    </span>
                  </div>

                  <div className="rc-ticket-route">
                    <h3>
                      {booking.trainName} <small className="rc-mono">#{booking.trainNumber}</small>
                    </h3>
                    <div className="rc-ticket-endpoints">
                      <span>{booking.StartStation}</span>
                      <ArrowRightIcon size={15} />
                      <span>{booking.destinationStation}</span>
                    </div>
                  </div>

                  <div className="rc-ticket-divider" />

                  <div className="rc-ticket-meta-grid">
                    <div>
                      <small>Journey Date</small>
                      <strong>{formatDate(booking.journeyDate)}</strong>
                    </div>
                    <div>
                      <small>Class</small>
                      <strong>{getClassLabel(booking.coachClass, mode)}</strong>
                    </div>
                    <div>
                      <small>Seats</small>
                      <strong className="rc-mono">{confirmed ? booking.seats : 'Released'}</strong>
                    </div>
                    <div>
                      <small>Total Fare</small>
                      <strong className="rc-ticket-price">{formatCurrency(booking.totalPrice)}</strong>
                    </div>
                  </div>

                  <div className="rc-ticket-passengers">
                    <small>Passengers ({booking.passengers?.length || 0})</small>
                    <div className="rc-passenger-chips">
                      {(booking.passengers || []).map((p, i) => (
                        <span key={i} className="rc-passenger-chip">
                          {p.name} ({p.age})
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rc-ticket-footer">
                    <span className="rc-ticket-contact">
                      {booking.email} · {booking.mobile}
                      {(booking.paymentDetail || booking.paymentStatus) && (
                        <small className="rc-ticket-payment rc-mono">
                          {' · '}
                          {booking.paymentStatus === 'refunded' ? 'Refunded' : 'Paid'}
                          {booking.paymentDetail ? ` (${booking.paymentDetail})` : ''}
                          {booking.paymentId ? ` · ${booking.paymentId}` : ''}
                        </small>
                      )}
                    </span>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {mode === 'train' && booking.trainNumber && (
                        <button
                          type="button"
                          className="rc-btn rc-btn-ghost rc-btn-sm"
                          onClick={() => navigate(`/track/${booking.trainNumber}`)}
                        >
                          Track Live
                        </button>
                      )}
                      {confirmed && (
                        confirmCancelId === booking._id ? (
                          <div className="rc-confirm-actions">
                            <span>Cancel?</span>
                            <button
                              type="button"
                              className="rc-btn rc-btn-danger rc-btn-sm"
                              disabled={cancellingId === booking._id}
                              onClick={() => handleCancel(booking._id)}
                            >
                              {cancellingId === booking._id ? 'Cancelling...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              className="rc-btn rc-btn-ghost rc-btn-sm"
                              onClick={() => setConfirmCancelId(null)}
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="rc-btn rc-btn-danger rc-btn-sm"
                            onClick={() => setConfirmCancelId(booking._id)}
                          >
                            Cancel Ticket
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default AllBookings;
