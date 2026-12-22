import { useCallback } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Section } from "../../../shared/ui/section";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { useDescribed, type Described } from "../model/useDescribed";
import { GroupForm } from "./group-form";
import { useUnsaved } from "../../../shared/ui/use-unsaved";

/** The two parts of the page. The reconnect time is the studio's lease lifetime, so it is saved in that group. */
const PARTS = [
  { key: "studioLease", title: "Reconnecting", only: ["defaultTtlSeconds"], about: "How long the studio is held for a DJ whose connection drops. It must lie between the shortest and longest times under Advanced, Studio control (5 to 300 seconds unless changed)." },
  { key: "studioDefaults", title: "Microphone and jingle pads", only: null, about: "What counts as silence on the DJ's microphone, the Audio check levels, how the voice is evened out, how many jingle pads the Live page shows, and how listeners' music gives way to the voice." },
] as const;

function Part({ part, group, setDirty }: { part: (typeof PARTS)[number]; group: Described; setDirty: (key: string, dirty: boolean) => void }) {
  const report = useCallback((dirty: boolean) => setDirty(part.key, dirty), [part.key, setDirty]);
  const only: readonly string[] | null = part.only;
  const shown = only === null ? group : { ...group, fields: group.fields.filter((f) => only.includes(f.name)) };
  return (
    <Section title={part.title} description={part.about}>
      <GroupForm group={shown} title={part.title} onDirty={report} />
    </Section>
  );
}

/** The Admin "Studio defaults" settings page (ux-spec 6.6): reconnect time, dead air and the pad count. */
export function StudioDefaultsScreen() {
  const { load, reload } = useDescribed();
  const { setDirty, question } = useUnsaved();
  const found = load.status === "ready" ? PARTS.flatMap((part) => load.value.filter((group) => group.key === part.key).map((group) => ({ part, group }))) : [];
  return (
    <>
      <TopBar title="Studio defaults" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <div role="status" aria-label="Loading studio defaults settings" className="flex max-w-180 flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : found.length < PARTS.length ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <div className="flex max-w-180 min-w-0 flex-col">
            {found.map(({ part, group }) => (
              <Part key={part.key} part={part} group={group} setDirty={setDirty} />
            ))}
          </div>
        )}
      </div>
      {question}
    </>
  );
}
