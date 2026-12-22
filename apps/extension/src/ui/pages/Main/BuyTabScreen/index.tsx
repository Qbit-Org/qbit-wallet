import { ArrowDownUp, ArrowLeftRight, ChevronDown, ExternalLink, Repeat2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { browserTabsCreate } from '@/background/webapi/browser';
import { Button, Content, Footer, Header, Layout, Text } from '@/ui/components';
import { NavTabBar } from '@/ui/components/NavTabBar';
import { useChainType, useI18n, useIsUnlocked } from '@qbit/wallet-state';
import { ChainType } from '@qbit/wallet-types';

import { BuyQuote } from './BuyQuote';
import { BuyPrices } from './BuyPrices';
import { useBuyPrices } from './pricing';
import { buyTabs, buyUrl, coins, quoteBody, type Draft, type BuyTab, type Coin, type Direction } from './links';
import './index.less';

const icons = { swap: ArrowLeftRight, bridge: Repeat2 };

function MethodTabs({ method, onChange, id }: { method: BuyTab; onChange: (next: BuyTab) => void; id: string }) {
  const { t } = useI18n();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="buy-tabs" role="tablist" aria-label={t('buy_title')}>
      {buyTabs.map((tab, index) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`${id}-${tab}`}
          data-testid={`buy-${tab}`}
          ref={(node) => {
            buttons.current[index] = node;
          }}
          aria-controls={id}
          aria-selected={method === tab}
          tabIndex={method === tab ? 0 : -1}
          onClick={() => onChange(tab)}
          onKeyDown={(event) => {
            const last = buyTabs.length - 1;
            const keys: Record<string, number> = {
              ArrowLeft: index === 0 ? last : index - 1,
              ArrowRight: index === last ? 0 : index + 1,
              Home: 0,
              End: last
            };
            const next = keys[event.key];
            if (next === undefined) return;
            event.preventDefault();
            buttons.current[next]?.focus();
            onChange(buyTabs[next]);
          }}
        >
          {t(`buy_${tab}`)}
        </button>
      ))}
    </div>
  );
}

export default function BuyTabScreen() {
  const unlocked = useIsUnlocked();
  return <Layout>{unlocked && <BuyContent />}</Layout>;
}

function BuyContent() {
  const { t } = useI18n();
  const chain = useChainType();
  const id = useId();
  const [method, setMethod] = useState<BuyTab>('swap');
  const [coin, setCoin] = useState<Coin>(coins.find(([key]) => key === 'sol') ?? coins[0]);
  const prices = useBuyPrices();
  const [swapAmount, setSwapAmount] = useState('');
  const [bridgeAmount, setBridgeAmount] = useState('');
  const [direction, setDirection] = useState<Direction>('withdraw');
  const [opening, setOpening] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const Glyph = icons[method];
  const swapping = method === 'swap';
  const wrapping = direction === 'deposit';
  const payUnit = swapping ? coin[1] : wrapping ? 'QBT' : 'wQBT';
  const amount = swapping ? swapAmount : bridgeAmount;
  const draft: Draft = swapping ? { tab: 'swap', amount, coin } : { tab: 'bridge', amount, direction };
  const url = buyUrl(draft);
  const body = quoteBody(draft);

  async function openBuy() {
    if (opening || !url) return;
    setFailedUrl(null);
    setOpening(true);
    try {
      await browserTabsCreate({ active: true, url });
    } catch {
      setFailedUrl(url);
    } finally {
      setOpening(false);
    }
  }

  return (
    <>
      <Header type="home" LeftComponent={<Text preset="title" text={t('buy_title')} style={{ fontSize: 26 }} />} />
      <Content classname="buy-content" style={{ paddingTop: 0, gap: 10 }}>
        <MethodTabs
          method={method}
          onChange={(tab) => {
            setMethod(tab);
            setFailedUrl(null);
          }}
          id={id}
        />
        <div role="tabpanel" className="buy-panel" id={id} aria-labelledby={`${id}-${method}`}>
          <div className="buy-intro">
            <div className="buy-symbol">
              <Glyph size={24} aria-hidden />
            </div>
            <h2>{t(`buy_${method}_title`)}</h2>
            <p>{t(`buy_${method}_info`)}</p>
          </div>
          <div className="buy-order">
            <div className="buy-input-row" data-long={amount.length > 12}>
              <label htmlFor={`${id}-amount`} className="buy-caption">
                {t(swapping ? 'buy_pay' : 'buy_send')}
              </label>
              <span className="buy-amount">
                <input
                  id={`${id}-amount`}
                  data-testid="buy-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  style={{ fontSize: `clamp(13px, 145cqi / ${Math.max(amount.length, 1)}, 25px)` }}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={!url}
                  aria-describedby={!url ? `${id}-error` : undefined}
                  placeholder="0.00"
                  onChange={(event) => {
                    const setAmount = swapping ? setSwapAmount : setBridgeAmount;
                    setAmount(event.target.value);
                  }}
                />
              </span>
              {swapping ? (
                <label className="buy-picker">
                  <span aria-hidden>
                    <strong>{coin[1]}</strong>
                    <small>{coin[2]}</small>
                  </span>
                  <ChevronDown size={15} aria-hidden />
                  <select
                    data-testid="buy-coin"
                    aria-label={t('buy_asset')}
                    value={coin[0]}
                    onChange={(event) => {
                      const next = coins.find(([key]) => key === event.target.value);
                      if (next) setCoin(next);
                    }}
                  >
                    {coins.map(([key, symbol, network]) => (
                      <option key={key} value={key}>
                        {symbol} · {network}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <button
                  type="button"
                  className="buy-picker"
                  data-testid="buy-direction"
                  aria-label={`${t('buy_direction')} · ${payUnit} → ${wrapping ? 'wQBT' : 'QBT'}`}
                  onClick={() => setDirection(wrapping ? 'withdraw' : 'deposit')}
                >
                  <span>
                    <strong>{payUnit}</strong>
                    <small>{wrapping ? 'Qbit' : 'Ethereum'}</small>
                  </span>
                  <ArrowDownUp size={16} aria-hidden />
                </button>
              )}
            </div>
            {!url && (
              <p className="buy-error" role="alert" id={`${id}-error`}>
                {!swapping && Number(amount) > 210000000
                  ? t('buy_limit')
                  : t('buy_invalid', [String(swapping ? coin[3] : 8)])}
              </p>
            )}
            <div className="buy-route" role="status" aria-atomic="true" data-testid="buy-quote">
              <BuyQuote key={body} body={body} draft={draft} />
            </div>
          </div>
          <BuyPrices prices={prices} />
          <div className="buy-finish">
            {chain !== ChainType.QBIT_MAINNET && <p className="buy-warning">{t('buy_mainnet')}</p>}
            {failedUrl && failedUrl === url && (
              <p className="buy-error" role="alert">
                {t('buy_open_error')}
              </p>
            )}
            <p className="buy-caption">{t('buy_on_site')}</p>
            <Button
              preset="primary"
              data-testid="buy-continue"
              text={t('buy_continue')}
              RightAccessory={<ExternalLink size={16} color="var(--qbit-on-accent)" aria-hidden />}
              disabled={!url}
              loading={opening}
              onClick={openBuy}
            />
          </div>
        </div>
      </Content>
      <Footer px="zero" py="zero">
        <NavTabBar tab="buy" />
      </Footer>
    </>
  );
}
