import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import { UserPlus, Mail, Lock, User, Briefcase, Eye, EyeOff, CheckCircle } from 'lucide-react';

const Register = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: 'applicant'
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const navigate = useNavigate();

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      await api.post('/auth/register', formData);
      navigate('/login');
    } catch (err) {
      setError(err.response?.data?.detail || 'Registration failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const roleOptions = [
    { value: 'applicant', label: 'Job Seeker', description: 'Find opportunities and showcase your skills', icon: User },
    { value: 'recruiter', label: 'Recruiter', description: 'Post jobs and find top talent', icon: Briefcase },
  ];

  return (
    <div style={styles.page}>
      {/* Animated background elements */}
      <div style={styles.bgGradient} />
      <div style={styles.orbOne} />
      <div style={styles.orbTwo} />
      <div style={styles.orbThree} />

      <div style={styles.container}>
        {/* Left side - Branding */}
        <div style={styles.brandingSide}>
          <div style={styles.brandingContent}>
            <div style={styles.logoMark}>
              <span style={styles.logoText}>N</span>
            </div>
            <h1 style={styles.brandTitle}>Join NextGenRecruit</h1>
            <p style={styles.brandTagline}>Start your journey with AI-powered hiring</p>
            
            <div style={styles.benefitsList}>
              <div style={styles.benefitItem}>
                <CheckCircle size={18} style={styles.benefitIcon} />
                <div>
                  <h4 style={styles.benefitTitle}>Smart Matching</h4>
                  <p style={styles.benefitDesc}>AI-powered job recommendations</p>
                </div>
              </div>
              <div style={styles.benefitItem}>
                <CheckCircle size={18} style={styles.benefitIcon} />
                <div>
                  <h4 style={styles.benefitTitle}>Quick Applications</h4>
                  <p style={styles.benefitDesc}>Apply with just a few clicks</p>
                </div>
              </div>
              <div style={styles.benefitItem}>
                <CheckCircle size={18} style={styles.benefitIcon} />
                <div>
                  <h4 style={styles.benefitTitle}>Real-time Updates</h4>
                  <p style={styles.benefitDesc}>Track your application status</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right side - Register Form */}
        <div style={styles.formSide}>
          <div style={styles.formCard}>
            <div style={styles.formHeader}>
              <h2 style={styles.formTitle}>Create account</h2>
              <p style={styles.formSubtitle}>Fill in your details to get started</p>
            </div>

            {error && (
              <div style={styles.errorBox}>
                <div style={styles.errorIcon}>!</div>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleRegister} style={styles.form}>
              <div style={styles.inputGroup}>
                <label style={styles.label} htmlFor="name">Full Name</label>
                <div style={styles.inputWrapper}>
                  <User size={18} style={styles.inputIcon} />
                  <input
                    id="name"
                    name="name"
                    type="text"
                    required
                    style={styles.input}
                    placeholder="John Doe"
                    value={formData.name}
                    onChange={handleChange}
                  />
                </div>
              </div>

              <div style={styles.inputGroup}>
                <label style={styles.label} htmlFor="email">Email address</label>
                <div style={styles.inputWrapper}>
                  <Mail size={18} style={styles.inputIcon} />
                  <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    style={styles.input}
                    placeholder="you@company.com"
                    value={formData.email}
                    onChange={handleChange}
                  />
                </div>
              </div>

              <div style={styles.inputGroup}>
                <label style={styles.label} htmlFor="password">Password</label>
                <div style={styles.inputWrapper}>
                  <Lock size={18} style={styles.inputIcon} />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    style={styles.input}
                    placeholder="Create a strong password"
                    value={formData.password}
                    onChange={handleChange}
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

              <div style={styles.inputGroup}>
                <label style={styles.label}>I want to...</label>
                <div style={styles.roleSelector}>
                  {roleOptions.map((option) => {
                    const Icon = option.icon;
                    const isSelected = formData.role === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setFormData({ ...formData, role: option.value })}
                        style={{
                          ...styles.roleOption,
                          ...(isSelected ? styles.roleOptionSelected : {})
                        }}
                      >
                        <div style={{
                          ...styles.roleIconWrap,
                          ...(isSelected ? styles.roleIconWrapSelected : {})
                        }}>
                          <Icon size={20} />
                        </div>
                        <div style={styles.roleContent}>
                          <span style={styles.roleLabel}>{option.label}</span>
                          <span style={styles.roleDesc}>{option.description}</span>
                        </div>
                        {isSelected && (
                          <div style={styles.roleCheck}>
                            <CheckCircle size={18} />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p style={styles.roleNote}>Super Admins cannot register manually.</p>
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
                    <UserPlus size={18} />
                    <span>Create Account</span>
                  </>
                )}
              </button>
            </form>

            <p style={styles.loginPrompt}>
              Already have an account?{' '}
              <Link to="/login" style={styles.loginLink}>Sign in</Link>
            </p>
          </div>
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
    padding: '24px 0',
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
  container: {
    display: 'flex',
    width: '100%',
    maxWidth: 1000,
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
  },
  brandingContent: {
    maxWidth: 320,
  },
  logoMark: {
    width: 72,
    height: 72,
    borderRadius: 20,
    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    boxShadow: '0 20px 40px -12px rgba(99, 102, 241, 0.4)',
  },
  logoText: {
    fontSize: 32,
    fontWeight: 800,
    color: '#fff',
    letterSpacing: '-0.02em',
  },
  brandTitle: {
    fontSize: 26,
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
  benefitsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },
  benefitItem: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 14,
  },
  benefitIcon: {
    color: '#3b82f6',
    flexShrink: 0,
    marginTop: 2,
  },
  benefitTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: '#e2e8f0',
    margin: '0 0 4px',
  },
  benefitDesc: {
    fontSize: 13,
    color: '#64748b',
    margin: 0,
  },
  formSide: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px 48px',
    overflowY: 'auto',
  },
  formCard: {
    width: '100%',
    maxWidth: 380,
  },
  formHeader: {
    marginBottom: 28,
  },
  formTitle: {
    fontSize: 26,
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
    gap: 18,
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
  roleSelector: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  roleOption: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    padding: '14px 16px',
    background: 'rgba(255, 255, 255, 0.02)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    cursor: 'pointer',
    textAlign: 'left',
    transition: 'all 0.2s',
    position: 'relative',
  },
  roleOptionSelected: {
    background: 'rgba(59, 130, 246, 0.08)',
    borderColor: 'rgba(59, 130, 246, 0.3)',
  },
  roleIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    background: 'rgba(255, 255, 255, 0.04)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#64748b',
    flexShrink: 0,
  },
  roleIconWrapSelected: {
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    color: '#fff',
  },
  roleContent: {
    flex: 1,
    minWidth: 0,
  },
  roleLabel: {
    display: 'block',
    fontSize: 14,
    fontWeight: 600,
    color: '#e2e8f0',
    marginBottom: 2,
  },
  roleDesc: {
    display: 'block',
    fontSize: 12,
    fontWeight: 500,
    color: '#94a3b8',
  },
  roleCheck: {
    color: '#3b82f6',
    flexShrink: 0,
  },
  roleNote: {
    fontSize: 11.5,
    color: '#94a3b8',
    margin: '8px 0 0',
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
  loginPrompt: {
    marginTop: 28,
    textAlign: 'center',
    fontSize: 14,
    color: '#94a3b8',
    fontWeight: 500,
  },
  loginLink: {
    color: '#60a5fa',
    fontWeight: 600,
    textDecoration: 'none',
  },
};

export default Register;
