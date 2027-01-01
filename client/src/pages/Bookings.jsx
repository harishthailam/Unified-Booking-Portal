import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../styles/Bookings.css';
import api, { formatCurrency, formatDate, getClassLabel, getErrorMessage } from '../api';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner, EmptyState, Spinner } from '../components/UI';
import { ArrowRightIcon, MetroIcon, TicketIcon, TrainIcon } from '../components/Icons';

const Bookings = () => {
  const { user, showToast } = useContext(GeneralContext);
  const navigate = useNavigate();
  const userId = user?._id || localStorage.getItem('userId');

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  const fetchBookings = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/fetch-bookings', { params: { userId } });
      setBookings(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to load your bookings.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userId) fetchBookings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const handleCancel = async (id) => {
    setCancellingId(id);
    try {
      await api.put(`/cancel-ticket/${id}`);
      showToast('Ticket cancelled successfully. Seats have been released.', 'success');
      setConfirmCancelId(null);
      await fetchBookings();
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not cancel this booking.'), 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const filteredBookings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings.filter((b) => {
      if (filter !== 'all' && b.bookingStatus !== filter) return false;
      if (!q) return true;
      return [b.pnr, b._id, b.trainName, b.trainNumber, b.StartStation, b.destinationStation]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [bookings, filter, query]);

  const counts = useMemo(
    () => ({
      all: bookings.length,
      confirmed: bookings.filter((b) => b.bookingStatus === 'confirmed').length,
      cancelled: bookings.filter((b) => b.bookingStatus === 'cancelled').length,
    }),
    [bookings]
  );

  return (
    <div className="rc-page-shell">
      <div className="rc-container">
        <div className="rc-page-header">
          <div>
            <h1>My Bookings</h1>
            <p>View digital boarding passes, check PNRs, and manage your reservations.</p>
          </div>
          <button type="button" className="rc-btn rc-btn-primary" onClick={() => navigate('/')}>
            + Book New Ticket
          </button>
        </div>

        <AlertBanner type="error" message={error} onClose={() => setError('')} />

        <div className="rc-toolbar">
          <div className="rc-filter-pills">
            {['all', 'confirmed', 'cancelled'].map((key) => (
              <button
                type="button"
                key={key}
                className={filter === key ? 'active' : ''}
                onClick={() => setFilter(key)}
              >
                {key === 'all' ? 'All' : key === 'confirmed' ? 'Confirmed' : 'Cancelled'} ({counts[key]})
              </button>
            ))}
          </div>
          <input
            type="search"
            className="rc-input rc-toolbar-search"
            placeholder="Search PNR, route, or service..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {loading ? (
          <Spinner label="Loading your bookings..." />
        ) : filteredBookings.length === 0 ? (
          <EmptyState
            icon={<TicketIcon size={28} />}
            title={bookings.length === 0 ? 'No bookings yet' : 'No matching bookings'}
            description={
              bookings.length === 0
                ? 'Search trains or city metro lines to book your first trip with RailConnect.'
                : 'Try clearing your filter or search query.'
            }
            actionLabel={bookings.length === 0 ? 'Explore Routes' : undefined}
            onAction={bookings.length === 0 ? () => navigate('/') : undefined}
          />
        ) : (
          <div className="rc-tickets-grid">
            {filteredBookings.map((booking) => {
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
                      PNR: {booking.pnr || booking._id.slice(-8).toUpperCase()}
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
                      <strong className="rc-mono">{confirmed ? booking.seats || 'Assigned' : 'Released'}</strong>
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
                            <span>Cancel ticket?</span>
                            <button
                              type="button"
                              className="rc-btn rc-btn-danger rc-btn-sm"
                              disabled={cancellingId === booking._id}
                              onClick={() => handleCancel(booking._id)}
                            >
                              {cancellingId === booking._id ? 'Cancelling...' : 'Yes, Cancel'}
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

export default Bookings;
