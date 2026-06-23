import React, { useContext, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import {
  Home, User, Briefcase, FileText, BrainCircuit,
  Building, Users, FileCheck, CheckSquare, Database, BarChart3, Settings, BarChart2,
  ChevronLeft, ChevronRight,
} from 'lucide-react';

const Sidebar = () => {
  const { user } = useContext(AuthContext);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const applicantLinks = [
    { name: 'Dashboard',    path: '/applicant/dashboard',    icon: Home },
    { name: 'Profile',      path: '/applicant/profile',      icon: User },
    { name: 'Jobs',         path: '/applicant/jobs',         icon: Briefcase },
    { name: 'Applications', path: '/applicant/applications', icon: FileText },
    { name: 'AI Interview', path: '/applicant/interviews',   icon: BrainCircuit },
  ];

  const recruiterLinks = [
    { name: 'Dashboard',             path: '/recruiter/dashboard',             icon: Home },
    { name: 'Company Profile',       path: '/recruiter/profile',               icon: Building },
    { name: 'Post Job',              path: '/recruiter/post-job',              icon: FileText },
    { name: 'Jobs',                  path: '/recruiter/jobs',                  icon: Briefcase },
    { name: 'Applicants',            path: '/recruiter/applicants',            icon: Users },
    { name: 'Candidate Performance', path: '/recruiter/candidate-performance', icon: BarChart2 },
  ];

  const adminLinks = [
    { name: 'Dashboard',           path: '/admin/dashboard',           icon: Home },
    { name: 'Recruiter Approvals', path: '/admin/recruiter-approvals', icon: CheckSquare },
    { name: 'Current Recruiters',  path: '/admin/current-recruiters',  icon: Building },
    { name: 'Job Approvals',       path: '/admin/job-approvals',       icon: FileCheck },
    { name: 'Question Bank',       path: '/admin/question-bank',       icon: Database },
    { name: 'Users Management',    path: '/admin/users-management',    icon: Users },
    { name: 'Analytics',           path: '/admin/analytics',           icon: BarChart3 },
  ];

  let links = [];
  if (user?.role === 'applicant') links = applicantLinks;
  else if (user?.role === 'recruiter') links = recruiterLinks;
  else if (user?.role === 'superadmin') links = adminLinks;

  return (
    <aside style={{ ...styles.sidebar, width: isCollapsed ? 72 : 256 }}>
      {/* Gradient top accent */}
      <div style={styles.topAccent} />

      {/* Logo */}
      <div style={styles.logoArea}>
        <div style={styles.logoMark}>
          <span style={styles.logoLetter}>N</span>
        </div>
        {!isCollapsed && (
          <span style={styles.logoText}>NextGenRecruit</span>
        )}
      </div>

      {/* Navigation */}
      <nav style={styles.nav}>
        {!isCollapsed && (
          <p style={styles.navLabel}>
            {user?.role === 'superadmin' ? 'Admin' : user?.role === 'recruiter' ? 'Recruiter' : 'Applicant'} Menu
          </p>
        )}
        <ul style={styles.navList}>
          {links.map((link) => {
            const Icon = link.icon;
            return (
              <li key={link.path}>
                <NavLink
                  to={link.path}
                  title={isCollapsed ? link.name : undefined}
                  style={({ isActive }) => ({
                    ...styles.navLink,
                    ...(isActive ? styles.navLinkActive : {}),
                    justifyContent: isCollapsed ? 'center' : 'flex-start',
                    padding: isCollapsed ? '10px' : '10px 14px',
                    gap: isCollapsed ? 0 : 12,
                  })}
                >
                  {({ isActive }) => (
                    <>
                      <div style={{
                        ...styles.iconWrap,
                        background: isActive
                          ? 'rgba(59,130,246,0.15)'
                          : 'transparent',
                        color: isActive ? '#60a5fa' : '#64748b',
                      }}>
                        <Icon size={18} />
                      </div>
                      {!isCollapsed && (
                        <span style={{
                          ...styles.linkText,
                          color: isActive ? '#e2e8f0' : '#94a3b8',
                          fontWeight: isActive ? 600 : 500,
                        }}>
                          {link.name}
                        </span>
                      )}
                      {isActive && !isCollapsed && <div style={styles.activeIndicator} />}
                    </>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Bottom */}
      <div style={styles.bottomSection}>
        <div style={{
          ...styles.navLink,
          justifyContent: isCollapsed ? 'center' : 'flex-start',
          padding: isCollapsed ? '10px' : '10px 14px',
          gap: isCollapsed ? 0 : 12,
          cursor: 'not-allowed',
          opacity: 0.4,
        }}>
          <div style={styles.iconWrap}>
            <Settings size={18} color="#64748b" />
          </div>
          {!isCollapsed && (
            <span style={{ ...styles.linkText, color: '#64748b' }}>Settings</span>
          )}
        </div>
      </div>

      {/* Collapse toggle */}
      <button
        onClick={() => setIsCollapsed(!isCollapsed)}
        style={styles.collapseButton}
        aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </button>
    </aside>
  );
};

const styles = {
  sidebar: {
    display: 'flex',
    flexDirection: 'column',
    background: '#111827',
    borderRight: '1px solid rgba(148,163,184,0.08)',
    height: '100vh',
    position: 'sticky',
    top: 0,
    transition: 'width 0.22s cubic-bezier(0.4,0,0.2,1)',
    zIndex: 30,
    overflowX: 'hidden',
    flexShrink: 0,
  },
  topAccent: {
    height: 2,
    background: 'linear-gradient(90deg, #3b82f6 0%, #6366f1 50%, transparent 100%)',
    flexShrink: 0,
  },
  logoArea: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '18px 16px',
    borderBottom: '1px solid rgba(148,163,184,0.07)',
    flexShrink: 0,
  },
  logoMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    boxShadow: '0 4px 12px rgba(99,102,241,0.35)',
  },
  logoLetter: {
    fontSize: 16,
    fontWeight: 800,
    color: '#ffffff',
    letterSpacing: '-0.02em',
  },
  logoText: {
    fontSize: 15,
    fontWeight: 700,
    color: '#f8fafc',
    letterSpacing: '-0.02em',
    whiteSpace: 'nowrap',
  },
  nav: {
    flex: 1,
    padding: '14px 10px',
    overflowY: 'auto',
    overflowX: 'hidden',
  },
  navLabel: {
    fontSize: 10,
    fontWeight: 700,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    padding: '0 6px',
    margin: '0 0 8px',
  },
  navList: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  navLink: {
    display: 'flex',
    alignItems: 'center',
    textDecoration: 'none',
    fontSize: 13.5,
    borderRadius: 10,
    transition: 'all 0.15s ease',
    position: 'relative',
    background: 'transparent',
  },
  navLinkActive: {
    background: 'rgba(59,130,246,0.06)',
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 8,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    transition: 'all 0.15s ease',
  },
  linkText: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    flex: 1,
    fontSize: 13.5,
  },
  activeIndicator: {
    width: 4,
    height: 4,
    borderRadius: '50%',
    background: '#3b82f6',
    flexShrink: 0,
  },
  bottomSection: {
    padding: '10px',
    borderTop: '1px solid rgba(148,163,184,0.07)',
    flexShrink: 0,
  },
  collapseButton: {
    position: 'absolute',
    top: '50%',
    right: -10,
    transform: 'translateY(-50%)',
    width: 20,
    height: 20,
    borderRadius: '50%',
    background: '#1e293b',
    border: '1px solid rgba(148,163,184,0.15)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#64748b',
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
    transition: 'all 0.15s ease',
    zIndex: 40,
  },
};

export default Sidebar;
