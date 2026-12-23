import { isNull } from 'lodash';
import { useRef, useState } from 'react';

import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { spacing } from '@/ui/theme/spacing';
import { useI18n } from '@qbit/wallet-state';

import { $baseContainerStyle, $baseInputStyle, InputProps } from '.';

export function PasswordInput(props: InputProps) {
  const { placeholder, containerStyle, style: $inputStyleOverride, onKeyDown, ...rest } = props;
  const { t } = useI18n();
  const [type, setType] = useState<'password' | 'text'>('password');
  const visibilityButton = useRef<HTMLButtonElement>(null);
  const visibilityLabel = t(type === 'password' ? 'show_password' : 'hide_password');
  const $style = Object.assign(
    {},
    $baseInputStyle,
    { padding: `${spacing.extraSmall}px 0 ${spacing.extraSmall}px 12px` },
    $inputStyleOverride
  );
  return (
    <div style={Object.assign({}, $baseContainerStyle, containerStyle)}>
      <LockKeyhole size={16} style={{ marginLeft: 14, color: 'var(--qbit-muted)' }} aria-hidden="true" />
      <input
        aria-label={placeholder || t('password')}
        placeholder={isNull(placeholder) ? t('password') : placeholder}
        type={type}
        style={$style}
        {...rest}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          // Opt into the eye separately from Tab. Moving focus never reveals the value.
          if (event.key === 'F2' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
            event.preventDefault();
            visibilityButton.current?.focus();
          }
        }}
      />
      <button
        className="prism-icon"
        type="button"
        style={{ marginRight: 8, color: 'var(--qbit-muted)' }}
        ref={visibilityButton}
        tabIndex={-1}
        aria-label={visibilityLabel}
        aria-keyshortcuts="F2"
        title={`${visibilityLabel} (F2 → Enter)`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          // A seed word's surrounding card normally focuses its input on click.
          // Keep Enter on the eye so keyup cannot also submit the form.
          event.stopPropagation();
          setType(type === 'password' ? 'text' : 'password');
        }}
      >
        {type === 'password' ? <Eye size={18} /> : <EyeOff size={18} />}
      </button>
    </div>
  );
}
