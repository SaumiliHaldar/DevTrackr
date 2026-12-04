import { forwardRef } from 'react';

export type Dna = {
  total: number; hours: number[]; persona?: string; window?: string; share?: number;
  peak_day?: string; peak_hour?: number; per_active_day?: number; weekend_share?: number; tz?: string;
};

const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

const W = 1080, H = 1350, PAD = 72, INNER = W - PAD * 2;
const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";

interface Props { dna: Dna; name: string; handle?: string | null; avatarUrl: string; issued?: Date | null }

/** The Dev ID card. Drawn as SVG at export size (1080×1350, 4:5) so the PNG is pixel-identical to what's on screen. */
const DevCard = forwardRef<SVGSVGElement, Props>(({ dna, name, handle, avatarUrl, issued }, ref) => {
  const max = Math.max(1, ...dna.hours);
  const slot = INNER / 24;
  const issuedLabel = issued ? issued.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const stats: [string, string][] = dna.total
    ? [[`${dna.peak_day} ${hourLabel(dna.peak_hour!)}`, 'Peak'], [`${dna.per_active_day}`, 'Per active day'], [`${dna.weekend_share}%`, 'Weekends']]
    : [['—', 'Peak'], ['—', 'Per active day'], ['—', 'Weekends']];

  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" role="img"
      aria-label={`Dev ID card: ${name}, ${dna.persona ?? 'not synced yet'}`} className="w-full h-auto block">
      <rect width={W} height={H} fill="#fff" />
      <rect x="12" y="12" width={W - 24} height={H - 24} fill="none" stroke="#000" strokeWidth="12" />

      {/* Header */}
      <text x={PAD} y="118" fontFamily={MONO} fontSize="30" letterSpacing="6" fill="#000">DEVTRACKR / DEV ID</text>
      <text x={W - PAD} y="118" fontFamily={MONO} fontSize="30" letterSpacing="4" fill="#000" textAnchor="end">
        {String(dna.total).padStart(4, '0')} COMMITS
      </text>
      <line x1={PAD} y1="152" x2={W - PAD} y2="152" stroke="#000" strokeWidth="4" />

      {/* Photo + name */}
      <rect x={PAD + 14} y="206" width="220" height="260" fill="#000" />
      <image href={avatarUrl} x={PAD} y="192" width="220" height="260" preserveAspectRatio="xMidYMid slice" />
      <rect x={PAD} y="192" width="220" height="260" fill="none" stroke="#000" strokeWidth="6" />
      <text x={PAD + 270} y="280" fontFamily={FONT} fontSize="58" fontWeight="900" fill="#000"
        textLength={name.length > 16 ? INNER - 270 : undefined} lengthAdjust="spacingAndGlyphs">{name.toUpperCase()}</text>
      {handle && <text x={PAD + 270} y="336" fontFamily={MONO} fontSize="32" fill="#555">@{handle}</text>}
      <text x={PAD + 270} y="436" fontFamily={MONO} fontSize="26" letterSpacing="3" fill="#888">ISSUED {issuedLabel.toUpperCase()}</text>

      {/* Persona — squeezed to the card width, whatever its length */}
      <text x={PAD} y="660" fontFamily={FONT} fontSize="150" fontWeight="900" fill="#000"
        textLength={INNER} lengthAdjust="spacingAndGlyphs">{(dna.persona ?? 'Unsynced').toUpperCase()}</text>
      <text x={PAD} y="724" fontFamily={FONT} fontSize="34" fontWeight="600" fill="#555">
        {dna.total ? `${dna.share}% of commits land between ${dna.window}` : 'Sync GitHub to decode your coding DNA'}
      </text>

      {/* 24-hour barcode: bar width = commits in that hour (local time) */}
      {dna.hours.map((n, h) => {
        const w = n ? 6 + (n / max) * (slot - 12) : 2;
        return <rect key={h} x={PAD + h * slot + (slot - w) / 2} y="790" width={w} height="200" fill={n ? '#000' : '#ccc'} />;
      })}
      {['12 AM', '6 AM', '12 PM', '6 PM', '12 AM'].map((t, i) => (
        <text key={i} x={PAD + i * (INNER / 4)} y="1036" fontFamily={MONO} fontSize="24" fill="#888"
          textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}>{t}</text>
      ))}

      {/* Stats */}
      <line x1={PAD} y1="1080" x2={W - PAD} y2="1080" stroke="#000" strokeWidth="4" />
      {stats.map(([value, label], i) => (
        <g key={label}>
          <text x={PAD + (i + 0.5) * (INNER / 3)} y="1170" fontFamily={FONT} fontSize="48" fontWeight="900" fill="#000" textAnchor="middle">{value}</text>
          <text x={PAD + (i + 0.5) * (INNER / 3)} y="1214" fontFamily={MONO} fontSize="22" letterSpacing="3" fill="#888" textAnchor="middle">{label.toUpperCase()}</text>
        </g>
      ))}
      <text x={W - PAD} y="1290" fontFamily={MONO} fontSize="24" fill="#000" textAnchor="end">devtrackrr.vercel.app</text>
      <text x={PAD} y="1290" fontFamily={MONO} fontSize="24" fill="#888">{(dna.tz ?? '').toUpperCase()}</text>
    </svg>
  );
});

export default DevCard;
