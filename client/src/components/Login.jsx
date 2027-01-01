import React, { useContext, useState } from 'react';
import { GeneralContext } from '../context/GeneralContext';
import { AlertBanner } from './UI';

const Login = ({ setIsLogin }) => {
  const { email, setEmail, password, setPassword, login, authError, setAuthError, authLoading } =
    useContext(GeneralContext);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    await login({ email, password });
  };

  return (
    <form className="rc-auth-form" onSubmit={handleLogin} noValidate>
      <h2>Welcome back</h2>
      <p className="rc-auth-subtitle">Sign in to book tickets and manage your journeys.</p>

      <AlertBanner type="error" message={authError} onClose={() => setAuthError('')} />

      <div className="rc-field">
        <label htmlFor="loginEmail">Email Address</label>
        <input
          type="email"
          id="loginEmail"
          className="rc-input"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </div>

      <div className="rc-field">
        <label htmlFor="loginPassword">Password</label>
        <div className="rc-password-wrap">
          <input
            type={showPassword ? 'text' : 'password'}
            id="loginPassword"
            className="rc-input"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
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

      <button type="submit" className="rc-btn rc-btn-primary rc-btn-lg" disabled={authLoading}>
        {authLoading ? 'Signing in...' : 'Sign In'}
      </button>

      <p className="rc-auth-switch">
        New to RailConnect?{' '}
        <button type="button" onClick={() => setIsLogin(false)}>
          Create an account
        </button>
      </p>
    </form>
  );
};

export default Login;
