import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy } from 'lucide-react';

export default function TotpSetupCard({ secret, otpauthUri, title = 'Set up Authenticator App (TOTP)' }) {
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    if (!otpauthUri) {
      setQrUrl('');
      return;
    }
    QRCode.toDataURL(otpauthUri, { width: 192, margin: 1 })
      .then((url) => { if (active) setQrUrl(url); })
      .catch(() => { if (active) setQrUrl(''); });
    return () => { active = false; };
  }, [otpauthUri]);

  const copySecret = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="space-y-3 rounded-lg border border-[var(--divider,#E2E8F0)] bg-[var(--vd-surface,#F8FAFC)] p-4 text-center text-xs">
      <p className="font-semibold text-sm">{title}</p>
      <p className="text-[var(--text-muted,#5B6475)]">
        Scan this QR code with Google Authenticator, Microsoft Authenticator, or Authy, then enter the 6-digit code below.
      </p>
      {qrUrl && (
        <div className="mx-auto inline-block rounded-lg bg-white p-2 border border-slate-200">
          <img src={qrUrl} alt="2FA Authenticator QR Code" className="h-44 w-44" />
        </div>
      )}
      {secret && (
        <div className="space-y-1">
          <p className="text-[11px] text-[var(--text-muted,#5B6475)]">Or enter this key manually:</p>
          <div className="flex items-center justify-center gap-2">
            <code className="rounded bg-black/5 px-2.5 py-1 font-mono text-xs tracking-wider select-all">{secret}</code>
            <button
              type="button"
              onClick={copySecret}
              className="inline-flex items-center gap-1 rounded border border-[var(--divider,#E2E8F0)] px-2 py-1 font-semibold hover:border-[#C9A227] cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
