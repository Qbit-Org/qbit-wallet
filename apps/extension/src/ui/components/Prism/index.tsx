import { memo, useEffect, useId, useRef } from 'react';

import './index.less';

function useArtwork() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let inView = true;
    const sync = () => node.toggleAttribute('data-paused', document.hidden || !inView);
    sync();
    document.addEventListener('visibilitychange', sync);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting;
            sync();
          });
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  return ref;
}

function FieldBackdrop({ rings = false, gridScale = 1 }: { rings?: boolean; gridScale?: number }) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  return (
    <>
      <defs>
        <pattern
          id={id + '-grid'}
          width="18"
          height="18"
          patternUnits="userSpaceOnUse"
          patternTransform={`scale(${gridScale})`}
        >
          <circle cx="9" cy="9" r="1.1" fill="var(--qbit-ink)" opacity=".1" />
        </pattern>
        <radialGradient id={id + '-glow'}>
          <stop stopColor="#1AB552" stopOpacity=".32" />
          <stop offset=".5" stopColor="#1AB552" stopOpacity=".12" />
          <stop offset="1" stopColor="#1AB552" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r="184" className="hero-glow" fill={paint('glow')} />
      <rect x="-238" y="-150" width="476" height="300" fill={paint('grid')} />
      {rings && (
        <g fill="none" strokeWidth=".85">
          <circle r="109" stroke="currentColor" opacity=".55" />
          <circle r="143" stroke="currentColor" opacity=".32" />
        </g>
      )}
    </>
  );
}

function Stops({ colors }: { colors: string }) {
  const values = colors.split(' ');
  return (
    <>
      {values.map((color, i) => (
        <stop key={i} offset={i / (values.length - 1)} stopColor={'#' + color} />
      ))}
    </>
  );
}

// The homepage uses mining data to color these three rows. Keep the wallet
// artwork independent of the network, with fixed orange tiles in each row.
const slices = 54;
const orangeSlices = [
  [2, 8, 12, 13, 19, 23, 29, 35, 38, 43, 49],
  [4, 7, 15, 20, 25, 26, 31, 34, 40, 46, 51],
  [1, 6, 10, 16, 17, 22, 28, 33, 37, 42, 47, 52]
];
const tilePitch = 7.5;
const centerRows = [4, 8, 10, 10, 12, 12, 12, 12, 10, 10, 8, 4];
const dotRows = [2, 4, 4, 2];

function TileDisc({ rows }: { rows: number[] }) {
  return (
    <g fill="#1AB552">
      {rows.map((count, row) =>
        Array.from({ length: count }, (_, col) => (
          <rect
            key={row + '-' + col}
            x={(col - (count - 1) / 2) * tilePitch - 2}
            y={(row - (rows.length - 1) / 2) * tilePitch - 2}
            width="4"
            height="4"
            rx=".88"
          />
        ))
      )}
    </g>
  );
}

export const QbitHero = memo(function QbitHero({ rings = false }: { rings?: boolean }) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;

  return (
    <svg
      ref={useArtwork()}
      className="prism-art qbit-hero"
      aria-hidden="true"
      focusable="false"
      viewBox="-190 -113 380 226"
    >
      <defs>
        <radialGradient id={id + '-fade'}>
          <stop offset=".46" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id={id + '-field'}>
          <ellipse rx="238" ry="150" fill={paint('fade')} />
        </mask>
        <linearGradient id={id + '-edges'}>
          <stop stopColor="white" />
          <stop offset=".29" stopColor="white" stopOpacity="0" />
          <stop offset=".71" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="white" />
        </linearGradient>
        <mask id={id + '-arcs'}>
          <rect x="-216" y="-100" width="432" height="200" fill={paint('edges')} />
        </mask>
        <g id={id + '-tiles'}>
          {/* Leave a 54 degree opening for the dot. */}
          {Array.from({ length: slices }, (_, i) => (
            <g key={i} transform={`rotate(${18 - ((i + 0.5) * 306) / slices})`}>
              {orangeSlices.map((orange, row) => (
                <rect
                  key={row}
                  x={73 + (row - 1) * tilePitch}
                  y="-2"
                  width="4"
                  height="4"
                  rx=".88"
                  fill={orange.includes(i) ? '#f7931a' : '#1AB552'}
                />
              ))}
            </g>
          ))}
          <g transform="translate(53 53)">
            <TileDisc rows={dotRows} />
          </g>
        </g>
        <mask
          id={id + '-ring'}
          maskUnits="userSpaceOnUse"
          x="-88"
          y="-88"
          width="176"
          height="176"
          style={{ maskType: 'alpha' }}
        >
          <use href={'#' + id + '-tiles'} />
        </mask>
        <linearGradient id={id + '-light'} x2="0" y2="100%">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".5" stopColor="white" stopOpacity=".52" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g mask={paint('field')}>
        <FieldBackdrop rings={rings} />
        <g fill="none" strokeWidth=".85">
          <g mask={paint('arcs')}>
            <path d="M-216 -64Q0 106 216 -95" stroke="#1AB552" opacity=".55" />
            <path d="M-216 86Q0 -131 216 76" stroke="#f7931a" opacity=".28" />
          </g>
        </g>
        {[
          [-171, -45],
          [-153, 27],
          [-99, -81],
          [-135, 81],
          [117, -45],
          [171, -9],
          [135, 81],
          [153, 45]
        ].map(([x, y], i) => (
          <rect
            key={x}
            className="hero-cell"
            x={x - 2}
            y={y - 2}
            width="4"
            height="4"
            fill={i === 1 || i === 4 ? '#f7931a' : '#1AB552'}
            opacity=".56"
            style={{ animationDelay: -i * 1.65 + 's' }}
          />
        ))}
      </g>
      <use href={'#' + id + '-tiles'} />
      <g mask={paint('ring')}>
        <rect className="hero-pass" x="54" y="-28" width="36" height="56" fill={paint('light')} opacity="0" />
      </g>
      <TileDisc rows={centerRows} />
    </svg>
  );
});

export function Waves() {
  return (
    <>
      <svg
        className="prism-art balance-field"
        aria-hidden="true"
        focusable="false"
        viewBox="-190 -98 380 196"
        preserveAspectRatio="xMidYMid slice"
      >
        <FieldBackdrop gridScale={0.88} />
      </svg>
      <WaveFilaments />
    </>
  );
}

function WaveFilaments() {
  const id = useId();
  return (
    <svg
      ref={useArtwork()}
      className="prism-art prism-waves"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 380 170"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={id}>
          <Stops colors="2bf186 1AB55262 74ffad45 34f68b" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${id})`} strokeWidth=".95" opacity=".9" className="wave-field">
        {Array.from({ length: 34 }, (_, i) => (
          <path
            key={i}
            opacity={0.95 - i * 0.022}
            style={{ animationDelay: -i * 0.135 + 's' }}
            d={`M-20 ${54 + i * 2.65} C64 ${183 - i * 2.85} 118 ${144 + i * 0.6} 201 ${137 + i * 0.55} S318 ${
              14 + i * 3.55
            } 407 ${74 + i * 1.8}`}
          />
        ))}
      </g>
    </svg>
  );
}
