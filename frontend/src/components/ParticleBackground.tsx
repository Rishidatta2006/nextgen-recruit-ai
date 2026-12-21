import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  px: number;
  py: number;
  z: number; // depth factor (0.45 - 1.2) for subtle 3D parallax
  vx: number;
  vy: number;
  size: number;
}

interface ParticleBackgroundProps {
  className?: string;
}

const MAX_DIST = 135;
const MAX_DIST_SQ = MAX_DIST * MAX_DIST;
const MAX_MOUSE_DIST = 185;
const MAX_MOUSE_DIST_SQ = MAX_MOUSE_DIST * MAX_MOUSE_DIST;
const TWO_PI = Math.PI * 2;

export function ParticleBackground({
  className = 'fixed inset-0 w-full h-full z-0 pointer-events-none',
}: ParticleBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const mouseRef = useRef({ x: -1000, y: -1000, nx: 0, ny: 0 });
  const isDarkRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let prefersReducedMotion = motionQuery.matches;
    const isFixed = className.includes('fixed');

    const syncTheme = () => {
      isDarkRef.current = document.documentElement.classList.contains('dark');
    };
    syncTheme();

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    let width = 0;
    let height = 0;
    let rectCache: DOMRect | null = null;
    let rafId = 0;
    let isRunning = false;

    const updateRectCache = () => {
      if (!isFixed) {
        rectCache = canvas.getBoundingClientRect();
      }
    };

    const initParticles = () => {
      const parent = canvas.parentElement;
      width = isFixed ? window.innerWidth : parent?.clientWidth || window.innerWidth;
      height = isFixed ? window.innerHeight : parent?.clientHeight || window.innerHeight;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      updateRectCache();

      const count = Math.min(Math.max(Math.floor((width * height) / 14000), 40), 110);
      particlesRef.current = Array.from({ length: count }, () => {
        const z = 0.45 + Math.random() * 0.75;
        const x = Math.random() * width;
        const y = Math.random() * height;
        return {
          x,
          y,
          px: x,
          py: y,
          z,
          vx: (Math.random() - 0.5) * 0.45 * z,
          vy: (Math.random() - 0.5) * 0.45 * z,
          size: (Math.random() * 1.3 + 0.8) * z,
        };
      });
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);

      const dark = isDarkRef.current;
      const dotRgb = dark ? '196, 214, 240' : '24, 58, 96';
      const lineRgb = dark ? '148, 179, 224' : '24, 72, 122';
      const accentRgb = dark ? '96, 165, 250' : '30, 86, 148';
      const baseLineAlpha = dark ? 0.2 : 0.18;
      const baseMouseAlpha = dark ? 0.42 : 0.36;
      const baseDotAlpha = dark ? 0.42 : 0.34;
      const particles = particlesRef.current;
      const mouse = mouseRef.current;
      const len = particles.length;

      // Update positions and project subtle 3D parallax in-place (zero per-frame allocation)
      for (let i = 0; i < len; i++) {
        const p = particles[i];
        if (!prefersReducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < 0 || p.x > width) p.vx *= -1;
          if (p.y < 0 || p.y > height) p.vy *= -1;
        }
        p.px = p.x + mouse.nx * (p.z - 0.75) * 18;
        p.py = p.y + mouse.ny * (p.z - 0.75) * 18;
      }

      // Connecting lines between nearby particles (squared distance check avoids unused sqrt calls)
      for (let i = 0; i < len; i++) {
        const a = particles[i];
        for (let j = i + 1; j < len; j++) {
          const b = particles[j];
          const dx = a.px - b.px;
          const dy = a.py - b.py;
          const distSq = dx * dx + dy * dy;
          if (distSq < MAX_DIST_SQ) {
            const dist = Math.sqrt(distSq);
            const strength = 1 - dist / MAX_DIST;
            const depthFactor = (a.z + b.z) * 0.5;
            const alpha = baseLineAlpha * strength * depthFactor;
            ctx.beginPath();
            ctx.strokeStyle = `rgba(${lineRgb}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.65 * depthFactor;
            ctx.moveTo(a.px, a.py);
            ctx.lineTo(b.px, b.py);
            ctx.stroke();
          }
        }

        // Interactive cursor links
        const mdx = a.px - mouse.x;
        const mdy = a.py - mouse.y;
        const mdistSq = mdx * mdx + mdy * mdy;
        if (mdistSq < MAX_MOUSE_DIST_SQ) {
          const mdist = Math.sqrt(mdistSq);
          const mAlpha = baseMouseAlpha * (1 - mdist / MAX_MOUSE_DIST);
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${accentRgb}, ${mAlpha.toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.moveTo(a.px, a.py);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.stroke();
        }
      }

      // Dots
      for (let i = 0; i < len; i++) {
        const p = particles[i];
        const alpha = Math.min(baseDotAlpha * p.z, 0.75);
        ctx.beginPath();
        ctx.arc(p.px, p.py, p.size, 0, TWO_PI);
        ctx.fillStyle = `rgba(${dotRgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
    };

    const tick = () => {
      if (!isRunning) return;
      drawFrame();
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (prefersReducedMotion || document.hidden) {
        isRunning = false;
        cancelAnimationFrame(rafId);
        drawFrame();
        return;
      }
      if (!isRunning) {
        isRunning = true;
        rafId = requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      isRunning = false;
      cancelAnimationFrame(rafId);
    };

    const handleMouseMove = (e: MouseEvent) => {
      const left = isFixed ? 0 : rectCache?.left ?? 0;
      const top = isFixed ? 0 : rectCache?.top ?? 0;
      const rectW = isFixed ? width : rectCache?.width ?? width;
      const rectH = isFixed ? height : rectCache?.height ?? height;
      const x = e.clientX - left;
      const y = e.clientY - top;

      if (x >= 0 && x <= rectW && y >= 0 && y <= rectH) {
        mouseRef.current.x = x;
        mouseRef.current.y = y;
        mouseRef.current.nx = rectW ? (x / rectW - 0.5) * 2 : 0;
        mouseRef.current.ny = rectH ? (y / rectH - 0.5) * 2 : 0;
      } else {
        mouseRef.current.x = -1000;
        mouseRef.current.y = -1000;
        mouseRef.current.nx = 0;
        mouseRef.current.ny = 0;
      }

      if (prefersReducedMotion && !document.hidden) {
        drawFrame();
      }
    };

    const handleMouseLeave = () => {
      mouseRef.current.x = -1000;
      mouseRef.current.y = -1000;
      mouseRef.current.nx = 0;
      mouseRef.current.ny = 0;
      if (prefersReducedMotion && !document.hidden) {
        drawFrame();
      }
    };

    const handleResize = () => {
      initParticles();
      if (prefersReducedMotion) drawFrame();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      startLoop();
    };

    initParticles();
    startLoop();

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('resize', handleResize, { passive: true });
    if (!isFixed) {
      window.addEventListener('scroll', updateRectCache, { passive: true });
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    motionQuery.addEventListener('change', handleMotionChange);

    return () => {
      stopLoop();
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('resize', handleResize);
      if (!isFixed) {
        window.removeEventListener('scroll', updateRectCache);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motionQuery.removeEventListener('change', handleMotionChange);
      observer.disconnect();
    };
  }, [className]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
