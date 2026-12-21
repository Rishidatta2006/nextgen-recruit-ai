import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft, CheckCircle2, Shield, Sparkles } from 'lucide-react';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setIsLoading(true);
    
    // Simulate API call for demo purposes
    setTimeout(() => {
      setIsLoading(false);
      setIsSubmitted(true);
    }, 1200);
  };

  return (
    <div style={styles.page}>
      {/* Animated background elements */}
      <div style={styles.bgGradient} />
      <div style={styles.orbOne} />
      <div style={styles.orbTwo} />

      <div style={styles.container}>
        <div style={styles.card}>
          {!isSubmitted ? (
            <>
              <div style={styles.iconWrapper}>
                <div style={styles.iconRing}>
                  <div style={styles.iconInner}>
                    <Mail size={28} />
                  </div>
                </div>
                <div style={styles.sparkle1}><Sparkles size={14} /></div>
                <div style={styles.sparkle2}><Sparkles size={12} /></div>
              </div>

              <div style={styles.header}>
                <h2 style={styles.title}>Forgot password?</h2>
                <p style={styles.subtitle}>
                  No worries, we&apos;ll send you reset instructions to your email.
                </p>
              </div>

              <form onSubmit={handleSubmit} style={styles.form}>
                <div style={styles.inputGroup}>
                  <label style={styles.label} htmlFor="email">
                    Email address
                  </label>
                  <div style={styles.inputWrapper}>
                    <Mail size={18} style={styles.inputIcon} />
                    <input
                      id="email"
                      type="email"
                      required
                      style={styles.input}
                      placeholder="you@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || !email}
                  style={{
                    ...styles.submitButton,
                    ...((isLoading || !email) ? styles.submitButtonDisabled : {})
                  }}
                >
                  {isLoading ? (
                    <div style={styles.spinner} />
                  ) : (
                    'Reset password'
                  )}
                </button>
              </form>

              <div style={styles.securityNote}>
                <Shield size={14} style={styles.securityIcon} />
                <span>Your information is secure and encrypted</span>
              </div>
            </>
          ) : (
            <div style={styles.successState}>
              <div style={styles.successIconWrapper}>
                <div style={styles.successPulse} />
                <div style={styles.successIcon}>
                  <CheckCircle2 size={36} />
                </div>
              </div>

              <h2 style={styles.successTitle}>Check your email</h2>
              <p style={styles.successText}>
                We sent a password reset link to
              </p>
              <p style={styles.successEmail}>{email}</p>

              <div style={styles.successHint}>
                <p style={styles.hintText}>
                  Didn&apos;t receive the email? Check your spam folder or
                </p>
                <button
                  onClick={() => setIsSubmitted(false)}
                  style={styles.resendButton}
                >
                  try another email address
                </button>
              </div>
            </div>
          )}

          <Link to="/login" style={styles.backLink}>
            <ArrowLeft size={16} />
            <span>Back to sign in</span>
          </Link>
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 0.4; transform: scale(1); }
          50% { opacity: 0.8; transform: scale(1.05); }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-8px); }
        }
        @keyframes sparkle {
          0%, 100% { opacity: 0; transform: scale(0.8); }
          50% { opacity: 1; transform: scale(1); }
        }
        @keyframes successPulse {
          0% { transform: scale(1); opacity: 0.6; }
          100% { transform: scale(2); opacity: 0; }
        }
      `}</style>
    </div>
  );
};

const styles = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#0a0a0f',
    position: 'relative',
    overflow: 'hidden',
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    padding: '24px',
  },
  bgGradient: {
    position: 'absolute',
    inset: 0,
    background: 'radial-gradient(ellipse at 50% 30%, rgba(59, 130, 246, 0.1) 0%, transparent 50%), radial-gradient(ellipse at 50% 70%, rgba(139, 92, 246, 0.08) 0%, transparent 50%)',
  },
  orbOne: {
    position: 'absolute',
    top: '20%',
    left: '30%',
    width: 400,
    height: 400,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(59, 130, 246, 0.12) 0%, transparent 70%)',
    filter: 'blur(50px)',
    animation: 'pulse 8s ease-in-out infinite',
  },
  orbTwo: {
    position: 'absolute',
    bottom: '20%',
    right: '30%',
    width: 350,
    height: 350,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(139, 92, 246, 0.1) 0%, transparent 70%)',
    filter: 'blur(50px)',
    animation: 'pulse 10s ease-in-out infinite 2s',
  },
  container: {
    width: '100%',
    maxWidth: 440,
    position: 'relative',
    zIndex: 10,
  },
  card: {
    background: 'rgba(255, 255, 255, 0.02)',
    backdropFilter: 'blur(40px)',
    border: '1px solid rgba(255, 255, 255, 0.06)',
    borderRadius: 24,
    padding: '48px 40px',
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05) inset',
    animation: 'slideUp 0.6s ease-out',
  },
  iconWrapper: {
    position: 'relative',
    width: 80,
    height: 80,
    margin: '0 auto 28px',
  },
  iconRing: {
    width: '100%',
    height: '100%',
    borderRadius: '50%',
    background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.15) 0%, rgba(139, 92, 246, 0.15) 100%)',
    border: '1px solid rgba(59, 130, 246, 0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    animation: 'float 4s ease-in-out infinite',
  },
  iconInner: {
    width: 56,
    height: 56,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    boxShadow: '0 10px 30px -8px rgba(99, 102, 241, 0.5)',
  },
  sparkle1: {
    position: 'absolute',
    top: 0,
    right: 0,
    color: '#3b82f6',
    animation: 'sparkle 2s ease-in-out infinite',
  },
  sparkle2: {
    position: 'absolute',
    bottom: 8,
    left: 0,
    color: '#8b5cf6',
    animation: 'sparkle 2s ease-in-out infinite 0.5s',
  },
  header: {
    textAlign: 'center',
    marginBottom: 32,
  },
  title: {
    fontSize: 26,
    fontWeight: 700,
    color: '#f1f5f9',
    margin: '0 0 10px',
    letterSpacing: '-0.02em',
  },
  subtitle: {
    fontSize: 14,
    color: '#94a3b8',
    fontWeight: 500,
    margin: 0,
    lineHeight: 1.6,
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: 600,
    color: '#cbd5e1',
  },
  inputWrapper: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
  },
  inputIcon: {
    position: 'absolute',
    left: 16,
    color: '#94a3b8',
    pointerEvents: 'none',
  },
  input: {
    width: '100%',
    padding: '14px 16px 14px 48px',
    fontSize: 14,
    color: '#ffffff',
    background: 'rgba(255, 255, 255, 0.05)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: 12,
    outline: 'none',
    transition: 'all 0.2s',
  },
  submitButton: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: '14px 24px',
    fontSize: 14,
    fontWeight: 600,
    color: '#fff',
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    border: 'none',
    borderRadius: 12,
    cursor: 'pointer',
    transition: 'all 0.2s',
    boxShadow: '0 10px 20px -10px rgba(99, 102, 241, 0.5)',
  },
  submitButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
  spinner: {
    width: 20,
    height: 20,
    border: '2px solid rgba(255, 255, 255, 0.3)',
    borderTopColor: '#fff',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  securityNote: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
    fontSize: 12,
    fontWeight: 500,
    color: '#94a3b8',
  },
  securityIcon: {
    color: '#3b82f6',
  },
  successState: {
    textAlign: 'center',
  },
  successIconWrapper: {
    position: 'relative',
    width: 80,
    height: 80,
    margin: '0 auto 28px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  successPulse: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: '50%',
    background: 'rgba(34, 197, 94, 0.2)',
    animation: 'successPulse 2s ease-out infinite',
  },
  successIcon: {
    width: 80,
    height: 80,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    boxShadow: '0 10px 30px -8px rgba(34, 197, 94, 0.5)',
    position: 'relative',
  },
  successTitle: {
    fontSize: 24,
    fontWeight: 700,
    color: '#f1f5f9',
    margin: '0 0 12px',
    letterSpacing: '-0.02em',
  },
  successText: {
    fontSize: 14,
    fontWeight: 500,
    color: '#94a3b8',
    margin: '0 0 4px',
  },
  successEmail: {
    fontSize: 14,
    fontWeight: 600,
    color: '#e2e8f0',
    margin: '0 0 28px',
  },
  successHint: {
    padding: '16px',
    background: 'rgba(255, 255, 255, 0.02)',
    borderRadius: 12,
    border: '1px solid rgba(255, 255, 255, 0.06)',
  },
  hintText: {
    fontSize: 13,
    fontWeight: 500,
    color: '#94a3b8',
    margin: '0 0 8px',
  },
  resendButton: {
    background: 'none',
    border: 'none',
    color: '#60a5fa',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    padding: 0,
  },
  backLink: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 32,
    fontSize: 14,
    fontWeight: 600,
    color: '#94a3b8',
    textDecoration: 'none',
    transition: 'color 0.2s',
  },
};

export default ForgotPassword;
