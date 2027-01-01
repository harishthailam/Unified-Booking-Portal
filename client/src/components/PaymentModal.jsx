import React, { useMemo, useState } from 'react';
import '../styles/PaymentModal.css';
import { formatCurrency } from '../api';
import { AlertBanner } from './UI';
import { ArrowRightIcon, ShieldIcon } from './Icons';

const BANKS = [
  { id: 'SBI', name: 'State Bank of India', color: '#2563eb' },
  { id: 'HDFC', name: 'HDFC Bank', color: '#0284c7' },
  { id: 'ICICI', name: 'ICICI Bank', color: '#ea580c' },
  { id: 'AXIS', name: 'Axis Bank', color: '#be123c' },
  { id: 'KOTAK', name: 'Kotak Mahindra', color: '#dc2626' },
  { id: 'PNB', name: 'Punjab National', color: '#ca8a04' },
];

const WALLETS = [
  { id: 'Paytm Wallet', tag: 'Instant cashback' },
  { id: 'PhonePe Wallet', tag: 'Zero fee' },
  { id: 'Amazon Pay', tag: '1-click checkout' },
  { id: 'MobiKwik', tag: 'Fast pay' },
];

const UPI_APPS = ['GPay', 'PhonePe', 'Paytm', 'BHIM'];

function formatCardNumber(val) {
  return val
    .replace(/\D/g, '')
    .slice(0, 16)
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

function formatExpiry(val) {
  const digits = val.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 3) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

function detectCardBrand(num) {
  const d = num.replace(/\D/g, '');
  if (d.startsWith('4')) return 'Visa';
  if (/^5[1-5]/.test(d) || /^2(2[2-9]|[3-6]|7[01])/.test(d)) return 'Mastercard';
  if (/^(60|65|81|82|508)/.test(d)) return 'RuPay';
  if (/^3[47]/.test(d)) return 'Amex';
  return 'Card';
}

const StylizedQR = ({ orderId }) => {
  // Deterministic decorative matrix from orderId for clean SVG QR look
  const cells = useMemo(() => {
    const size = 19;
    const seedStr = orderId || 'RAILCONNECT';
    const out = [];
    const inFinder = (r, c) =>
      (r < 6 && c < 6) || (r < 6 && c >= size - 6) || (r >= size - 6 && c < 6);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (inFinder(r, c)) continue;
        const hash =
          (r * 31 + c * 17 + seedStr.charCodeAt((r + c) % seedStr.length)) % 11;
        if (hash < 5) out.push({ r, c });
      }
    }
    return out;
  }, [orderId]);

  return (
    <svg viewBox="0 0 190 190" className="rc-qr-svg" aria-label="UPI QR Code">
      <rect width="190" height="190" rx="12" fill="#f8fafc" />
      {[
        [10, 10],
        [130, 10],
        [10, 130],
      ].map(([x, y], i) => (
        <g key={i}>
          <rect x={x} y={y} width="50" height="50" rx="6" fill="#0f172a" />
          <rect x={x + 8} y={y + 8} width="34" height="34" rx="3" fill="#f8fafc" />
          <rect x={x + 15} y={y + 15} width="20" height="20" rx="2" fill="#0ea5e9" />
        </g>
      ))}
      {cells.map(({ r, c }) => (
        <rect
          key={`${r}-${c}`}
          x={c * 10 + 1}
          y={r * 10 + 1}
          width="8"
          height="8"
          rx="1.5"
          fill="#0f172a"
        />
      ))}
    </svg>
  );
};

const PaymentModal = ({
  open,
  order,
  mode = 'train',
  journeyDate,
  classLabel,
  onClose,
  onConfirmPayment,
}) => {
  const [method, setMethod] = useState('upi'); // upi | card | netbanking | wallet
  const [upiMode, setUpiMode] = useState('id'); // id | qr
  const [upiId, setUpiId] = useState('');
  const [upiApp, setUpiApp] = useState('GPay');

  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  const [selectedBank, setSelectedBank] = useState('SBI');
  const [selectedWallet, setSelectedWallet] = useState('Paytm Wallet');

  const [stage, setStage] = useState('form'); // form | processing | success
  const [error, setError] = useState('');
  const [resultBooking, setResultBooking] = useState(null);

  if (!open || !order) return null;

  const cardBrand = detectCardBrand(cardNumber);

  const validateAndBuildPayment = () => {
    if (method === 'upi') {
      if (upiMode === 'id') {
        const cleanUpi = upiId.trim();
        if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(cleanUpi)) {
          return { error: 'Enter a valid UPI ID (for example: name@okhdfc or 9876543210@ybl).' };
        }
        return { paymentMethod: 'upi', paymentDetail: `${upiApp} · ${cleanUpi}` };
      }
      return { paymentMethod: 'upi', paymentDetail: `UPI QR (${upiApp})` };
    }

    if (method === 'card') {
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 16) {
        return { error: 'Please enter a valid 13–16 digit card number.' };
      }
      if (!/^\d{2}\/\d{2}$/.test(cardExpiry)) {
        return { error: 'Please enter a valid expiry date (MM/YY).' };
      }
      const [mm, yy] = cardExpiry.split('/').map(Number);
      if (mm < 1 || mm > 12) {
        return { error: 'Expiry month must be between 01 and 12.' };
      }
      const nowYear = new Date().getFullYear() % 100;
      const nowMonth = new Date().getMonth() + 1;
      if (yy < nowYear || (yy === nowYear && mm < nowMonth)) {
        return { error: 'This card appears to be expired.' };
      }
      if (cardCvv.replace(/\D/g, '').length < 3) {
        return { error: 'Please enter a valid 3 or 4 digit CVV.' };
      }
      if (cardName.trim().length < 2) {
        return { error: 'Please enter the cardholder name.' };
      }
      // Never send raw card digits or CVV — only brand + last 4 digits
      return {
        paymentMethod: 'card',
        paymentDetail: `${cardBrand} •••• ${digits.slice(-4)}`,
      };
    }

    if (method === 'netbanking') {
      return {
        paymentMethod: 'netbanking',
        paymentDetail: `${selectedBank} NetBanking`,
      };
    }

    return {
      paymentMethod: 'wallet',
      paymentDetail: selectedWallet,
    };
  };

  const handlePayNow = async (e) => {
    e.preventDefault();
    setError('');
    const payment = validateAndBuildPayment();
    if (payment.error) {
      setError(payment.error);
      return;
    }

    setStage('processing');
    // Short realistic payment gateway handshake delay
    await new Promise((resolve) => setTimeout(resolve, 1400));

    try {
      const booking = await onConfirmPayment({
        paymentMethod: payment.paymentMethod,
        paymentDetail: payment.paymentDetail,
      });
      setResultBooking(booking);
      setStage('success');
    } catch (err) {
      setStage('form');
      setError(err?.message || 'Payment authorization failed. Please try again.');
    }
  };

  const handleBackdropClose = () => {
    if (stage === 'processing') return;
    onClose(stage === 'success' ? resultBooking : null);
  };

  return (
    <div className="rc-pay-backdrop" onClick={handleBackdropClose} role="dialog" aria-modal="true">
      <div className="rc-pay-modal" onClick={(e) => e.stopPropagation()}>
        {/* Left Order Summary Panel */}
        <div className={`rc-pay-summary ${mode}`}>
          <div className="rc-pay-brand">
            <span className="rc-pay-shield">
              <ShieldIcon size={20} />
            </span>
            <div>
              <strong>RailConnect Pay</strong>
              <small>Trusted Checkout · Sandbox</small>
            </div>
          </div>

          <div className="rc-pay-order-box">
            <span className="rc-pay-order-id rc-mono">Order {order.orderId}</span>
            <h3>{order.serviceName}</h3>
            <p className="rc-pay-route">
              {order.fromStation} <ArrowRightIcon size={13} /> {order.toStation}
            </p>
            <div className="rc-pay-tags">
              <span>{journeyDate}</span>
              <span>{classLabel}</span>
              <span>
                {order.passengerCount} pax
              </span>
            </div>
          </div>

          <div className="rc-pay-breakdown">
            {order.fareBreakdown ? (
              <>
                <div>
                  <span>Base Fare ({order.fareBreakdown.chargeableKm || 0} km)</span>
                  <strong>{formatCurrency(order.fareBreakdown.baseFare)}</strong>
                </div>
                {order.fareBreakdown.reservationCharge > 0 && (
                  <div>
                    <span>Reservation Charge</span>
                    <strong>{formatCurrency(order.fareBreakdown.reservationCharge)}</strong>
                  </div>
                )}
                {order.fareBreakdown.superfastCharge > 0 && (
                  <div>
                    <span>Superfast Surcharge</span>
                    <strong>{formatCurrency(order.fareBreakdown.superfastCharge)}</strong>
                  </div>
                )}
                {order.fareBreakdown.dynamicSurge > 0 && (
                  <div>
                    <span>Dynamic Surge (+{order.fareBreakdown.surgePercent}%)</span>
                    <strong>{formatCurrency(order.fareBreakdown.dynamicSurge)}</strong>
                  </div>
                )}
                {order.fareBreakdown.gst > 0 && (
                  <div>
                    <span>GST ({order.fareBreakdown.gstRatePercent}%)</span>
                    <strong>{formatCurrency(order.fareBreakdown.gst)}</strong>
                  </div>
                )}
              </>
            ) : (
              <div>
                <span>Base Fare (×{order.multiplier} class)</span>
                <strong>{formatCurrency(Math.round(order.baseFare * order.multiplier))}</strong>
              </div>
            )}
            <div>
              <span>Passengers</span>
              <strong>× {order.passengerCount}</strong>
            </div>
            <div>
              <span>Gateway Fee</span>
              <strong className="rc-pay-free">₹0 (Waived)</strong>
            </div>
            <div className="rc-pay-divider" />
            <div className="rc-pay-total">
              <span>Amount Payable</span>
              <strong>{formatCurrency(order.amount)}</strong>
            </div>
          </div>

          <div className="rc-pay-trust">
            <ShieldIcon size={14} />
            <span>Demo gateway · No real card or bank funds are charged.</span>
          </div>
        </div>

        {/* Right Interactive Payment Panel */}
        <div className="rc-pay-panel">
          {stage !== 'processing' && (
            <button
              type="button"
              className="rc-pay-close"
              onClick={handleBackdropClose}
              aria-label="Close payment gateway"
            >
              ×
            </button>
          )}

          {stage === 'processing' && (
            <div className="rc-pay-state">
              <div className="rc-pay-pulse-ring">
                <div className="rc-spinner" />
              </div>
              <h3>Verifying payment…</h3>
              <p>
                Authorizing {formatCurrency(order.amount)} with your {method.toUpperCase()} provider
                and allocating confirmed seats. Please don&apos;t close this window.
              </p>
            </div>
          )}

          {stage === 'success' && (
            <div className="rc-pay-state">
              <div className="rc-pay-check">✓</div>
              <h3>Payment Successful!</h3>
              <p>Your seats are confirmed and your digital boarding pass is ready.</p>
              <div className="rc-pay-receipt">
                <div>
                  <small>PNR Number</small>
                  <strong className="rc-mono">{resultBooking?.pnr || 'Confirmed'}</strong>
                </div>
                <div>
                  <small>Transaction ID</small>
                  <strong className="rc-mono">{resultBooking?.paymentId || order.orderId}</strong>
                </div>
                <div>
                  <small>Allocated Seats</small>
                  <strong className="rc-mono">{resultBooking?.seats || '—'}</strong>
                </div>
                <div>
                  <small>Amount Paid</small>
                  <strong>{formatCurrency(resultBooking?.totalPrice ?? order.amount)}</strong>
                </div>
              </div>
              <button
                type="button"
                className="rc-btn rc-btn-emerald rc-btn-lg"
                onClick={() => onClose(resultBooking)}
              >
                View My Boarding Pass
              </button>
            </div>
          )}

          {stage === 'form' && (
            <form className="rc-pay-form" onSubmit={handlePayNow} noValidate>
              <div className="rc-pay-header">
                <h3>Select Payment Method</h3>
                <span className="rc-badge rc-badge-confirmed">Instant Confirmation</span>
              </div>

              <div className="rc-pay-tabs" role="tablist">
                {[
                  { key: 'upi', label: 'UPI / QR' },
                  { key: 'card', label: 'Card' },
                  { key: 'netbanking', label: 'NetBanking' },
                  { key: 'wallet', label: 'Wallets' },
                ].map((t) => (
                  <button
                    type="button"
                    key={t.key}
                    role="tab"
                    aria-selected={method === t.key}
                    className={method === t.key ? 'active' : ''}
                    onClick={() => {
                      setMethod(t.key);
                      setError('');
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <AlertBanner type="error" message={error} onClose={() => setError('')} />

              {method === 'upi' && (
                <div className="rc-pay-section">
                  <div className="rc-upi-mode-toggle">
                    <button
                      type="button"
                      className={upiMode === 'id' ? 'active' : ''}
                      onClick={() => setUpiMode('id')}
                    >
                      Pay via UPI ID
                    </button>
                    <button
                      type="button"
                      className={upiMode === 'qr' ? 'active' : ''}
                      onClick={() => setUpiMode('qr')}
                    >
                      Scan QR Code
                    </button>
                  </div>

                  <div className="rc-upi-apps">
                    {UPI_APPS.map((app) => (
                      <button
                        type="button"
                        key={app}
                        className={upiApp === app ? 'active' : ''}
                        onClick={() => setUpiApp(app)}
                      >
                        {app}
                      </button>
                    ))}
                  </div>

                  {upiMode === 'id' ? (
                    <div className="rc-field">
                      <label htmlFor="payUpiId">UPI ID ({upiApp})</label>
                      <input
                        id="payUpiId"
                        type="text"
                        className="rc-input rc-mono"
                        placeholder="yourname@okhdfc"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                      />
                      <small className="rc-pay-hint">
                        Demo tip: any format like <code>harish@okaxis</code> works.
                      </small>
                    </div>
                  ) : (
                    <div className="rc-qr-box">
                      <StylizedQR orderId={order.orderId} />
                      <div>
                        <strong>Scan with {upiApp} or any UPI app</strong>
                        <p>
                          Amount <b>{formatCurrency(order.amount)}</b> is pre-filled. Click pay
                          below once scanned.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {method === 'card' && (
                <div className="rc-pay-section">
                  <div className="rc-field">
                    <label htmlFor="payCardNumber">
                      Card Number <span className="rc-card-brand-pill">{cardBrand}</span>
                    </label>
                    <input
                      id="payCardNumber"
                      type="text"
                      inputMode="numeric"
                      className="rc-input rc-mono"
                      placeholder="4242 4242 4242 4242"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                    />
                  </div>
                  <div className="rc-form-grid-2">
                    <div className="rc-field">
                      <label htmlFor="payCardExpiry">Expiry (MM/YY)</label>
                      <input
                        id="payCardExpiry"
                        type="text"
                        inputMode="numeric"
                        className="rc-input rc-mono"
                        placeholder="08/29"
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(formatExpiry(e.target.value))}
                      />
                    </div>
                    <div className="rc-field">
                      <label htmlFor="payCardCvv">CVV</label>
                      <input
                        id="payCardCvv"
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        className="rc-input rc-mono"
                        placeholder="•••"
                        value={cardCvv}
                        onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      />
                    </div>
                  </div>
                  <div className="rc-field">
                    <label htmlFor="payCardName">Cardholder Name</label>
                    <input
                      id="payCardName"
                      type="text"
                      className="rc-input"
                      placeholder="Name on card"
                      value={cardName}
                      onChange={(e) => setCardName(e.target.value)}
                    />
                  </div>
                  <small className="rc-pay-hint">
                    Card details are validated locally only and never stored on the server.
                  </small>
                </div>
              )}

              {method === 'netbanking' && (
                <div className="rc-pay-section">
                  <div className="rc-bank-grid">
                    {BANKS.map((bank) => (
                      <button
                        type="button"
                        key={bank.id}
                        className={`rc-bank-card ${selectedBank === bank.id ? 'active' : ''}`}
                        onClick={() => setSelectedBank(bank.id)}
                      >
                        <span className="rc-bank-dot" style={{ background: bank.color }}>
                          {bank.id.slice(0, 2)}
                        </span>
                        <div>
                          <strong>{bank.id}</strong>
                          <small>{bank.name}</small>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {method === 'wallet' && (
                <div className="rc-pay-section">
                  <div className="rc-wallet-list">
                    {WALLETS.map((w) => (
                      <button
                        type="button"
                        key={w.id}
                        className={`rc-wallet-item ${selectedWallet === w.id ? 'active' : ''}`}
                        onClick={() => setSelectedWallet(w.id)}
                      >
                        <strong>{w.id}</strong>
                        <small>{w.tag}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rc-pay-actions">
                <button
                  type="submit"
                  className={`rc-btn rc-btn-lg rc-pay-submit ${
                    mode === 'metro' ? 'rc-btn-emerald' : 'rc-btn-primary'
                  }`}
                >
                  Pay {formatCurrency(order.amount)} Securely
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default PaymentModal;
