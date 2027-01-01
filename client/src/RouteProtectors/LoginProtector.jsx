import React, { useContext } from 'react';
import { Navigate } from 'react-router-dom';
import { GeneralContext } from '../context/GeneralContext';

const LoginProtector = ({ children }) => {
  const { user } = useContext(GeneralContext);
  const userType = user?.usertype || localStorage.getItem('userType');

  if (userType === 'customer') {
    return <Navigate to="/" replace />;
  }
  if (userType === 'admin') {
    return <Navigate to="/admin" replace />;
  }

  return children;
};

export default LoginProtector;
