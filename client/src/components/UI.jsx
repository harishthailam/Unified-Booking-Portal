import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { TrainIcon } from './Icons';

export const Spinner = ({ label = 'Loading...' }) => (
  <div className="rc-loading-state">
    <div className="rc-spinner" />
    <p>{label}</p>
  </div>
);

export const AlertBanner = ({ type = 'error', message, onClose }) => {
  if (!message) return null;
  return (
    <div className={`rc-alert rc-alert-${type}`} role="alert">
      <span>{message}</span>
      {onClose && (
        <button type="button" className="rc-alert-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      )}
    </div>
  );
};

export const Toast = ({ toast, onClose }) => {
  if (!toast) return null;
  return (
    <div className={`rc-toast rc-toast-${toast.type || 'info'}`} role="status">
      <div className="rc-toast-dot" />
      <span>{toast.message}</span>
      <button type="button" className="rc-toast-close" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
};

export const EmptyState = ({ title, description, actionLabel, onAction, icon }) => (
  <div className="rc-empty-state">
    <div className="rc-empty-icon">{icon || <TrainIcon size={28} />}</div>
    <h3>{title}</h3>
    {description && <p>{description}</p>}
    {actionLabel && onAction && (
      <button type="button" className="rc-btn rc-btn-primary" onClick={onAction}>
        {actionLabel}
      </button>
    )}
  </div>
);

export const NotFound = () => {
  const navigate = useNavigate();
  return (
    <div className="rc-page-shell">
      <div className="rc-container" style={{ paddingTop: '4rem' }}>
        <EmptyState
          title="Page not found"
          description="The page you're looking for doesn't exist or has been moved."
          actionLabel="Back to Home"
          onAction={() => navigate('/')}
        />
      </div>
    </div>
  );
};

export const BrandLogo = ({ to = '/', subtitle }) => (
  <Link to={to} className="rc-brand">
    <span className="rc-brand-badge">
      <TrainIcon size={18} />
    </span>
    <span className="rc-brand-text">
      <strong>RailConnect</strong>
      {subtitle && <small>{subtitle}</small>}
    </span>
  </Link>
);
