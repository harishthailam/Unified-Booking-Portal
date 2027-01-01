import React, { useContext, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import '../styles/Navbar.css';
import { GeneralContext } from '../context/GeneralContext';
import { BrandLogo } from './UI';
import { LogOutIcon } from './Icons';

const Navbar = () => {
  const { user, logout } = useContext(GeneralContext);
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const userType = user?.usertype || localStorage.getItem('userType');
  const displayName = user?.username || localStorage.getItem('username') || 'Account';
  const initial = displayName.charAt(0).toUpperCase();

  const closeMenu = () => setMenuOpen(false);

  const customerLinks = [
    { to: '/', label: 'Explore' },
    { to: '/track', label: 'Live Track' },
    { to: '/bookings', label: 'My Bookings' },
  ];

  const adminLinks = [
    { to: '/admin', label: 'Dashboard' },
    { to: '/track', label: 'Live Track' },
    { to: '/all-bookings', label: 'Bookings' },
    { to: '/all-trains', label: 'Trains' },
    { to: '/all-metro', label: 'Metros' },
    { to: '/all-users', label: 'Users' },
    { to: '/new-train', label: '+ Train' },
    { to: '/new-metro', label: '+ Metro' },
  ];

  const navLinks =
    userType === 'admin'
      ? adminLinks
      : userType === 'customer'
      ? customerLinks
      : [
          { to: '/', label: 'Explore' },
          { to: '/track', label: 'Live Track' },
        ];

  return (
    <header className="rc-navbar">
      <div className="rc-navbar-inner">
        <BrandLogo
          to={userType === 'admin' ? '/admin' : '/'}
          subtitle={userType === 'admin' ? 'Admin Control' : 'Train & Metro'}
        />

        <nav className={`rc-nav-links ${menuOpen ? 'open' : ''}`}>
          {navLinks.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/' || item.to === '/admin'}
              onClick={closeMenu}
              className={({ isActive }) => `rc-nav-link ${isActive ? 'active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}

          {!userType ? (
            <button
              type="button"
              className="rc-btn rc-btn-primary rc-btn-sm rc-nav-cta"
              onClick={() => {
                closeMenu();
                navigate('/auth');
              }}
            >
              Sign In
            </button>
          ) : (
            <div className="rc-nav-user">
              <span className="rc-user-chip" title={displayName}>
                <span className="rc-avatar">{initial}</span>
                <span className="rc-user-name">{displayName}</span>
                <span className={`rc-role-dot ${userType}`} />
              </span>
              <button
                type="button"
                className="rc-btn rc-btn-ghost rc-btn-sm"
                onClick={() => {
                  closeMenu();
                  logout();
                }}
              >
                <LogOutIcon size={15} />
                <span>Logout</span>
              </button>
            </div>
          )}
        </nav>

        <button
          type="button"
          className="rc-menu-toggle"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Toggle navigation"
        >
          <span className={menuOpen ? 'line1 open' : 'line1'} />
          <span className={menuOpen ? 'line2 open' : 'line2'} />
          <span className={menuOpen ? 'line3 open' : 'line3'} />
        </button>
      </div>
    </header>
  );
};

export default Navbar;
