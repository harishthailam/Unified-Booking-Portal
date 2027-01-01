import React, { useContext, useState } from 'react';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner } from './UI';

const Register = ({ setIsLogin }) => {
  const {
    username,
    setUsername,
    email,
    setEmail,
    password,
    setPassword,
    usertype,
    setUsertype,
    register,
    authError,
    setAuthError,
    authLoading,
  } = useContext(GeneralContext);
  const [showPassword, setShowPassword] = useState(false);

  const handleRegister = async (e) => {
    e.preventDefault();
    await register({ username, email, password, usertype });
  };

  return (
    <form className="rc-auth-form" onSubmit={handleRegister} noValidate>
      <h2>Create account</h2>
      <p className="rc-auth-subtitle">Join RailConnect as a traveler or transit administrator.</p>

      <AlertBanner type="error" message={authError} onClose={() => setAuthError('')} />

      <div className="rc-field">
        <label htmlFor="registerUsername">Full Name / Username</label>
        <input
          type="text"
          id="registerUsername"
          className="rc-input"
          placeholder="e.g. Aarav Kumar"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="name"
          required
        />
      </div>

      <div className="rc-field">
        <label htmlFor="registerEmail">Email Address</label>
        <input
          type="email"
          id="registerEmail"
          className="rc-input"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </div>

      <div className="rc-field">
        <label htmlFor="registerPassword">Password</label>
        <div className="rc-password-wrap">
          <input
            type={showPassword ? 'text' : 'password'}
            id="registerPassword"
            className="rc-input"
            placeholder="Minimum 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <button
            type="button"
            className="rc-password-toggle"
            onClick={() => setShowPassword((prev) => !prev)}
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
        </div>
      </div>

      <div className="rc-field">
        <label htmlFor="registerRole">Account Type</label>
        <select
          id="registerRole"
          className="rc-select"
          value={usertype}
          onChange={(e) => setUsertype(e.target.value)}
        >
          <option value="customer">Customer (Book tickets)</option>
          <option value="admin">Admin (Manage trains &amp; metros)</option>
        </select>
      </div>

      <button type="submit" className="rc-btn rc-btn-emerald rc-btn-lg" disabled={authLoading}>
        {authLoading ? 'Creating account...' : 'Create Account'}
      </button>

      <p className="rc-auth-switch">
        Already have an account?{' '}
        <button type="button" onClick={() => setIsLogin(true)}>
          Sign in
        </button>
      </p>
    </form>
  );
};

export default Register;
