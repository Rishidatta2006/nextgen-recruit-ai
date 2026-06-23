import React, { useRef, useState, useCallback } from 'react';

/**
 * Zero-dependency physics-based 3D tilt card.
 * Uses exact mouse coordinates within the bounding box to generate dynamic CSS rotate3d space.
 */
export const TiltCard = ({ children, className = '', maxTilt = 8, scale = 1.02 }) => {
  const cardRef = useRef(null);
  const [style, setStyle] = useState({});

  const handleMouseMove = useCallback((e) => {
    if (!cardRef.current) return;

    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left; // x position within the element
    const y = e.clientY - rect.top; // y position within the element

    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    // Calculate rotation (-1 to 1 multiplier mapping bounds to maxTilt)
    const rotateX = -((y - centerY) / centerY) * maxTilt;
    const rotateY = ((x - centerX) / centerX) * maxTilt;

    setStyle({
      transform: `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(${scale}, ${scale}, ${scale})`,
      transition: 'transform 0.1s ease-out',
      zIndex: 10,
    });
  }, [maxTilt, scale]);

  const handleMouseLeave = useCallback(() => {
    // Snap back to zero with a smooth cubic curve transition
    setStyle({
      transform: `perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)`,
      transition: 'transform 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
      zIndex: 1,
    });
  }, []);

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        ...style,
        transformStyle: 'preserve-3d',
        willChange: 'transform',
      }}
      className={className}
    >
      {/* Glare effect container could go here */}
      <div style={{ transform: 'translateZ(20px)' }}>
        {children}
      </div>
    </div>
  );
};

export default TiltCard;
