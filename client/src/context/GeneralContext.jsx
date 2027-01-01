import React, { createContext, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getErrorMessage } from '../api';
import { Toast } from '../components/UI';

export const GeneralContext = createContext();

function readStoredUser() {
  const userId = localStorage.getItem('userId');
  const userType = localStorage.getItem('userType');
  const username = localStorage.getItem('username');
  const email = localStorage.getItem('email');
  if (!userId || !userType) return null;
  return { _id: userId, usertype: userType, username: username || '', email: email || '' };
}

function readBookingDraft() {
  try {
    const raw = sessionStorage.getItem('bookingDraft');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const GeneralContextProvider = ({ children }) => {
  const [user, setUser] = useState(readStoredUser);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usertype, setUsertype] = useState('customer');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [bookingDraft, setBookingDraftState] = useState(readBookingDraft);
  const [ticketBookingDate, setTicketBookingDate] = useState(
    () => readBookingDraft()?.journeyDate || ''
  );

  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const setBookingDraft = useCallback((draft) => {
    setBookingDraftState(draft);
    if (draft?.journeyDate) {
      setTicketBookingDate(draft.journeyDate);
    }
    try {
      if (draft) sessionStorage.setItem('bookingDraft', JSON.stringify(draft));
      else sessionStorage.removeItem('bookingDraft');
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistUser = (userData) => {
    localStorage.setItem('userId', userData._id);
    localStorage.setItem('userType', userData.usertype);
    localStorage.setItem('username', userData.username);
    localStorage.setItem('email', userData.email);
    setUser(userData);
  };

  const login = async (credentials) => {
    const loginEmail = (credentials?.email ?? email).trim();
    const loginPassword = credentials?.password ?? password;

    if (!loginEmail || !loginPassword) {
      setAuthError('Please enter both your email and password.');
      return false;
    }

    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await api.post('/login', { email: loginEmail, password: loginPassword });
      persistUser(res.data);
      setPassword('');
      showToast(`Welcome back, ${res.data.username}!`, 'success');
      if (res.data.usertype === 'admin') {
        navigate('/admin');
      } else {
        navigate('/');
      }
      return true;
    } catch (err) {
      setAuthError(getErrorMessage(err, 'Invalid email or password.'));
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const register = async (payload) => {
    const regName = (payload?.username ?? username).trim();
    const regEmail = (payload?.email ?? email).trim();
    const regPassword = payload?.password ?? password;
    const regType = payload?.usertype ?? usertype;

    if (!regName || regName.length < 2) {
      setAuthError('Username must be at least 2 characters.');
      return false;
    }
    if (!regEmail) {
      setAuthError('Please enter a valid email address.');
      return false;
    }
    if (!regPassword || regPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return false;
    }
    if (!['customer', 'admin'].includes(regType)) {
      setAuthError('Please select an account type.');
      return false;
    }

    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await api.post('/register', {
        username: regName,
        email: regEmail,
        usertype: regType,
        password: regPassword,
      });
      persistUser(res.data);
      setPassword('');
      showToast(`Account created! Welcome, ${res.data.username}.`, 'success');
      if (res.data.usertype === 'admin') {
        navigate('/admin');
      } else {
        navigate('/');
      }
      return true;
    } catch (err) {
      setAuthError(getErrorMessage(err, 'Registration failed. Please try again.'));
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const logout = () => {
    localStorage.removeItem('userId');
    localStorage.removeItem('userType');
    localStorage.removeItem('username');
    localStorage.removeItem('email');
    sessionStorage.removeItem('bookingDraft');
    setUser(null);
    setBookingDraftState(null);
    setTicketBookingDate('');
    setAuthError('');
    showToast('You have been logged out.', 'info');
    navigate('/');
  };

  return (
    <GeneralContext.Provider
      value={{
        user,
        login,
        register,
        logout,
        username,
        setUsername,
        email,
        setEmail,
        password,
        setPassword,
        usertype,
        setUsertype,
        authError,
        setAuthError,
        authLoading,
        ticketBookingDate,
        setTicketBookingDate,
        bookingDraft,
        setBookingDraft,
        showToast,
      }}
    >
      {children}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </GeneralContext.Provider>
  );
};

export default GeneralContextProvider;
