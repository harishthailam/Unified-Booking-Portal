import React, { useEffect, useMemo, useState } from 'react';
import '../styles/allUsers.css';
import api, { getErrorMessage } from '../api';
import { AlertBanner, EmptyState, Spinner } from '../components/UI';
import { UsersIcon } from '../components/Icons';

const AllUsers = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/fetch-users');
        setUsers(Array.isArray(res.data) ? res.data : []);
      } catch (err) {
        setError(getErrorMessage(err, 'Failed to fetch users.'));
      } finally {
        setLoading(false);
      }
    };
    fetchUsers();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.usertype !== roleFilter) return false;
      if (!q) return true;
      return [u.username, u.email, u._id]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [users, query, roleFilter]);

  return (
    <div className="rc-page-shell">
      <div className="rc-container">
        <div className="rc-page-header">
          <div>
            <h1>User Directory</h1>
            <p>All registered customer and administrator accounts in MongoDB.</p>
          </div>
        </div>

        <AlertBanner type="error" message={error} onClose={() => setError('')} />

        <div className="rc-toolbar">
          <div className="rc-filter-pills">
            {['all', 'customer', 'admin'].map((r) => (
              <button
                type="button"
                key={r}
                className={roleFilter === r ? 'active' : ''}
                onClick={() => setRoleFilter(r)}
              >
                {r === 'all' ? 'All Users' : r === 'customer' ? 'Customers' : 'Admins'} (
                {r === 'all' ? users.length : users.filter((u) => u.usertype === r).length})
              </button>
            ))}
          </div>
          <input
            type="search"
            className="rc-input rc-toolbar-search"
            placeholder="Search username or email..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {loading ? (
          <Spinner label="Loading users..." />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<UsersIcon size={28} />}
            title="No matching users"
            description="Try adjusting your search or role filter."
          />
        ) : (
          <div className="rc-users-grid">
            {filtered.map((user) => (
              <div className="rc-card rc-user-card" key={user._id}>
                <div className={`rc-user-avatar ${user.usertype}`}>
                  {(user.username || 'U').charAt(0).toUpperCase()}
                </div>
                <div className="rc-user-info">
                  <div className="rc-user-title">
                    <h3>{user.username}</h3>
                    <span
                      className={`rc-badge ${
                        user.usertype === 'admin' ? 'rc-badge-amber' : 'rc-badge-train'
                      }`}
                    >
                      {user.usertype}
                    </span>
                  </div>
                  <p>{user.email}</p>
                  <small className="rc-mono">ID: {user._id}</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default AllUsers;
