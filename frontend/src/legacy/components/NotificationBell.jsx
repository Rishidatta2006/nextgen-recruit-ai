import React, { useState } from 'react';
import { Bell, X, CheckCheck, Clock, Briefcase, MessageSquare } from 'lucide-react';

const NotificationBell = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([
    {
      id: 1,
      type: 'job',
      title: 'New job matches your profile',
      message: 'Senior Frontend Developer at TechCorp',
      time: '5 min ago',
      read: false,
    },
    {
      id: 2,
      type: 'message',
      title: 'Interview scheduled',
      message: 'Your AI interview is ready to begin',
      time: '1 hour ago',
      read: false,
    },
    {
      id: 3,
      type: 'update',
      title: 'Application status updated',
      message: 'Your application has been reviewed',
      time: '2 hours ago',
      read: true,
    },
  ]);

  const unreadCount = notifications.filter(n => !n.read).length;

  const getIcon = (type) => {
    switch (type) {
      case 'job': return <Briefcase size={16} />;
      case 'message': return <MessageSquare size={16} />;
      default: return <Clock size={16} />;
    }
  };

  const getIconColor = (type) => {
    switch (type) {
      case 'job': return { bg: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6' };
      case 'message': return { bg: 'rgba(34, 197, 94, 0.1)', color: '#22c55e' };
      default: return { bg: 'rgba(99, 102, 241, 0.1)', color: '#6366f1' };
    }
  };

  const markAllRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };

  const removeNotification = (id) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  return (
    <div style={styles.container}>
      <button 
        style={styles.bellButton}
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Notifications"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span style={styles.badge}>{unreadCount}</span>
        )}
      </button>

      {isOpen && (
        <>
          <div style={styles.backdrop} onClick={() => setIsOpen(false)} />
          <div style={styles.dropdown}>
            <div style={styles.header}>
              <h4 style={styles.headerTitle}>Notifications</h4>
              {unreadCount > 0 && (
                <button style={styles.markReadButton} onClick={markAllRead}>
                  <CheckCheck size={14} />
                  Mark all read
                </button>
              )}
            </div>

            <div style={styles.list}>
              {notifications.length > 0 ? (
                notifications.map((notification) => {
                  const iconStyle = getIconColor(notification.type);
                  return (
                    <div 
                      key={notification.id} 
                      style={{
                        ...styles.item,
                        background: notification.read ? 'transparent' : 'rgba(59, 130, 246, 0.03)',
                      }}
                    >
                      <div style={{
                        ...styles.itemIcon,
                        background: iconStyle.bg,
                        color: iconStyle.color,
                      }}>
                        {getIcon(notification.type)}
                      </div>
                      <div style={styles.itemContent}>
                        <p style={styles.itemTitle}>{notification.title}</p>
                        <p style={styles.itemMessage}>{notification.message}</p>
                        <span style={styles.itemTime}>{notification.time}</span>
                      </div>
                      <button 
                        style={styles.removeButton}
                        onClick={() => removeNotification(notification.id)}
                        aria-label="Remove notification"
                      >
                        <X size={14} />
                      </button>
                      {!notification.read && <div style={styles.unreadDot} />}
                    </div>
                  );
                })
              ) : (
                <div style={styles.empty}>
                  <Bell size={32} style={{ color: '#e2e8f0' }} />
                  <p style={styles.emptyText}>No notifications</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <style>{`
        @keyframes dropdownFadeIn {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
};

const styles = {
  container: {
    position: 'relative',
  },
  bellButton: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 44,
    borderRadius: 12,
    background: '#f8fafc',
    border: '1px solid #e5e7eb',
    color: '#64748b',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 20,
    background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
    color: '#fff',
    fontSize: 10,
    fontWeight: 700,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 5px',
    border: '2px solid #fff',
  },
  backdrop: {
    position: 'fixed',
    inset: 0,
    zIndex: 40,
  },
  dropdown: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: 8,
    width: 360,
    background: '#ffffff',
    borderRadius: 16,
    border: '1px solid #e5e7eb',
    boxShadow: '0 20px 40px -12px rgba(0, 0, 0, 0.15)',
    zIndex: 50,
    overflow: 'hidden',
    animation: 'dropdownFadeIn 0.15s ease',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '16px 20px',
    borderBottom: '1px solid #f1f5f9',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: 600,
    color: '#0f172a',
    margin: 0,
  },
  markReadButton: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    fontWeight: 500,
    color: '#3b82f6',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    padding: 0,
  },
  list: {
    maxHeight: 360,
    overflowY: 'auto',
  },
  item: {
    position: 'relative',
    display: 'flex',
    alignItems: 'flex-start',
    gap: 12,
    padding: '14px 20px',
    borderBottom: '1px solid #f8fafc',
    transition: 'background 0.15s ease',
  },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  itemContent: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: '#0f172a',
    margin: '0 0 3px',
  },
  itemMessage: {
    fontSize: 12,
    color: '#64748b',
    margin: '0 0 6px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemTime: {
    fontSize: 11,
    color: '#94a3b8',
  },
  removeButton: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 24,
    height: 24,
    borderRadius: 6,
    background: 'transparent',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    opacity: 0.6,
    transition: 'opacity 0.15s ease',
  },
  unreadDot: {
    position: 'absolute',
    left: 8,
    top: '50%',
    transform: 'translateY(-50%)',
    width: 6,
    height: 6,
    borderRadius: '50%',
    background: '#3b82f6',
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '48px 24px',
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: '#94a3b8',
    margin: '12px 0 0',
  },
};

export default NotificationBell;
