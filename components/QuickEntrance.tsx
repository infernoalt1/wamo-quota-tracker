import React, { useMemo } from 'react';
import { createQuickEntry } from '../quick-entry.mjs';

export function QuickEntrance({ children, className }: { children: React.ReactNode; className?: string }) {
  const click = useMemo(() => createQuickEntry(async () => {
    try {
      const response = await fetch('/auth/entrance', {
        method: 'POST', credentials: 'same-origin', headers: { 'X-Wamo-Entry': 'five-clicks' }
      });
      if (!response.ok) throw new Error('Unavailable');
      const { location: destination } = await response.json();
      window.location.assign(destination);
    } catch { window.alert('Could not open. Please try again.'); }
  }), []);
  return <button type="button" aria-label="WAMO" className={className} onClick={click}>{children}</button>;
}
