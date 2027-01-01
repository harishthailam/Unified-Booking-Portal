import React, { useContext, useState } from 'react';
import '../styles/Authenticate.css';
import Login from '../components/Login';
import Register from '../components/Register';
import { GeneralContext } from '../context/GeneralContext';
import { MetroIcon, ShieldIcon, TrainIcon } from '../components/Icons';

const Authenticate = () => {
  const [isLogin, setIsLogin] = useState(true);
  const { setAuthError } = useContext(GeneralContext);

  const switchMode = (loginMode) => {
    setAuthError('');
    setIsLogin(loginMode);
  };

  return (
    <div className="rc-auth-page">
      <div className="rc-auth-shell">
        <div className="rc-auth-showcase">
          <div className="rc-auth-showcase-content">
            <span className="rc-badge rc-badge-train">Unified Transit Portal</span>
            <h1>One account for every rail &amp; metro journey.</h1>
            <p>
              Search real-time schedules across express trains and city metro lines, get
              distance-based segment fares, and confirm seats in seconds.
            </p>
            <div className="rc-auth-features">
              <div>
                <TrainIcon size={18} />
                <span>Live segment pricing &amp; schedules</span>
              </div>
              <div>
                <MetroIcon size={18} />
                <span>Instant metro &amp; rail seat allocation</span>
              </div>
              <div>
                <ShieldIcon size={18} />
                <span>PNR tracking &amp; one-click cancellation</span>
              </div>
            </div>
          </div>
        </div>

        <div className="rc-auth-form-panel">
          <div className="rc-auth-tabs">
            <button
              type="button"
              className={isLogin ? 'active' : ''}
              onClick={() => switchMode(true)}
            >
              Sign In
            </button>
            <button
              type="button"
              className={!isLogin ? 'active' : ''}
              onClick={() => switchMode(false)}
            >
              Create Account
            </button>
          </div>

          {isLogin ? (
            <Login setIsLogin={() => switchMode(false)} />
          ) : (
            <Register setIsLogin={() => switchMode(true)} />
          )}
        </div>
      </div>
    </div>
  );
};

export default Authenticate;
