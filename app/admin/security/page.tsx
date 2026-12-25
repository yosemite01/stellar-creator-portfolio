'use client';

/**
 * Admin security keys (#1904). Privileged actions (dispute resolution,
 * suspensions, role changes) require a WebAuthn step-up with a key
 * registered here.
 */

import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { isWebAuthnSupported, registerSecurityKey } from '@/lib/auth/webauthn-client';

export default function AdminSecurityPage() {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  // Checked after mount so server and client render the same markup.
  const [supported, setSupported] = useState(true);
  useEffect(() => setSupported(isWebAuthnSupported()), []);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function register() {
    setBusy(true);
    setMessage(null);
    try {
      await registerSecurityKey(label.trim() || undefined);
      setLabel('');
      setMessage({ kind: 'ok', text: 'Security key registered.' });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Registration failed' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Security keys</h1>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
            Register a security key or passkey
          </CardTitle>
          <CardDescription>
            Resolving disputes, suspending users and changing roles ask you to confirm with a
            registered key. Adding a second key asks you to confirm with the first.
          </CardDescription>
        </CardHeader>
        <div className="space-y-3 px-6 pb-6">
          <label htmlFor="key-label" className="text-sm font-medium">
            Name (optional)
          </label>
          <Input
            id="key-label"
            value={label}
            maxLength={100}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. YubiKey, laptop passkey"
          />
          <Button onClick={register} disabled={busy || !supported}>
            {busy ? 'Waiting for security key…' : 'Register key'}
          </Button>
          {!supported && (
            <p className="text-sm text-red-600">This browser does not support security keys.</p>
          )}
          {message && (
            <p role="status" className={message.kind === 'ok' ? 'text-sm text-green-700' : 'text-sm text-red-600'}>
              {message.text}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
