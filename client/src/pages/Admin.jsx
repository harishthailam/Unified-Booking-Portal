import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../styles/Admin.css';
import api, { formatCurrency, formatDate, getErrorMessage } from '../api';
import { AlertBanner, Spinner } from '../components/UI';
import {
  ArrowRightIcon,
  MetroIcon,
  PlusIcon,
  RupeeIcon,
  TicketIcon,
  TrainIcon,
  UsersIcon,
} from '../components/Icons';

const Admin = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStats = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin-stats');
      setStats(res.data);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to load dashboard analytics.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  if (loading) {
    return (
      <div className="rc-page-shell">
        <Spinner label="Loading live analytics..." />
      </div>
    );
  }

  const maxRouteCount =
    stats?.popularRoutes?.length > 0
      ? Math.max(...stats.popularRoutes.map((r) => r.count))
      : 1;

  return (
    <div className="rc-page-shell">
      <div className="rc-container">
        <div className="rc-page-header">
          <div>
            <h1>Admin Control Center</h1>
            <p>Live transit metrics, bookings, revenue, and fleet management powered by MongoDB.</p>
          </div>
          <div className="rc-admin-head-actions">
            <button
              type="button"
              className="rc-btn rc-btn-primary"
              onClick={() => navigate('/new-train')}
            >
              <PlusIcon size={16} />
              <span>Add Train</span>
            </button>
            <button
              type="button"
              className="rc-btn rc-btn-emerald"
              onClick={() => navigate('/new-metro')}
            >
              <PlusIcon size={16} />
              <span>Add Metro</span>
            </button>
          </div>
        </div>

        <AlertBanner type="error" message={error} onClose={() => setError('')} />

        {stats && (
          <>
            {/* KPI Grid */}
            <div className="rc-kpi-grid">
              <div className="rc-card rc-kpi-card emerald">
                <div className="rc-kpi-icon">
                  <RupeeIcon size={20} />
                </div>
                <div>
                  <small>Confirmed Revenue</small>
                  <h2>{formatCurrency(stats.totalRevenue)}</h2>
                  <span>{stats.totalPassengers} confirmed passengers</span>
                </div>
              </div>

              <div className="rc-card rc-kpi-card cyan">
                <div className="rc-kpi-icon">
                  <TicketIcon size={20} />
                </div>
                <div>
                  <small>Total Bookings</small>
                  <h2>{stats.bookingCount}</h2>
                  <span>
                    {stats.confirmedCount} confirmed · {stats.cancelledCount} cancelled
                  </span>
                </div>
              </div>

              <div className="rc-card rc-kpi-card violet">
                <div className="rc-kpi-icon">
                  <UsersIcon size={20} />
                </div>
                <div>
                  <small>Registered Users</small>
                  <h2>{stats.userCount}</h2>
                  <span>
                    {stats.customerCount} customers · {stats.adminCount} admins
                  </span>
                </div>
              </div>

              <div className="rc-card rc-kpi-card amber">
                <div className="rc-kpi-icon">
                  <TrainIcon size={20} />
                </div>
                <div>
                  <small>Active Fleet</small>
                  <h2>{stats.trainsCount + stats.metrosCount}</h2>
                  <span>
                    {stats.trainsCount} trains · {stats.metrosCount} metro lines
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Navigation Cards */}
            <div className="rc-quick-grid">
              <button type="button" className="rc-card rc-quick-card" onClick={() => navigate('/all-trains')}>
                <TrainIcon size={20} />
                <div>
                  <strong>Manage Trains</strong>
                  <small>{stats.trainsCount} active express routes</small>
                </div>
                <ArrowRightIcon size={16} />
              </button>

              <button type="button" className="rc-card rc-quick-card" onClick={() => navigate('/all-metro')}>
                <MetroIcon size={20} />
                <div>
                  <strong>Manage Metros</strong>
                  <small>{stats.metrosCount} active city lines</small>
                </div>
                <ArrowRightIcon size={16} />
              </button>

              <button type="button" className="rc-card rc-quick-card" onClick={() => navigate('/all-bookings')}>
                <TicketIcon size={20} />
                <div>
                  <strong>All Bookings</strong>
                  <small>{stats.bookingCount} total reservations</small>
                </div>
                <ArrowRightIcon size={16} />
              </button>

              <button type="button" className="rc-card rc-quick-card" onClick={() => navigate('/all-users')}>
                <UsersIcon size={20} />
                <div>
                  <strong>User Directory</strong>
                  <small>{stats.userCount} registered accounts</small>
                </div>
                <ArrowRightIcon size={16} />
              </button>
            </div>

            {/* Analytics Row */}
            <div className="rc-admin-panels">
              <div className="rc-card rc-panel-card">
                <div className="rc-panel-head">
                  <h3>Recent Bookings</h3>
                  <button
                    type="button"
                    className="rc-btn rc-btn-ghost rc-btn-sm"
                    onClick={() => navigate('/all-bookings')}
                  >
                    View all
                  </button>
                </div>

                {stats.recentBookings?.length === 0 ? (
                  <p className="rc-panel-empty">No bookings recorded yet.</p>
                ) : (
                  <div className="rc-table-wrap">
                    <table className="rc-table">
                      <thead>
                        <tr>
                          <th>Service</th>
                          <th>Route</th>
                          <th>Date</th>
                          <th>Fare</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.recentBookings.map((b) => (
                          <tr key={b._id}>
                            <td>
                              <strong>{b.trainName}</strong>
                              <small className="rc-mono rc-block-muted">#{b.trainNumber}</small>
                            </td>
                            <td>
                              <span className="rc-route-cell">
                                {b.StartStation} → {b.destinationStation}
                              </span>
                            </td>
                            <td>{formatDate(b.journeyDate)}</td>
                            <td className="rc-mono">{formatCurrency(b.totalPrice)}</td>
                            <td>
                              <span
                                className={`rc-badge ${
                                  b.bookingStatus === 'confirmed'
                                    ? 'rc-badge-confirmed'
                                    : 'rc-badge-cancelled'
                                }`}
                              >
                                {b.bookingStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rc-card rc-panel-card">
                <div className="rc-panel-head">
                  <h3>Top Confirmed Routes</h3>
                  <span className="rc-panel-sub">By booking volume</span>
                </div>

                {stats.popularRoutes?.length === 0 ? (
                  <p className="rc-panel-empty">No confirmed route stats yet.</p>
                ) : (
                  <div className="rc-route-bars">
                    {stats.popularRoutes.map((item) => {
                      const width = Math.max(12, Math.round((item.count / maxRouteCount) * 100));
                      return (
                        <div className="rc-bar-item" key={item.route}>
                          <div className="rc-bar-meta">
                            <span className="rc-bar-label">{item.route}</span>
                            <strong className="rc-mono">
                              {item.count} · {formatCurrency(item.revenue)}
                            </strong>
                          </div>
                          <div className="rc-bar-track">
                            <div
                              className={`rc-bar-fill ${item.mode === 'metro' ? 'metro' : 'train'}`}
                              style={{ width: `${width}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default Admin;
