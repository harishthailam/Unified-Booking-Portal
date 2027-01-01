import React, { useContext } from 'react';
import { Navigate } from 'react-router-dom';
import { GeneralContext } from '../context/GeneralContext';

const AuthProtector = ({ children, allowedRoles }) => {
  const { user } = useContext(GeneralContext);
  const storedType = user?.usertype || localStorage.getItem('userType');

  if (!storedType) {
    return <Navigate to="/auth" replace />;
  }

  if (Array.isArray(allowedRoles) && !allowedRoles.includes(storedType)) {
    return <Navigate to={storedType === 'admin' ? '/admin' : '/'} replace />;
  }

  return children;
};

export default AuthProtector;
