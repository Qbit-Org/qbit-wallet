import { Copy } from 'lucide-react';
import { shortAddress } from '@/ui/utils';
import { useCopyAddress } from '@/ui/utils/useCopyAddress';
import { useAccountAddress } from '@qbit/wallet-state';

import { Row } from '../Row';
import { Text } from '../Text';

export function AddressBar() {
  const copyAddress = useCopyAddress();
  const address = useAccountAddress();
  return (
    <Row selfItemsCenter itemsCenter onClick={() => void copyAddress(address)}>
      <Text text={shortAddress(address)} color="textDim" />
      <Copy size={14} style={{ color: 'var(--qbit-muted)' }} />
    </Row>
  );
}
