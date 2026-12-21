import React, { useRef, useEffect, useState, useCallback } from 'react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import * as blazeface from '@tensorflow-models/blazeface';

/**
 * WebcamProctor
 * -------------
 * AI-driven proctoring component. Runs entirely locally in browser via TF.js.
 * - Checks for Mobile Phones (COCO-SSD)
 * - Checks Face Count (BlazeFace: Multiple or No Face)
 * - Checks Microphone Volume (Web Audio API) for abnormal sound.
 */
const WebcamProctor = ({ onViolation, isExamActive }) => {
  const videoRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const requestRef = useRef(null);
  const streamRef = useRef(null); // Fix: Holds stream reference robustly across renders and async
  const [isLoaded, setIsLoaded] = useState(false);
  const [initError, setInitError] = useState(null);

  // Dragging state
  const [pos, setPos] = useState({ top: 16, right: 16 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartInfo = useRef({ startX: 0, startY: 0, startTop: 0, startRight: 0 });
  
  // Models
  const objectModel = useRef(null);
  const faceModel = useRef(null);

  // Throttling counters
  const lastViolationTimes = useRef({});
  const DEBOUNCE_MS = 5000; // Limit multiple identical logs within 5s

  const triggerViolation = useCallback((type, metadata) => {
    const now = Date.now();
    const lastTime = lastViolationTimes.current[type] || 0;
    
    // Only dispatch if 5 seconds have passed since the last identical violation
    if (now - lastTime > DEBOUNCE_MS) {
      lastViolationTimes.current[type] = now;
      console.warn(`[Proctor] Violation Detected: ${type}`, metadata);
      if (onViolation) onViolation(type, metadata);
    }
  }, [onViolation]);

  useEffect(() => {
    if (!isExamActive) return;

    let isMounted = true;

    const setupModelsAndStream = async () => {
      try {
        console.log('[Proctor] Initializing TF backend...');
        await tf.ready();

        console.log('[Proctor] Loading AI Models...');
        try {
          objectModel.current = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
        } catch (e) {
          console.warn('[Proctor] COCO-SSD Model Failed to Fetch:', e.message);
        }
        
        try {
          faceModel.current = await blazeface.load();
        } catch (e) {
          console.warn('[Proctor] BlazeFace Model Failed to Fetch:', e.message);
        }
        
        console.log('[Proctor] Requesting webcam & mic permissions...');
        const localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        
        // Fix: If unmounted while fetching models or userMedia, instantly kill the stream
        if (!isMounted) {
          localStream.getTracks().forEach(track => track.stop());
          return;
        }

        streamRef.current = localStream; // Save to ref for proper cleanup

        if (videoRef.current) {
          videoRef.current.srcObject = localStream;
          videoRef.current.play(); // Auto-play strictly required for inference
        }

        // Web Audio API for continuous noise level tracking
        audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
        analyserRef.current = audioContextRef.current.createAnalyser();
        const source = audioContextRef.current.createMediaStreamSource(localStream);
        source.connect(analyserRef.current);
        analyserRef.current.fftSize = 256;

        setIsLoaded(true);
        console.log('[Proctor] Proctoring models actively tracking.');
      } catch (err) {
        console.error('[Proctor] Initialization error:', err);
        if (isMounted) setInitError(err.message || 'Permission denied or models failed to load.');
      }
    };

    setupModelsAndStream();

    return () => {
      isMounted = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close();
      }
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [isExamActive]);

  // Main Detection Loop (requestAnimationFrame for near real-time without blocking main thread heavily)
  const detectLoop = useCallback(async () => {
    if (!isExamActive || !isLoaded || !videoRef.current || videoRef.current.readyState !== 4) {
      requestRef.current = requestAnimationFrame(detectLoop);
      return;
    }

    try {
      const video = videoRef.current;

      // 1. Face Detection (BlazeFace)
      if (faceModel.current) {
        const faces = await faceModel.current.estimateFaces(video, false);
        if (faces.length === 0) {
          triggerViolation('NO_FACE', { face_count: 0 });
        } else if (faces.length > 1) {
          triggerViolation('MULTIPLE_FACES', { face_count: faces.length });
        }
      }

      // 2. Object Detection (COCO-SSD for Mobile Phones)
      if (objectModel.current) {
        const objects = await objectModel.current.detect(video);
        const isMobile = objects.some(obj => obj.class === 'cell phone');
        if (isMobile) {
          triggerViolation('MOBILE_DETECTED', { object_detected: 'cell phone', count: objects.length });
        }
      }

      // 3. Audio Monitoring (Peak Volume Tracking)
      if (analyserRef.current) {
        const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(dataArray);
        
        // Calculate average volume level
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avgVolume = sum / dataArray.length;

        if (avgVolume > 60) { // Threshold for loud or sustained noise, tweak if too sensitive
          triggerViolation('AUDIO_DETECTED', { avg_volume: Math.round(avgVolume) });
        }
      }

    } catch (err) {
      console.warn('[Proctor] Inference error in loop:', err);
    }

    // Schedule next frame
    requestRef.current = requestAnimationFrame(detectLoop);
  }, [isExamActive, isLoaded, triggerViolation]);

  useEffect(() => {
    if (isLoaded) {
      requestRef.current = requestAnimationFrame(detectLoop);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [isLoaded, detectLoop]);

  if (!isExamActive) return null;

  // Draggable Handlers
  const handlePointerDown = (e) => {
    setIsDragging(true);
    dragStartInfo.current = {
      startX: e.clientX,
      startY: e.clientY,
      startTop: pos.top,
      startRight: pos.right
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const dy = e.clientY - dragStartInfo.current.startY;
    const dx = dragStartInfo.current.startX - e.clientX; // Reverse because right changes meaning
    setPos({
      top: dragStartInfo.current.startTop + dy,
      right: dragStartInfo.current.startRight + dx
    });
  };

  const handlePointerUp = (e) => {
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div 
      className={`fixed w-48 h-36 bg-gray-900 rounded-lg shadow-2xl border-2 ${isLoaded ? 'border-slate-700' : 'border-red-500'} z-50 overflow-hidden ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
      style={{ top: pos.top, right: pos.right, touchAction: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      <div className="absolute top-0 w-full bg-red-600 text-white text-[10px] uppercase font-bold text-center py-0.5 z-10 opacity-80 backdrop-blur-sm select-none pointer-events-none">
        {initError ? 'Proctoring Error' : isLoaded ? '● Proctoring Active' : 'Initializing AI...'}
      </div>
      
      {initError ? (
        <div className="w-full h-full flex items-center justify-center p-2 text-center text-xs text-red-300 select-none">
          {initError}
        </div>
      ) : (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover transform -scale-x-100 pointer-events-none select-none" // Mirrors the display and disabled drag ghosting
        />
      )}
    </div>
  );
};

export default WebcamProctor;
