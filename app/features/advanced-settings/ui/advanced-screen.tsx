import { useState } from "react";
import { ConnectionForms } from "../../../entities/connections/connection-forms";
import { Section } from "../../../shared/ui/section";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { useDescribed, type Described } from "../../../entities/settings/useDescribed";
import { GROUPS, OWN_PAGE, labelOf } from "../model/words";
import { GroupForm } from "./group-form";

const ORDER = Object.keys(GROUPS);
const place = (key: string): number => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);

/** One collapsed group. Its values are read when it is first opened and kept after it is closed again. */
function GroupBlock({ group }: { group: Described }) {
  const [opened, setOpened] = useState(false);
  const [title, about] = GROUPS[group.key] ?? [labelOf(group.key), ""];
  return (
    <details className="min-w-0 border-b border-line" onToggle={(event) => {
        // Read now: the event is gone by the time the state is worked out.
        if (event.currentTarget.open) setOpened(true);
      }}>
      <summary className="min-h-touch cursor-pointer py-3 break-anywhere">
        <span className="font-semibold text-fg">{title}</span>
        {about === "" ? null : <span className="block text-caption text-fg-muted">{about}</span>}
      </summary>
      {opened ? (
        <div className="min-w-0 pb-5">
          <GroupForm group={group} title={title} />
        </div>
      ) : null}
    </details>
  );
}

/** The Admin "Advanced" settings page (ux-spec 6.9): every setting group that has no page of its own. */
export function AdvancedScreen() {
  const { load, reload } = useDescribed();
  return (
    <>
      <TopBar title="Advanced" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <div role="status" aria-label="Loading advanced settings" className="flex max-w-180 flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : load.status === "error" ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <div className="flex max-w-180 min-w-0 flex-col">
            <Section title="Sign-in and bot check" description="Accounts at other services that decide who gets in. Keys are saved encrypted and never shown again.">
              <ConnectionForms ids={["signIn", "siteSignIn", "botCheck"]} />
            </Section>
            <p className="pb-3 break-anywhere text-fg-muted">Open a group and pick the choice that fits. The shipped values suit most stations. The usual settings have their own pages.</p>
            {load.value
              // The station's name and zone are on its own page; its time limit is for owners who know what it does.
              .map((group) => (group.key === "station" ? { ...group, fields: group.fields.filter((f) => f.name === "requestTimeoutSeconds") } : group))
              .filter((group) => (group.key === "station" || !OWN_PAGE.has(group.key)) && group.fields.length > 0)
              .sort((a, b) => place(a.key) - place(b.key))
              .map((group) => (
                <GroupBlock key={group.key} group={group} />
              ))}
          </div>
        )}
      </div>
    </>
  );
}
