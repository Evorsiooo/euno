/*
 * Euno's own artwork for anything with no picture of its own: broadcast rings around an off-centre dot, over a run of
 * level bars. The same words always draw the same picture, so a show or a song keeps its look between visits.
 */
import { cx } from "./cx";

function seedOf(words: string): number {
  let seed = 2166136261;
  for (let i = 0; i < words.length; i += 1) seed = Math.imul(seed ^ words.charCodeAt(i), 16777619) >>> 0;
  return seed;
}

const PAINT = [
  "bg-accent text-accent-fg",
  "bg-ink text-ink-fg",
  "bg-accent-soft text-fg",
  "bg-surface-muted text-fg",
] as const;

/** `seed` is the show's or song's name. Decoration only: whatever it stands for is written beside it. */
export function StationArt({ seed, className }: { seed: string; className?: string }) {
  const n = seedOf(seed);
  const x = 22 + (n % 57);
  const y = 18 + ((n >>> 6) % 34);
  const gap = 9 + ((n >>> 12) % 5);
  const bars = Array.from({ length: 12 }, (_, i) => 6 + ((n >>> (i * 2)) % 5) * 5 + ((i * 7 + (n % 11)) % 9));
  return (
    <span aria-hidden="true" className={cx("block aspect-square overflow-hidden", PAINT[n % PAINT.length], className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax slice" className="size-full" fill="currentColor" stroke="currentColor">
        <circle cx={x} cy={y} r={4} stroke="none" />
        {[1, 2, 3, 4, 5, 6, 7].map((ring) => (
          <circle key={ring} cx={x} cy={y} r={ring * gap} fill="none" strokeWidth={ring % 3 === 0 ? 2.5 : 0.8} opacity={1 - ring * 0.11} />
        ))}
        {bars.map((height, i) => (
          <rect key={i} x={2 + i * 8.2} y={100 - height} width={5.4} height={height} stroke="none" />
        ))}
      </svg>
    </span>
  );
}

/** A picture if there is one, else the station's own artwork. */
export function Artwork({ url, seed, className }: { url: string | null; seed: string; className?: string }) {
  if (url === null) return <StationArt seed={seed} className={className} />;
  return <img src={url} alt="" loading="lazy" className={cx("block aspect-square object-cover", className)} />;
}
