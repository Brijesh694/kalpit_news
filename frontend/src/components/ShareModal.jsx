import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { shareArticle } from '../services/api';

export default function ShareModal({ article, onClose, onShared }) {
  const [copied, setCopied] = useState(false);
  if (!article) return null;

  const baseUrl = `${window.location.origin}/news/${article.slug}`;
  const shareUrl = (source) => `${baseUrl}?utm_source=${encodeURIComponent(source)}&utm_medium=social`;
  const url = baseUrl;
  const text = `${article.title} — Kalpit News`;

  const triggerShare = async (href) => {
    try {
      const res = await shareArticle(article.id);
      onShared?.(article.id, res?.shares_count);
    } catch {}
    if (href) window.open(href, '_blank', 'noopener,noreferrer');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      await triggerShare(null);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const platforms = [
    { name: 'WhatsApp', bg: '#25D366', href: `https://wa.me/?text=${encodeURIComponent(`${text} ${shareUrl('whatsapp')}`)}` },
    { name: 'X (Twitter)', bg: '#111827', href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl('x'))}` },
    { name: 'Facebook', bg: '#1877F2', href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl('facebook'))}` },
    { name: 'Instagram', bg: '#E4405F', href: 'https://www.instagram.com/' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md kn-card p-6 space-y-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="kn-headline text-lg">Share Article</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-[var(--kn-surface)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-[var(--kn-muted)] line-clamp-2">{article.title}</p>
        <div className="grid grid-cols-2 gap-2.5">
          {platforms.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => triggerShare(p.href)}
              style={{ backgroundColor: p.bg }}
              className="h-10 rounded-[6px] text-white text-xs font-bold hover:opacity-90 cursor-pointer"
            >
              {p.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="w-full h-10 rounded-[6px] border border-[var(--kn-divider)] bg-[var(--kn-surface)] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Link Copied!' : 'Copy Article Link'}
        </button>
      </div>
    </div>
  );
}
