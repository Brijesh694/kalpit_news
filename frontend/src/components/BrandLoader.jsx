import React from 'react';

export default function BrandLoader({ label = 'Loading Kalpit News…', className = 'py-16' }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 ${className}`} role="status" aria-live="polite">
      <img src="/brand/loader.svg" alt="" className="w-16 h-16" />
      <p className="text-xs font-semibold tracking-wide text-[var(--kn-muted)]">{label}</p>
    </div>
  );
}
