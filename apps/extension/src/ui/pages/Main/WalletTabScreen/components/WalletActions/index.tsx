import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import {
  useCanCreateQbitSendRequest,
  useI18n,
  useNavigation,
  useResetFeeRateBar,
  useResetUiTxCreateScreen
} from '@qbit/wallet-state';

interface WalletActionsProps {
  hideReceive?: boolean;
}

export const WalletActions = ({ hideReceive }: WalletActionsProps) => {
  const nav = useNavigation();
  const resetUiTxCreateScreen = useResetUiTxCreateScreen();
  const resetFeeRateBar = useResetFeeRateBar();
  const { t } = useI18n();
  const canCreateQbitSend = useCanCreateQbitSendRequest();

  const onReceiveClick = () => {
    nav.navigate('ReceiveScreen');
  };

  const onSendClick = () => {
    resetUiTxCreateScreen();
    resetFeeRateBar();
    nav.navigate('TxCreateScreen');
  };

  return (
    <div className="wallet-actions" data-testid="wallet-home-actions">
      <Button
        preset="primary"
        text={t('send')}
        LeftAccessory={<ArrowUpRight size={22} />}
        disabled={!canCreateQbitSend}
        onClick={onSendClick}
        data-testid="send-button"
      />
      {!hideReceive && (
        <Button
          text={t('receive')}
          LeftAccessory={<ArrowDownLeft size={22} />}
          onClick={onReceiveClick}
          data-testid="receive-button"
        />
      )}
    </div>
  );
};
