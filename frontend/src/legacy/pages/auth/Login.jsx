import React, { useState, useContext } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { LogIn, Mail, Lock, Eye, EyeOff } from 'lucide-react';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const { login } = useContext(AuthContext);
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const { role } = await login({ email, password });
      
      // Redirect based on role
      if (role === 'superadmin') navigate('/admin/dashboard');
      else if (role === 'recruiter') navigate('/recruiter/dashboard');
      else navigate('/applicant/dashboard');
      
    } catch (err) {
      if (!err.response) {
        setError('Network Error: The backend server is unreachable. Please ensure it is running.');
      } else {
        setError(err.response?.data?.detail || 'Invalid email or password. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={styles.page}>
      {/* Animated background elements */}
      <div style={styles.bgGradient} />
      <div style={styles.orbOne} />
      <div style={styles.orbTwo} />
      <div style={styles.orbThree} />
      
      {/* Floating particles */}
      <div style={styles.particlesContainer}>
        {[...Array(6)].map((_, i) => (
          <div key={i} style={{...styles.particle, ...styles[`particle${i + 1}`]}} />
        ))}
      </div>

      <div style={styles.container}>
        {/* Left side - Branding */}
        <div style={styles.brandingSide}>
          <div style={styles.brandingContent}>
            <div style={styles.logoMark}>
              <span style={styles.logoText}>N</span>
            </div>
            <h1 style={styles.brandTitle}>NextGenRecruit</h1>
            <p style={styles.brandTagline}>AI-Powered Hiring Platform</p>
            <div style={styles.brandFeatures}>
              <div style={styles.featureItem}>
                <div style={styles.featureDot} />
                <span>Smart Candidate Matching</span>
              </div>
              <div style={styles.featureItem}>
                <div style={styles.featureDot} />
                <span>AI-Driven Interviews</span>
              </div>
              <div style={styles.featureItem}>
                <div style={styles.featureDot} />
                <span>Enterprise Security</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right side - Login Form */}
        <div style={styles.formSide}>
          <div style={styles.formCard}>
            <div style={styles.formHeader}>
              <h2 style={styles.formTitle}>Welcome back</h2>
              <p style={styles.formSubtitle}>Sign in to continue to your dashboard</p>
            </div>

            {error && (
              <div style={styles.errorBox}>
                <div style={styles.errorIcon}>!</div>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} style={styles.form}>
              <div style={styles.inputGroup}>
                <label style={styles.label} htmlFor="email">Email address</label>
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

              <div style={styles.inputGroup}>
                <div style={styles.labelRow}>
                  <label style={styles.label} htmlFor="password">Password</label>
                  <Link to="/forgot-password" style={styles.forgotLink}>Forgot password?</Link>
                </div>
                <div style={styles.inputWrapper}>
                  <Lock size={18} style={styles.inputIcon} />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    style={styles.input}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={styles.eyeButton}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                style={{
                  ...styles.submitButton,
                  ...(isLoading ? styles.submitButtonDisabled : {})
                }}
              >
                {isLoading ? (
                  <div style={styles.spinner} />
                ) : (
                  <>
                    <LogIn size={18} />
                    <span>Sign In</span>
                  </>
                )}
              </button>
            </form>

            <div style={styles.divider}>
              <span style={styles.dividerLine} />
              <span style={styles.dividerText}>New to NextGenRecruit?</span>
              <span style={styles.dividerLine} />
            </div>

            <Link to="/register" style={styles.registerLink}>
              Create an account
            </Link>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes float {
          0%, 100% { transform: translateY(0) rotate(0deg); }
          50% { transform: translateY(-20px) rotate(5deg); }
        }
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
        @keyframes gradientShift {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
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
  },
  bgGradient: {
    position: 'absolute',
    inset: 0,
    background: 'radial-gradient(ellipse at 30% 20%, rgba(59, 130, 246, 0.08) 0%, transparent 50%), radial-gradient(ellipse at 70% 80%, rgba(139, 92, 246, 0.08) 0%, transparent 50%)',
  },
  orbOne: {
    position: 'absolute',
    top: '10%',
    left: '15%',
    width: 400,
    height: 400,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(59, 130, 246, 0.12) 0%, transparent 70%)',
    filter: 'blur(40px)',
    animation: 'pulse 8s ease-in-out infinite',
  },
  orbTwo: {
    position: 'absolute',
    bottom: '10%',
    right: '10%',
    width: 500,
    height: 500,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(139, 92, 246, 0.1) 0%, transparent 70%)',
    filter: 'blur(60px)',
    animation: 'pulse 10s ease-in-out infinite 2s',
  },
  orbThree: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 600,
    height: 600,
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(14, 165, 233, 0.05) 0%, transparent 60%)',
    filter: 'blur(80px)',
  },
  particlesContainer: {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
  },
  particle: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: '50%',
    background: 'rgba(99, 102, 241, 0.4)',
  },
  particle1: { top: '20%', left: '10%', animation: 'float 6s ease-in-out infinite' },
  particle2: { top: '60%', left: '20%', animation: 'float 8s ease-in-out infinite 1s', background: 'rgba(139, 92, 246, 0.4)' },
  particle3: { top: '30%', right: '15%', animation: 'float 7s ease-in-out infinite 0.5s' },
  particle4: { bottom: '25%', right: '25%', animation: 'float 9s ease-in-out infinite 1.5s', background: 'rgba(14, 165, 233, 0.4)' },
  particle5: { top: '45%', left: '40%', animation: 'float 5s ease-in-out infinite 0.8s' },
  particle6: { bottom: '40%', left: '60%', animation: 'float 7s ease-in-out infinite 2s', background: 'rgba(139, 92, 246, 0.4)' },
  container: {
    display: 'flex',
    width: '100%',
    maxWidth: 1000,
    minHeight: 600,
    margin: '0 24px',
    borderRadius: 24,
    overflow: 'hidden',
    background: 'rgba(255, 255, 255, 0.02)',
    backdropFilter: 'blur(40px)',
    border: '1px solid rgba(255, 255, 255, 0.06)',
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05) inset',
    position: 'relative',
    zIndex: 10,
    animation: 'slideUp 0.6s ease-out',
  },
  brandingSide: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 48,
    background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.1) 0%, rgba(139, 92, 246, 0.1) 100%)',
    borderRight: '1px solid rgba(255, 255, 255, 0.06)',
    position: 'relative',
  },
  brandingContent: {
    textAlign: 'center',
  },
  logoMark: {
    width: 72,
    height: 72,
    borderRadius: 20,
    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 24px',
    boxShadow: '0 20px 40px -12px rgba(99, 102, 241, 0.4)',
  },
  logoText: {
    fontSize: 32,
    fontWeight: 800,
    color: '#fff',
    letterSpacing: '-0.02em',
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: 700,
    color: '#f1f5f9',
    margin: '0 0 8px',
    letterSpacing: '-0.02em',
  },
  brandTagline: {
    fontSize: 14,
    color: '#64748b',
    margin: '0 0 40px',
  },
  brandFeatures: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
  },
  featureItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    fontSize: 14,
    color: '#94a3b8',
  },
  featureDot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
  },
  formSide: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 48,
  },
  formCard: {
    width: '100%',
    maxWidth: 380,
  },
  formHeader: {
    marginBottom: 32,
  },
  formTitle: {
    fontSize: 28,
    fontWeight: 700,
    color: '#f1f5f9',
    margin: '0 0 8px',
    letterSpacing: '-0.02em',
  },
  formSubtitle: {
    fontSize: 14,
    color: '#64748b',
    margin: 0,
  },
  errorBox: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '14px 16px',
    background: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    borderRadius: 12,
    marginBottom: 24,
    fontSize: 13,
    color: '#f87171',
  },
  errorIcon: {
    width: 20,
    height: 20,
    borderRadius: '50%',
    background: 'rgba(239, 68, 68, 0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 12,
    fontWeight: 700,
    flexShrink: 0,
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
  labelRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 13,
    fontWeight: 600,
    color: '#cbd5e1',
  },
  forgotLink: {
    fontSize: 13,
    fontWeight: 600,
    color: '#60a5fa',
    textDecoration: 'none',
    transition: 'color 0.2s',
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
  eyeButton: {
    position: 'absolute',
    right: 12,
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    padding: 4,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'color 0.2s',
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
    marginTop: 8,
  },
  submitButtonDisabled: {
    opacity: 0.7,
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
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    margin: '32px 0 24px',
  },
  dividerLine: {
    flex: 1,
    height: 1,
    background: 'rgba(255, 255, 255, 0.08)',
  },
  dividerText: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  registerLink: {
    display: 'block',
    textAlign: 'center',
    padding: '14px 24px',
    fontSize: 14,
    fontWeight: 600,
    color: '#cbd5e1',
    background: 'rgba(255, 255, 255, 0.05)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: 12,
    textDecoration: 'none',
    transition: 'all 0.2s',
  },
};

export default Login;
