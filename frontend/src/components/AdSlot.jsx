import React from 'react';

export function articleAdSlots(slots = {}) {
  return Object.fromEntries(
    ['header', 'article_p3', 'article_p7', 'sidebar', 'article_end']
      .filter((key) => slots[key]).slice(0, 3).map((key) => [key, true]),
  );
}

export default function AdSlot({ name, enabled }) {
  if (!enabled) return null;
  const sizing = name === 'header' ? 'hidden min-h-[90px] lg:block'
    : name === 'sidebar' ? 'hidden min-h-[250px] w-52 lg:float-right lg:ml-6 lg:block'
      : 'my-4 min-h-[90px] w-full';
  return <aside aria-hidden="true" data-ad-slot={name} className={sizing} />;
}
