import { Section } from "../../shared/ui/section";
import { Group } from "./parts";

/*
 * Every class below is written out in full so Tailwind can see it. The lint rules ban any colour or size that is
 * not a token, so this list is also a check that the token names still exist.
 */
const SURFACES = [
  { name: "canvas", swatch: "bg-canvas" },
  { name: "surface", swatch: "bg-surface" },
  { name: "surface-muted", swatch: "bg-surface-muted" },
  { name: "control", swatch: "bg-control" },
  { name: "control-hover", swatch: "bg-control-hover" },
  { name: "overlay-scrim", swatch: "bg-overlay-scrim" },
  { name: "line", swatch: "bg-line" },
  { name: "edge", swatch: "bg-edge" },
  { name: "line-strong", swatch: "bg-line-strong" },
  { name: "focus", swatch: "bg-focus" },
] as const;

const TEXT_AND_FILLS = [
  { name: "fg", swatch: "bg-fg" },
  { name: "fg-muted", swatch: "bg-fg-muted" },
  { name: "ink", swatch: "bg-ink" },
  { name: "ink-fg", swatch: "bg-ink-fg" },
  { name: "accent", swatch: "bg-accent" },
  { name: "accent-hover", swatch: "bg-accent-hover" },
  { name: "accent-fg", swatch: "bg-accent-fg" },
  { name: "accent-soft", swatch: "bg-accent-soft" },
] as const;

const SIGNALS = [
  { name: "on-air", swatch: "bg-on-air" },
  { name: "on-air-fg", swatch: "bg-on-air-fg" },
  { name: "on-air-soft", swatch: "bg-on-air-soft" },
  { name: "synced", swatch: "bg-synced" },
  { name: "synced-fg", swatch: "bg-synced-fg" },
  { name: "synced-soft", swatch: "bg-synced-soft" },
  { name: "warn", swatch: "bg-warn" },
  { name: "warn-fg", swatch: "bg-warn-fg" },
  { name: "warn-soft", swatch: "bg-warn-soft" },
  { name: "error", swatch: "bg-error" },
  { name: "error-fg", swatch: "bg-error-fg" },
  { name: "error-soft", swatch: "bg-error-soft" },
] as const;

function Swatches({ items }: { items: readonly { name: string; swatch: string }[] }) {
  return (
    <ul className="grid min-w-0 grid-cols-2 gap-3 tablet:grid-cols-4">
      {items.map((item) => (
        <li key={item.name} className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className={`size-touch shrink-0 rounded-control border border-line-strong ${item.swatch}`} />
          <span className="min-w-0 text-caption break-anywhere">{item.name}</span>
        </li>
      ))}
    </ul>
  );
}

const TYPE_TIERS = [
  { name: "display", cls: "font-display text-display" },
  { name: "heading", cls: "font-display text-heading" },
  { name: "title", cls: "font-display text-title" },
  { name: "body", cls: "text-body" },
  { name: "caption", cls: "text-caption" },
] as const;

export function TokensSection() {
  return (
    <Section title="Tokens" description="The closed set: a screen can use only these names.">
      <Group title="Surfaces and lines">
        <Swatches items={SURFACES} />
      </Group>
      <Group title="Text, ink and accent">
        <Swatches items={TEXT_AND_FILLS} />
      </Group>
      <Group title="Signals">
        <Swatches items={SIGNALS} />
      </Group>
      <Group title="Type">
        <ul className="flex min-w-0 flex-col gap-3">
          {TYPE_TIERS.map((tier) => (
            <li key={tier.name} className={`min-w-0 break-anywhere ${tier.cls}`}>
              {tier.name}: Mix
            </li>
          ))}
          <li className="min-w-0 break-anywhere font-mono text-caption">mono: 00:42 120 BPM</li>
        </ul>
      </Group>
      <Group title="Radii, shadows and touch sizes">
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <span className="grid size-touch-primary place-items-center rounded-control border border-line-strong text-caption">6</span>
          <span className="grid size-touch-primary place-items-center rounded-surface border border-line-strong text-caption">10</span>
          <span className="grid size-touch-primary place-items-center rounded-pill border border-line-strong text-caption">pill</span>
          <span className="grid size-touch-primary place-items-center rounded-surface bg-surface text-caption shadow-raised">raised</span>
          <span className="grid size-touch-primary place-items-center rounded-surface bg-surface text-caption shadow-overlay">overlay</span>
          <span className="grid size-touch-min place-items-center border border-line-strong text-caption">24</span>
          <span className="grid size-touch place-items-center border border-line-strong text-caption">44</span>
          <span className="grid size-touch-primary place-items-center border border-line-strong text-caption">48</span>
        </div>
      </Group>
      <Group title="Breakpoints">
        <p className="min-w-0 break-anywhere text-fg-muted">Tablet from 768 px. Desktop from 1280 px. Below 768 px the layout is one column.</p>
      </Group>
    </Section>
  );
}
