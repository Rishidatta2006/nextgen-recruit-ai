/**
 * AudioRecorder.jsx
 * ------------------
 * A React hook-based component that wraps the browser MediaRecorder API.
 *
 * Features:
 *   - Requests microphone permission on first use
 *   - Records audio as webm/ogg (browser default)
 *   - Shows real-time recording timer
 *   - Returns audio Blob on stop via onRecordingComplete callback
 *   - Handles permission denial and browser incompatibility gracefully
 *   - Tracks response_delay_ms (time from mount to first speech detected)
 *
 * Props:
 *   onRecordingComplete(blob, durationMs) — called when recording stops
 *   onError(message)                     — called on mic errors
 *   disabled                             — prevents starting recording
 *   maxDurationMs                        — auto-stop after N ms (default: 180000 = 3min)
 */

import React, { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Mic, MicOff, Square } from 'lucide-react';

const AudioRecorder = forwardRef(function AudioRecorder({
  onRecordingComplete,
  onError,
  onStateChange,
  disabled = false,
  maxDurationMs = 180_000,
}, ref) {
  const [isRecording, setIsRecording]   = useState(false);
  const [isPreparing, setIsPreparing]   = useState(false);
  const [elapsedMs, setElapsedMs]       = useState(0);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [hasRecorded, setHasRecorded]   = useState(false);

  const mediaRecorderRef = useRef(null);
  const chunksRef        = useRef([]);
  const startTimeRef     = useRef(null);
  const timerRef         = useRef(null);
  const autoStopRef      = useRef(null);
  const streamRef        = useRef(null);

  // Expose forceStop() so parent (AIInterviewPage timer) can auto-submit
  useImperativeHandle(ref, () => ({
    forceStop: () => {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    },
    get isRecording() { return mediaRecorderRef.current?.state === 'recording'; },
  }), []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearInterval(timerRef.current);
      clearTimeout(autoStopRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
    };
  }, []);

  const formatTime = (ms) => {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  const startRecording = useCallback(async () => {
    if (disabled || isRecording) return;
    setIsPreparing(true);
    setHasRecorded(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 16000,
        }
      });
      streamRef.current = stream;

      // Choose a widely-supported MIME type
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4']
        .find(t => MediaRecorder.isTypeSupported(t)) || '';

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const durationMs = Date.now() - startTimeRef.current;
        const blob = new Blob(chunksRef.current, {
          type: mimeType || 'audio/webm'
        });

        clearInterval(timerRef.current);
        clearTimeout(autoStopRef.current);

        // Stop all tracks
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(t => t.stop());
          streamRef.current = null;
        }

        setIsRecording(false);
        setHasRecorded(true);
        onRecordingComplete?.(blob, durationMs);
        onStateChange?.('recorded');
      };

      recorder.start(250); // collect data every 250ms
      startTimeRef.current = Date.now();
      setIsRecording(true);
      setIsPreparing(false);
      onStateChange?.('recording');

      // Timer
      clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setElapsedMs(Date.now() - startTimeRef.current);
      }, 500);

      // Auto-stop at maxDurationMs
      clearTimeout(autoStopRef.current);
      autoStopRef.current = setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, maxDurationMs);

    } catch (err) {
      setIsPreparing(false);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setPermissionDenied(true);
        onError?.('Microphone access denied. Please allow microphone access in your browser settings.');
      } else {
        onError?.(`Microphone error: ${err.message}`);
      }
    }
  }, [disabled, isRecording, maxDurationMs, onRecordingComplete, onError, onStateChange]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  // ── Render ──────────────────────────────────────────────────────────────────
  if (permissionDenied) {
    return (
      <div style={styles.permissionDenied}>
        <MicOff size={20} color="#f87171" />
        <span>Microphone access denied. Please enable it in browser settings.</span>
      </div>
    );
  }

  return (
    <div style={styles.wrapper}>
      {/* Recording timer */}
      {isRecording && (
        <div style={styles.timer}>
          <span style={styles.recDot} />
          {formatTime(elapsedMs)}
          {maxDurationMs && (
            <span style={styles.maxLabel}>/ {formatTime(maxDurationMs)}</span>
          )}
        </div>
      )}

      {/* Main button */}
      {!isRecording ? (
        <button
          id="audio-recorder-start-btn"
          onClick={startRecording}
          disabled={disabled || isPreparing}
          style={{
            ...styles.recordBtn,
            opacity: disabled || isPreparing ? 0.5 : 1,
            cursor: disabled || isPreparing ? 'not-allowed' : 'pointer',
          }}
        >
          {isPreparing ? (
            <span style={styles.spinner} />
          ) : (
            <Mic size={22} color="#fff" />
          )}
          <span>{isPreparing ? 'Preparing...' : hasRecorded ? 'Record Again' : 'Start Answering'}</span>
        </button>
      ) : (
        <button
          id="audio-recorder-stop-btn"
          onClick={stopRecording}
          style={styles.stopBtn}
        >
          <Square size={18} color="#fff" fill="#fff" />
          <span>Stop Recording</span>
        </button>
      )}

      {/* Hint */}
      {!isRecording && !hasRecorded && (
        <p style={styles.hint}>Click to start speaking your answer</p>
      )}
      {isRecording && (
        <p style={styles.hintRecording}>🔴 Recording in progress — speak clearly</p>
      )}
      {hasRecorded && !isRecording && (
        <p style={styles.hintDone}>✓ Recording captured — processing...</p>
      )}
    </div>
  );
});

const styles = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '10px',
  },
  timer: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '14px',
    fontWeight: '600',
    color: '#f87171',
    fontVariantNumeric: 'tabular-nums',
  },
  recDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: '#ef4444',
    display: 'inline-block',
    animation: 'recBlink 1s ease-in-out infinite',
  },
  maxLabel: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: '12px',
  },
  recordBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '14px 28px',
    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
    border: 'none',
    borderRadius: '50px',
    color: '#fff',
    fontSize: '15px',
    fontWeight: '600',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    boxShadow: '0 4px 20px rgba(99,102,241,0.4)',
  },
  stopBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '14px 28px',
    background: 'linear-gradient(135deg, #ef4444, #dc2626)',
    border: 'none',
    borderRadius: '50px',
    color: '#fff',
    fontSize: '15px',
    fontWeight: '600',
    cursor: 'pointer',
    boxShadow: '0 4px 20px rgba(239,68,68,0.4)',
  },
  spinner: {
    width: '18px',
    height: '18px',
    border: '2px solid rgba(255,255,255,0.4)',
    borderTop: '2px solid #fff',
    borderRadius: '50%',
    display: 'inline-block',
    animation: 'spin 0.8s linear infinite',
  },
  hint: {
    fontSize: '12px',
    color: 'rgba(255,255,255,0.4)',
    margin: 0,
    textAlign: 'center',
  },
  hintRecording: {
    fontSize: '12px',
    color: '#fca5a5',
    margin: 0,
    textAlign: 'center',
  },
  hintDone: {
    fontSize: '12px',
    color: '#6ee7b7',
    margin: 0,
    textAlign: 'center',
  },
  permissionDenied: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    color: '#f87171',
    fontSize: '13px',
    padding: '12px 16px',
    background: 'rgba(239,68,68,0.1)',
    borderRadius: '8px',
    border: '1px solid rgba(239,68,68,0.2)',
  },
};

export default AudioRecorder;
