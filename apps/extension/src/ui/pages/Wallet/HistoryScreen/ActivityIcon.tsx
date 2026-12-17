import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from 'lucide-react';

export function ActivityIcon({ direction }: { direction: 'send' | 'receive' | 'self' | 'mixed' }) {
  const incoming = direction === 'receive';
  const Icon = incoming ? ArrowDownLeft : direction === 'send' ? ArrowUpRight : ArrowLeftRight;
  return (
    <span
      aria-hidden="true"
      data-testid={`history-icon-${direction}`}
      style={{
        width: 36,
        height: 36,
        display: 'grid',
        placeItems: 'center',
        flexShrink: 0,
        borderRadius: '50%',
        color: incoming ? 'var(--qbit-value-up)' : 'var(--qbit-ink)',
        background: incoming ? 'var(--qbit-accent-wash)' : 'var(--qbit-surface-tint)'
      }}
    >
      <Icon size={20} strokeWidth={1.7} />
    </span>
  );
}
