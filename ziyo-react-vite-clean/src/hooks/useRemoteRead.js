import { useEffect, useState } from 'react';

// key includes the viewer for private reads. A previous result is never shown for a different key.
export function useRemoteRead(key, read) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!key) return;
    let active = true;
    Promise.resolve().then(read).then(({ data, error }) => {
      if (active) setResult({ key, attempt, data, error });
    }).catch((error) => {
      if (active) setResult({ key, attempt, error });
    });
    return () => { active = false; };
  }, [key, read, attempt]);
  const current = result?.key === key && result?.attempt === attempt ? result : null;
  return { data: current?.data, error: current?.error, loading: Boolean(key && !current), retry: () => setAttempt((n) => n + 1) };
}
