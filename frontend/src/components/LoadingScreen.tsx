import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Logo } from './Logo';

interface LoadingScreenProps {
  onComplete?: () => void;
  statusText?: string;
}

export function LoadingScreen({ onComplete, statusText }: LoadingScreenProps) {
  const words = ['Initializing workspace', 'Verifying session', 'Loading platform'];
  const [wordIndex, setWordIndex] = useState(0);

  useEffect(() => {
    if (onComplete) {
      // No artificial boot delay: signal readiness immediately when used standalone.
      onComplete();
    }
  }, [onComplete]);

  useEffect(() => {
    if (statusText) return;
    const interval = setInterval(() => {
      setWordIndex((prev) => (prev + 1) % words.length);
    }, 900);
    return () => clearInterval(interval);
  }, [statusText, words.length]);

  const activeLabel = statusText || words[wordIndex];

  return (
    <motion.div
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, ease: [0.25, 0.1, 0.25, 1] }}
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[9999] bg-bg text-text-main flex flex-col justify-between p-8 md:p-16"
    >
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-2.5 text-xs text-text-muted uppercase tracking-widest font-semibold">
          <Logo className="h-6 w-auto" />
          <span>NEXTGEN-RECRUIT</span>
        </div>
        <div className="text-xs text-text-muted uppercase tracking-widest flex items-center gap-2 font-medium">
          Loading
        </div>
      </div>

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center w-full px-6">
        <div className="overflow-hidden h-[1.5em] flex items-center mb-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeLabel}
              initial={{ y: 12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -12, opacity: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="text-2xl md:text-5xl lg:text-6xl font-bold text-text-main tracking-tight text-center"
            >
              {activeLabel}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <div className="flex flex-col items-end gap-5 w-full self-end">
        <div className="w-full h-[2px] bg-border relative overflow-hidden rounded-full">
          <motion.div
            className="absolute inset-y-0 left-0 w-1/3 bg-primary rounded-full"
            animate={{ x: ['-100%', '400%'] }}
            transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        </div>
      </div>
    </motion.div>
  );
}
