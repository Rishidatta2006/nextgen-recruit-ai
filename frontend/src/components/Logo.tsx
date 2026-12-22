import React from 'react';

export function Logo({ className = "h-8 w-auto" }: { className?: string }) {
  return (
    <svg 
      className={className} 
      width="120"
      height="80"
      viewBox="0 0 120 80" 
      fill="none" 
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="leftGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A8573D" />
          <stop offset="100%" stopColor="#D27A52" />
        </linearGradient>
        <linearGradient id="rightGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#B38136" />
          <stop offset="100%" stopColor="#DDA74F" />
        </linearGradient>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="1" dy="2" stdDeviation="1.5" floodColor="#000000" floodOpacity="0.3" />
        </filter>
      </defs>

      {/* Left Piece (Human) */}
      <path 
        d="M 20 20
           H 32 A 8 8 0 1 1 48 20 H 60
           V 32 A 8 8 0 1 1 60 48 V 60
           H 48 A 8 8 0 1 0 32 60 H 20
           V 48 A 8 8 0 1 1 20 32 Z"
        fill="url(#leftGrad)" 
        filter="url(#shadow)" 
      />

      {/* Right Piece (Tech) */}
      <path 
        d="M 60 20
           H 72 A 8 8 0 1 1 88 20 H 100
           V 32 A 8 8 0 1 1 100 48 V 60
           H 88 A 8 8 0 1 0 72 60 H 60
           V 48 A 8 8 0 1 0 60 32 Z"
        fill="url(#rightGrad)" 
        filter="url(#shadow)" 
      />

      {/* Face Profile Cutout/Lines */}
      <path 
        d="M 34 28
           C 40 28, 43 33, 43 38
           L 47 42
           L 43 44
           C 44 45, 44 47, 42 48
           C 44 50, 43 53, 40 54
           L 40 58"
        stroke="white" 
        strokeWidth="1.5" 
        strokeLinecap="round" 
        strokeLinejoin="round" 
      />
      <circle cx="39" cy="36" r="1" fill="white" />

      {/* Circuit Nodes */}
      <path 
        d="M 78 40 L 86 32 
           M 78 40 L 83 46 L 91 48 
           M 78 40 L 70 48 
           M 78 40 L 73 28 
           M 83 46 L 83 54"
        stroke="white" 
        strokeWidth="1.5" 
        strokeLinecap="round" 
        strokeLinejoin="round" 
      />
      <circle cx="78" cy="40" r="2" fill="white" />
      <circle cx="86" cy="32" r="2" fill="white" />
      <circle cx="91" cy="48" r="2" fill="white" />
      <circle cx="70" cy="48" r="2" fill="white" />
      <circle cx="73" cy="28" r="2" fill="white" />
      <circle cx="83" cy="54" r="2" fill="white" />
    </svg>
  );
}
