/**
 * CameraMonitor.jsx
 * ------------------
 * Live camera preview + lightweight face-presence analysis using face-api.js.
 *
 * What this does:
 *   - Requests camera access (video only — audio is already handled by AudioRecorder)
 *   - Shows a mirrored live preview in a compact panel
 *   - Runs face detection every 500ms using TinyFaceDetector (very low CPU)
 *   - Tracks: face presence, looking-away events (head yaw), face-missing events
 *   - Derives "engagement level" from presence percentage + movement
 *   - Exposes getVisualMetrics() via forwardRef for parent to call on recording stop
 *
 * What this does NOT do:
 *   - No emotion detection
 *   - No raw video recording or transmission
 *   - No psychological claims
 *
 * Privacy:
 *   - All processing is local in the browser
 *   - Only computed numeric signals are returned to parent/backend
 *   - "Camera Active" indicator is always visible to the user
 *
 * Props:
 *   active          {boolean}  — whether to run analysis (false = show preview only, pause detection)
 *   onPermissionDenied {fn}    — called if camera access fails
 *
 * Exposed via ref:
 *   getVisualMetrics()  — returns { face_visible_percentage, looking_away_events,
 *                                   face_missing_events, engagement_level }
 *   resetMetrics()      — resets counters (call at start of each question)
 */

import React, {
  useRef, useEffect, useImperativeHandle, forwardRef,
  useState, useCallback
} from 'react';
import { Camera, CameraOff } from 'lucide-react';

// face-api.js — loaded dynamically to avoid blocking UI
// We use TinyFaceDetector for maximum performance
let faceApiLoaded = false;
let faceApi = null;

async function loadFaceApi() {
  if (faceApiLoaded) return faceApi;
  try {
    const mod = await import('face-api.js');
    faceApi = mod;

    // Load only TinyFaceDetector (smallest model — ~190KB)
    // and FaceLandmark68TinyNet for head orientation (landmark positions)
    const MODEL_URL = 'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/weights';
    await Promise.all([
      faceApi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceApi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
    ]);
    faceApiLoaded = true;
    return faceApi;
  } catch (err) {
    console.warn('[CameraMonitor] face-api.js load failed:', err);
    return null;
  }
}

// ── Head orientation estimation ────────────────────────────────────────────────
// Using 68-landmark model: we estimate horizontal head yaw from eye/nose positions.
// A simple geometric ratio tells us if the face is turned significantly away.
function isLookingAway(landmarks) {
  if (!landmarks) return false;
  try {
    // Left eye center ≈ landmark 36-41 avg, Right eye center ≈ 42-47 avg
    // Nose tip ≈ landmark 30
    const pts = landmarks.positions;
    const leftEyeX  = (pts[36].x + pts[39].x) / 2;
    const rightEyeX = (pts[42].x + pts[45].x) / 2;
    const noseTipX  = pts[30].x;
    const eyeWidth  = rightEyeX - leftEyeX;

    if (eyeWidth < 5) return false; // too small to judge

    // How far is nose from center of eyes (normalized by eye width)
    const eyeCenterX = (leftEyeX + rightEyeX) / 2;
    const deviation  = Math.abs(noseTipX - eyeCenterX) / eyeWidth;

    // Threshold: deviation > 0.25 means face turned noticeably sideways
    return deviation > 0.25;
  } catch {
    return false;
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

const CameraMonitor = forwardRef(function CameraMonitor({ active = true, onPermissionDenied, onMultipleFaces }, ref) {
  const videoRef       = useRef(null);
  const streamRef      = useRef(null);
  const rafRef         = useRef(null);
  const intervalRef    = useRef(null);
  const apiReadyRef    = useRef(false);

  const [cameraState, setCameraState] = useState('loading'); // 'loading' | 'active' | 'denied' | 'error'
  const [facePresent,  setFacePresent]  = useState(false);

  // ── Metric counters (reset per question) ────────────────────────────────────
  const frameCountRef        = useRef(0);
  const faceFramesRef        = useRef(0);
  const lookingAwayEventsRef = useRef(0);
  const faceMissingEventsRef = useRef(0);
  const wasLookingAwayRef    = useRef(false);
  const wasFacePresentRef    = useRef(true);

  // ── Expose API via ref ───────────────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    getVisualMetrics() {
      const total = frameCountRef.current;
      const faceFrames = faceFramesRef.current;

      const face_visible_percentage = total > 0
        ? Math.round((faceFrames / total) * 100)
        : 0;

      let engagement_level = 'low';
      if (face_visible_percentage >= 80) engagement_level = 'high';
      else if (face_visible_percentage >= 50) engagement_level = 'medium';

      return {
        face_visible_percentage,
        looking_away_events:  lookingAwayEventsRef.current,
        face_missing_events:  faceMissingEventsRef.current,
        engagement_level,
      };
    },

    resetMetrics() {
      frameCountRef.current        = 0;
      faceFramesRef.current        = 0;
      lookingAwayEventsRef.current = 0;
      faceMissingEventsRef.current = 0;
      wasLookingAwayRef.current    = false;
      wasFacePresentRef.current    = true;
    },
  }), []);

  // ── Camera setup ─────────────────────────────────────────────────────────────
  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false, // audio handled by AudioRecorder separately
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      setCameraState('active');

      // Load face-api.js in background (non-blocking)
      loadFaceApi().then(api => {
        if (api) {
          apiReadyRef.current = true;
        }
      });

    } catch (err) {
      console.warn('[CameraMonitor] Camera access error:', err.name);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setCameraState('denied');
        onPermissionDenied?.();
      } else {
        setCameraState('error');
      }
    }
  }, [onPermissionDenied]);

  // ── Face detection loop ───────────────────────────────────────────────────────
  const runDetection = useCallback(async () => {
    if (!apiReadyRef.current || !faceApi || !videoRef.current) return;
    const video = videoRef.current;
    if (video.readyState < 2) return; // not ready

    try {
      const opts = new faceApi.TinyFaceDetectorOptions({ scoreThreshold: 0.4 });

      // Use detectAllFaces to count faces (multiple = suspicious)
      const allDetections = await faceApi
        .detectAllFaces(video, opts)
        .withFaceLandmarks(true);

      frameCountRef.current += 1;

      if (allDetections.length > 1) {
        // Multiple faces detected — fire callback (triggers warning in parent)
        onMultipleFaces?.();
      }

      const detection = allDetections[0] ?? null;

      if (detection) {
        faceFramesRef.current += 1;
        setFacePresent(true);

        // Face missing event — was absent, now present
        if (!wasFacePresentRef.current) {
          wasFacePresentRef.current = true;
        }

        // Looking away detection
        const awayNow = isLookingAway(detection.landmarks);
        if (awayNow && !wasLookingAwayRef.current) {
          lookingAwayEventsRef.current += 1;
        }
        wasLookingAwayRef.current = awayNow;

      } else {
        setFacePresent(false);

        // Register a face-missing event on transition (present → absent)
        if (wasFacePresentRef.current) {
          faceMissingEventsRef.current += 1;
          wasFacePresentRef.current = false;
        }
        wasLookingAwayRef.current = false;
      }
    } catch {
      // Silently ignore detection errors — never crash the interview
    }
  }, []);

  // ── Start/stop detection interval ─────────────────────────────────────────
  useEffect(() => {
    if (cameraState !== 'active') return;

    if (active) {
      // Run detection every 500ms — low CPU, effective
      intervalRef.current = setInterval(runDetection, 500);
    } else {
      clearInterval(intervalRef.current);
    }

    return () => clearInterval(intervalRef.current);
  }, [active, cameraState, runDetection]);

  // ── Mount/unmount camera ───────────────────────────────────────────────────
  useEffect(() => {
    startCamera();
    return () => {
      clearInterval(intervalRef.current);
      cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div style={cs.wrapper}>
      {/* Camera preview */}
      <div style={cs.videoWrap}>
        {(cameraState === 'active') && (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            style={cs.video}
          />
        )}

        {cameraState === 'loading' && (
          <div style={cs.placeholder}>
            <div style={cs.spinnerRing} />
          </div>
        )}

        {(cameraState === 'denied' || cameraState === 'error') && (
          <div style={cs.placeholder}>
            <CameraOff size={24} color="#64748b" />
          </div>
        )}

        {/* Face presence indicator dot */}
        {cameraState === 'active' && (
          <div style={{
            ...cs.presenceDot,
            background: facePresent ? '#34d399' : '#f87171',
            boxShadow: facePresent ? '0 0 6px #34d399' : '0 0 6px #f87171',
          }} />
        )}
      </div>

      {/* Label row */}
      <div style={cs.label}>
        {cameraState === 'active' ? (
          <>
            <span style={cs.activeDot} />
            <span style={cs.labelText}>Camera Active</span>
          </>
        ) : cameraState === 'denied' ? (
          <>
            <CameraOff size={11} color="#64748b" />
            <span style={{ ...cs.labelText, color: '#64748b' }}>Camera denied</span>
          </>
        ) : (
          <>
            <Camera size={11} color="#64748b" />
            <span style={{ ...cs.labelText, color: '#64748b' }}>Starting camera...</span>
          </>
        )}
      </div>

      {/* Privacy note */}
      <p style={cs.privacyNote}>Visual signals only — no video stored</p>
    </div>
  );
});

// ── Styles ────────────────────────────────────────────────────────────────────
const cs = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
  },
  videoWrap: {
    position: 'relative',
    width: 160,
    height: 120,
    borderRadius: 12,
    overflow: 'hidden',
    background: '#0a0a1a',
    border: '1px solid rgba(99,102,241,0.25)',
    boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
    flexShrink: 0,
  },
  video: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    transform: 'scaleX(-1)', // mirror
    display: 'block',
  },
  placeholder: {
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinnerRing: {
    width: 24,
    height: 24,
    border: '2px solid rgba(129,140,248,0.2)',
    borderTop: '2px solid #818cf8',
    borderRadius: '50%',
    animation: 'spin 0.9s linear infinite',
  },
  presenceDot: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: '50%',
    transition: 'background 0.3s, box-shadow 0.3s',
  },
  label: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: '50%',
    background: '#34d399',
    boxShadow: '0 0 5px #34d399',
    flexShrink: 0,
    animation: 'pulse 2s ease-in-out infinite',
  },
  labelText: {
    fontSize: 11,
    color: '#34d399',
    fontWeight: 600,
    letterSpacing: '0.03em',
  },
  privacyNote: {
    fontSize: 9,
    color: '#334155',
    margin: 0,
    letterSpacing: '0.02em',
  },
};

export default CameraMonitor;
