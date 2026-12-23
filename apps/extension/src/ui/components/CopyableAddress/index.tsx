import { shortAddress } from '@/ui/utils';
import { useCopyAddress } from '@/ui/utils/useCopyAddress';

import { Icon } from '../Icon';
import { Row } from '../Row';
import { Text } from '../Text';

export function CopyableAddress({ address }: { address: string }) {
  const copyAddress = useCopyAddress();
  return (
    <Row itemsCenter gap="sm" onClick={() => void copyAddress(address)}>
      <Icon icon="copy" color="textDim" />
      <Text text={shortAddress(address)} color="textDim" />
    </Row>
  );
}
