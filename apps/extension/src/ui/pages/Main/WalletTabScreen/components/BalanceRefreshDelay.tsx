import { createContext, type ReactNode, useEffect, useState } from 'react';

import { useIsUnlocked } from '@qbit/wallet-state';

export const BalanceRefreshVisible = createContext(false);

// This timer belongs to one unlocked window. Moving between routes, accounts
// or networks must not restart it or trigger a balance read.
export function BalanceRefreshDelay({ children }: { children: ReactNode }) {
  const unlocked = useIsUnlocked();
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!unlocked) {
      setElapsed(false);
      return;
    }
    const timer = setTimeout(() => setElapsed(true), 30_000);
    return () => clearTimeout(timer);
  }, [unlocked]);

  return <BalanceRefreshVisible.Provider value={unlocked && elapsed}>{children}</BalanceRefreshVisible.Provider>;
}
