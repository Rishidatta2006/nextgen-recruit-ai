import React, { useEffect } from 'react';
import { X } from 'lucide-react';

const Modal = ({ isOpen, onClose, title, children, footer, size = 'default' }) => {
  useEffect(() => {
    if (isOpen) document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  useEffect(() => {
    const handleEsc = (e) => { if (e.key === 'Escape') onClose?.(); };
    if (isOpen) document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const getWidth = () => {
    switch (size) {
      case 'small':  return 400;
      case 'large':  return 640;
      case 'xlarge': return 800;
      default:       return 520;
    }
  };

  return (
    <>
      <div style={styles.backdrop} onClick={onClose} />
      <div style={styles.container}>
        <div
          style={{ ...styles.modal, maxWidth: getWidth() }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div style={styles.header}>
            <h3 style={styles.title}>{title}</h3>
            <button onClick={onClose} style={styles.closeBtn} aria-label="Close">
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div style={styles.body}>
            {children}
          </div>

          {/* Footer */}
          {footer && (
            <div style={styles.footer}>
              {footer}
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes _modalFadeIn  { from { opacity: 0; } to { opacity: 1; } }
        @keyframes _modalSlideIn { from { opacity: 0; transform: scale(0.96) translateY(-10px); } to { opacity: 1; transform: scale(1) translateY(0); } }
      `}</style>
    </>
  );
};

const styles = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.7)',
    backdropFilter: 'blur(6px)',
    zIndex: 50,
    animation: '_modalFadeIn 0.18s ease',
  },
  container: {
    position: 'fixed',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    zIndex: 51,
    pointerEvents: 'none',
    overflowY: 'auto',
  },
  modal: {
    width: '100%',
    background: '#1a2236',
    borderRadius: 20,
    border: '1px solid rgba(148,163,184,0.1)',
    boxShadow: '0 25px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.04) inset',
    display: 'flex',
    flexDirection: 'column',
    maxHeight: 'calc(100vh - 48px)',
    pointerEvents: 'auto',
    animation: '_modalSlideIn 0.22s ease',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '18px 22px',
    borderBottom: '1px solid rgba(148,163,184,0.08)',
    flexShrink: 0,
  },
  title: {
    fontSize: 16,
    fontWeight: 600,
    color: '#e2e8f0',
    margin: 0,
    letterSpacing: '-0.01em',
  },
  closeBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 32,
    height: 32,
    borderRadius: 9,
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(148,163,184,0.1)',
    color: '#64748b',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  body: {
    padding: '22px',
    overflowY: 'auto',
    flex: 1,
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    padding: '14px 22px',
    borderTop: '1px solid rgba(148,163,184,0.08)',
    background: 'rgba(0,0,0,0.15)',
    borderRadius: '0 0 20px 20px',
    flexShrink: 0,
  },
};

export default Modal;
