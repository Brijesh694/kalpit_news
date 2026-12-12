import React, { useState } from 'react';
import { Newspaper } from 'lucide-react';

export default function NewsPhoto({
  src,
  alt,
  loading = 'lazy',
  className = '',
  imgClassName = 'h-full',
  iconSize = 28,
  children,
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={`relative overflow-hidden bg-[var(--kn-surface)] flex items-center justify-center ${className}`}>
      {src && !failed ? (
        <>
          <img
            src={src}
            alt=""
            aria-hidden="true"
            loading={loading}
            className="absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-40 pointer-events-none select-none"
          />
          <img
            src={src}
            alt={alt}
            loading={loading}
            onError={() => setFailed(true)}
            className={`relative w-full object-contain ${imgClassName}`}
          />
        </>
      ) : (
        <Newspaper className="text-[var(--kn-muted)] opacity-40" size={iconSize} />
      )}
      {children}
    </div>
  );
}
