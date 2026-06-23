/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: '#0d1117',
        surface:    '#1e293b',
        'surface-2':'#243044',
        border:     'rgba(148,163,184,0.1)',
        text:       '#e2e8f0',
        'text-2':   '#94a3b8',
        muted:      '#64748b',
        primary:    '#3b82f6',
        secondary:  '#6366f1',
        accent:     '#8b5cf6',
        success:    '#22c55e',
        warning:    '#f59e0b',
        danger:     '#ef4444',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        xl:  '12px',
        '2xl': '16px',
        '3xl': '20px',
      },
      boxShadow: {
        card:  '0 1px 3px rgba(0,0,0,0.4)',
        modal: '0 25px 50px -12px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.04) inset',
        glow:  '0 0 24px rgba(59,130,246,0.18)',
      },
    },
  },
  plugins: [],
};
