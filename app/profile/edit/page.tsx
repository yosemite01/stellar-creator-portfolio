'use client';

import { useState } from 'react';
import { sanitizeRichText } from '@/lib/rich-text/sanitize';
import { Button } from '@/components/ui/button';

export default function ProfileEditPage() {
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const response = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bio: sanitizeRichText(bio) }),
      });

      if (!response.ok) {
        throw new Error('Failed to save profile');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto max-w-2xl p-6">
      <h1 className="mb-4 text-2xl font-semibold">Edit profile</h1>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label htmlFor="bio" className="block text-sm font-medium">
          Bio
        </label>
        <textarea
          id="bio"
          name="bio"
          value={bio}
          onChange={(event) => setBio(event.target.value)}
          rows={8}
          className="w-full rounded border p-2"
          placeholder="Tell us about yourself..."
        />
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button
          type="submit"
          disabled={saving}
          
        >
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </form>
    </main>
  );
}
