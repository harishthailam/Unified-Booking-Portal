import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../styles/AllTrains.css';
import api, { calcDuration, formatCurrency, getErrorMessage } from '../api';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner, EmptyState, Spinner } from './UI';
import { ArrowRightIcon, EditIcon, MetroIcon, PlusIcon, TrainIcon, TrashIcon } from './Icons';

const ServiceList = ({ mode = 'train' }) => {
  const isMetro = mode === 'metro';
  const label = isMetro ? 'Metro' : 'Train';
  const navigate = useNavigate();
  const { showToast } = useContext(GeneralContext);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const fetchItems = async () => {
    setLoading(true);
    setError('');
    try {
      const endpoint = isMetro ? '/fetch-metro' : '/fetch-trains';
      const res = await api.get(endpoint);
      setItems(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(getErrorMessage(err, `Failed to load ${mode} routes.`));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const handleDelete = async (id) => {
    setDeletingId(id);
    try {
      const endpoint = isMetro ? `/delete-metro/${id}` : `/delete-train/${id}`;
      await api.delete(endpoint);
      showToast(`${label} deleted successfully.`, 'success');
      setConfirmDeleteId(null);
      await fetchItems();
    } catch (err) {
      showToast(getErrorMessage(err, `Failed to delete ${mode}.`), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const name = item.trainName || item.metroName || '';
      const num = item.trainNumber || item.metroNumber || '';
      const stops = (item.stops || []).map((s) => s.station || s).join(' ');
      return [name, num, item.origin, item.destination, stops]
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [items, query]);

  return (
    <div className="rc-page-shell">
      <div className="rc-container">
        <div className="rc-page-header">
          <div>
            <h1>All {isMetro ? 'Metro Lines' : 'Trains'}</h1>
            <p>
              Manage live {mode} routes, dynamic intermediate stops, fares, and seat capacities.
            </p>
          </div>
          <button
            type="button"
            className={`rc-btn ${isMetro ? 'rc-btn-emerald' : 'rc-btn-primary'}`}
            onClick={() => navigate(isMetro ? '/new-metro' : '/new-train')}
          >
            <PlusIcon size={16} />
            <span>Add {label}</span>
          </button>
        </div>

        <AlertBanner type="error" message={error} onClose={() => setError('')} />

        <div className="rc-toolbar">
          <span className="rc-count-label">
            Showing <strong>{filtered.length}</strong> of {items.length} {isMetro ? 'metro lines' : 'trains'}
          </span>
          <input
            type="search"
            className="rc-input rc-toolbar-search"
            placeholder={`Search ${label.toLowerCase()} name, number, or stop...`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {loading ? (
          <Spinner label={`Loading ${mode} routes...`} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={isMetro ? <MetroIcon size={28} /> : <TrainIcon size={28} />}
            title={items.length === 0 ? `No ${mode} routes yet` : `No matching ${mode} routes`}
            description={
              items.length === 0
                ? `Add your first ${label.toLowerCase()} route to start accepting bookings.`
                : 'Try searching a different name, number, or station.'
            }
            actionLabel={items.length === 0 ? `Add ${label}` : undefined}
            onAction={
              items.length === 0
                ? () => navigate(isMetro ? '/new-metro' : '/new-train')
                : undefined
            }
          />
        ) : (
          <div className="rc-fleet-grid">
            {filtered.map((item) => {
              const name = item.trainName || item.metroName;
              const number = item.trainNumber || item.metroNumber;
              const stops = Array.isArray(item.stops) ? item.stops : [];
              const duration = calcDuration(item.departureTime, item.arrivalTime);
              return (
                <article className="rc-card rc-fleet-card" key={item._id}>
                  <div className="rc-fleet-top">
                    <span className={`rc-badge rc-badge-${mode}`}>
                      {isMetro ? <MetroIcon size={13} /> : <TrainIcon size={13} />}
                      #{number}
                    </span>
                    <span className="rc-fleet-fare">{formatCurrency(item.basePrice)}</span>
                  </div>

                  <h3>{name}</h3>

                  <div className="rc-fleet-route">
                    <span>{item.origin}</span>
                    <ArrowRightIcon size={14} />
                    <span>{item.destination}</span>
                  </div>

                  <div className="rc-fleet-stats">
                    <div>
                      <small>Schedule</small>
                      <strong className="rc-mono">
                        {item.departureTime} – {item.arrivalTime}
                      </strong>
                    </div>
                    <div>
                      <small>Duration</small>
                      <strong>{duration || '—'}</strong>
                    </div>
                    <div>
                      <small>Seats</small>
                      <strong>{item.totalSeats}</strong>
                    </div>
                    <div>
                      <small>Stops</small>
                      <strong>{stops.length || 2}</strong>
                    </div>
                  </div>

                  {stops.length > 0 && (
                    <div className="rc-fleet-stops">
                      {stops.map((s, idx) => (
                        <span key={`${s.station || s}-${idx}`} className="rc-stop-chip">
                          {s.station || s}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="rc-fleet-actions">
                    <button
                      type="button"
                      className="rc-btn rc-btn-ghost rc-btn-sm"
                      onClick={() => navigate(`/edit-${mode}/${item._id}`)}
                    >
                      <EditIcon size={14} />
                      <span>Edit</span>
                    </button>

                    {confirmDeleteId === item._id ? (
                      <div className="rc-confirm-actions">
                        <span>Delete?</span>
                        <button
                          type="button"
                          className="rc-btn rc-btn-danger rc-btn-sm"
                          disabled={deletingId === item._id}
                          onClick={() => handleDelete(item._id)}
                        >
                          {deletingId === item._id ? '...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          className="rc-btn rc-btn-ghost rc-btn-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="rc-btn rc-btn-danger rc-btn-sm"
                        onClick={() => setConfirmDeleteId(item._id)}
                      >
                        <TrashIcon size={14} />
                        <span>Delete</span>
                      </button>
                    )}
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

export default ServiceList;
