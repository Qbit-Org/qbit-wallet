import { useCallback } from 'react';

import { copyToClipboard } from '@/ui/utils';
import { useI18n, useTools } from '@qbit/wallet-state';

export function useCopyAddress() {
  const { t } = useI18n();
  const tools = useTools();
  return useCallback(
    async (address: string) => {
      try {
        await copyToClipboard(address);
      } catch {
        tools.toastError(t('address_copy_failed'));
        return false;
      }
      tools.toastSuccess(t('qbit_receive_address_copied'));
      return true;
    },
    [t, tools]
  );
}
