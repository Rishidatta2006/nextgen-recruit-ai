import React, { useContext, useState } from 'react';
import { User, LogOut, ChevronDown, Search } from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import NotificationBell from './NotificationBell';

const Navbar = () => {
  const { user, logout } = useContext(AuthContext);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const getRoleLabel = (role) => {
    switch (role) {
      case 'superadmin': return 'Administrator';
      case 'recruiter':  return 'Recruiter';
      case 'applicant':  return 'Job Seeker';
      default:           return 'User';
    }
  };

  const getRoleStyle = (role) => {
    switch (role) {
      case 'superadmin': return { bg: 'rgba(239,68,68,0.12)',    text: '#f87171',  border: 'rgba(239,68,68,0.25)' };
      case 'recruiter':  return { bg: 'rgba(59,130,246,0.12)',   text: '#60a5fa',  border: 'rgba(59,130,246,0.25)' };
      default:           return { bg: 'rgba(34,197,94,0.12)',    text: '#4ade80',  border: 'rgba(34,197,94,0.25)' };
    }
  };

  const roleStyle = getRoleStyle(user?.role);

  return (
    <header style={styles.navbar}>
      {/* Mobile logo */}
      <div style={styles.mobileLogo}>
        <div style={styles.mobileLogoMark}>
          <span style={styles.mobileLogoLetter}>N</span>
        </div>
        <span style={styles.mobileLogoText}>NextGenRecruit</span>
      </div>

      {/* Search */}
      <div style={styles.searchBar}>
        <Search size={16} style={{ color: '#94a3b8', flexShrink: 0 }} />
        <input
          type="text"
          placeholder="Search anything..."
          style={styles.searchInput}
          disabled
        />
        <span style={styles.searchBadge}>Soon</span>
      </div>

      {/* Right */}
      <div style={styles.rightSection}>
        <NotificationBell />

        {/* User dropdown */}
        <div
          style={styles.userTrigger}
          onClick={() => setIsDropdownOpen(!isDropdownOpen)}
          onMouseEnter={() => setIsDropdownOpen(true)}
          onMouseLeave={() => setIsDropdownOpen(false)}
        >
          <div style={styles.userAvatar}>
            <span style={styles.avatarInitial}>
              {(user?.name || 'U')[0].toUpperCase()}
            </span>
          </div>
          <div style={styles.userInfo}>
            <span style={styles.userName}>{user?.name || 'User'}</span>
            <span style={{
              ...styles.userRoleBadge,
              background: roleStyle.bg,
              color: roleStyle.text,
              border: `1px solid ${roleStyle.border}`,
            }}>
              {getRoleLabel(user?.role)}
            </span>
          </div>
          <ChevronDown size={14} style={{
            ...styles.chevron,
            transform: isDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
          }} />

          {isDropdownOpen && (
            <div style={styles.dropdown}>
              <div style={styles.dropdownHeader}>
                <div style={styles.dropdownAvatar}>
                  <span style={{ fontSize: 18, fontWeight: 700, color: '#60a5fa' }}>
                    {(user?.name || 'U')[0].toUpperCase()}
                  </span>
                </div>
                <div>
                  <p style={styles.dropdownName}>{user?.name || 'User'}</p>
                  <p style={styles.dropdownEmail}>{user?.email || 'user@example.com'}</p>
                </div>
              </div>
              <div style={styles.dropdownDivider} />
              <button onClick={logout} style={styles.logoutBtn}>
                <LogOut size={15} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </header>
  );
};

const styles = {
  navbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 20,
    padding: '0 24px',
    height: 60,
    background: 'rgba(17,24,39,0.95)',
    backdropFilter: 'blur(20px)',
    borderBottom: '1px solid rgba(148,163,184,0.08)',
    position: 'sticky',
    top: 0,
    zIndex: 20,
    flexShrink: 0,
  },
  mobileLogo: {
    display: 'none',
    alignItems: 'center',
    gap: 8,
  },
  mobileLogoMark: {
    width: 28,
    height: 28,
    borderRadius: 8,
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileLogoLetter: {
    fontSize: 13,
    fontWeight: 800,
    color: '#fff',
  },
  mobileLogoText: {
    fontSize: 14,
    fontWeight: 700,
    color: '#e2e8f0',
  },
  searchBar: {
    flex: 1,
    maxWidth: 380,
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 14px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(148,163,184,0.1)',
    borderRadius: 10,
    cursor: 'not-allowed',
    opacity: 0.7,
  },
  searchInput: {
    flex: 1,
    border: 'none',
    background: 'transparent',
    fontSize: 13,
    color: '#64748b',
    outline: 'none',
    cursor: 'not-allowed',
  },
  searchBadge: {
    fontSize: 10,
    fontWeight: 600,
    color: '#94a3b8',
    padding: '2px 7px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(148,163,184,0.1)',
    borderRadius: 5,
    whiteSpace: 'nowrap',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  },
  rightSection: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  userTrigger: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '6px 10px',
    borderRadius: 10,
    cursor: 'pointer',
    transition: 'background 0.15s ease',
    position: 'relative',
    marginLeft: 4,
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(148,163,184,0.08)',
  },
  userAvatar: {
    width: 34,
    height: 34,
    borderRadius: 9,
    background: 'linear-gradient(135deg, rgba(59,130,246,0.2) 0%, rgba(99,102,241,0.2) 100%)',
    border: '1px solid rgba(99,102,241,0.25)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarInitial: {
    fontSize: 14,
    fontWeight: 700,
    color: '#60a5fa',
  },
  userInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  userName: {
    fontSize: 13,
    fontWeight: 600,
    color: '#e2e8f0',
    lineHeight: 1,
  },
  userRoleBadge: {
    fontSize: 9,
    fontWeight: 700,
    padding: '2px 6px',
    borderRadius: 20,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    lineHeight: 1.4,
  },
  chevron: {
    color: '#94a3b8',
    transition: 'transform 0.2s ease',
    flexShrink: 0,
  },
  dropdown: {
    position: 'absolute',
    top: 'calc(100% + 8px)',
    right: 0,
    width: 230,
    background: '#1a2236',
    borderRadius: 14,
    border: '1px solid rgba(148,163,184,0.1)',
    boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
    overflow: 'hidden',
    animation: 'fadeIn 0.15s ease',
    zIndex: 100,
  },
  dropdownHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '14px 16px',
  },
  dropdownAvatar: {
    width: 40,
    height: 40,
    borderRadius: 10,
    background: 'rgba(59,130,246,0.1)',
    border: '1px solid rgba(99,102,241,0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dropdownName: {
    fontSize: 13,
    fontWeight: 600,
    color: '#e2e8f0',
    margin: 0,
  },
  dropdownEmail: {
    fontSize: 11,
    color: '#64748b',
    margin: '2px 0 0',
  },
  dropdownDivider: {
    height: 1,
    background: 'rgba(148,163,184,0.08)',
    margin: '0 14px',
  },
  logoutBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    padding: '12px 16px',
    fontSize: 13,
    fontWeight: 500,
    color: '#f87171',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    transition: 'background 0.15s ease',
    textAlign: 'left',
  },
};

export default Navbar;
