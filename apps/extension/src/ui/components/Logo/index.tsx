import { fontSizes } from '@/ui/theme/font';

import { Image } from '../Image';
import { Row } from '../Row';
import { Text } from '../Text';

export function Logo(props: { preset?: 'large' | 'small'; text?: string; iconSize?: number }) {
  const { preset, text = 'Qbit', iconSize } = props;
  if (preset === 'large') {
    return (
      <Row justifyCenter itemsCenter>
        <Image src="./images/logo/wallet-logo.png" size={iconSize ?? fontSizes.xxxl} />

        <Text text={text} preset="title-bold" size="xxl" disableTranslate />
      </Row>
    );
  } else {
    return (
      <Row justifyCenter itemsCenter>
        <Image src="./images/logo/wallet-logo.png" size={iconSize ?? fontSizes.xxl} />
        <Text text={text} preset="title-bold" size="xl" disableTranslate />
      </Row>
    );
  }
}
