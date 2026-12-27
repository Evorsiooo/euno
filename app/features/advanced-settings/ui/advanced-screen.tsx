import { Guided } from "../../../entities/guides/guide";
import { useState } from "react";
import { ConnectionForms } from "../../../entities/connections/connection-forms";
import { Section } from "../../../shared/ui/section";
import { Button } from "../../../shared/ui/button";
import { Fold } from "../../../shared/ui/fold";
import { LoadingRows } from "../../../shared/ui/loading";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { useDescribed, type Described } from "../../../entities/settings/useDescribed";
import { CATEGORIES, GROUPS, OTHER, OWN_PAGE, labelOf } from "../model/words";
import { GroupForm } from "./group-form";

const listed = (key: string): boolean => CATEGORIES.some(([, keys]) => keys.includes(key));

/** One collapsed group. Its values are read when it is first opened and kept after it is closed again. */
function GroupBlock({ group }: { group: Described }) {
  const [opened, setOpened] = useState(false);
  const [title, about] = GROUPS[group.key] ?? [labelOf(group.key), ""];
  return (
    <div className="card-cell min-w-0 rounded-surface border border-line bg-surface px-3">
      <Fold title={title} about={about} onToggle={(open) => { if (open) setOpened(true); }}>
        {opened ? <GroupForm group={group} title={title} /> : null}
      </Fold>
    </div>
  );
}

/** The Admin "Advanced" settings page (ux-spec 6.9): every setting group that has no page of its own. */
export function AdvancedScreen() {
  const { load, reload } = useDescribed();
  const shown = (load.status === "ready" ? load.value : [])
    // The station's name and zone are on its own page; its time limit is for owners who know what it does.
    .map((group) => (group.key === "station" ? { ...group, fields: group.fields.filter((f) => f.name === "requestTimeoutSeconds") } : group))
    .filter((group) => (group.key === "station" || !OWN_PAGE.has(group.key)) && group.fields.length > 0);
  return (
    <>
      <TopBar title="Advanced" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <LoadingRows label="Loading advanced settings" className="max-w-180" />
        ) : load.status === "error" ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <Guided>
            <div className="guide-wide flex max-w-300 min-w-0 flex-col">
              <p className="pb-4 break-anywhere text-fg-muted">Open a group and pick the choice that fits. The shipped values suit most stations. The usual settings have their own pages.</p>
              <Section className="max-w-180" title="Sign-in and bot check" description="Accounts at other services that decide who gets in. Keys are saved encrypted and never shown again.">
                <ConnectionForms ids={["signIn", "siteSignIn", "botCheck"]} guides={{ signIn: { title: "Sign in with another account" }, botCheck: { title: "Turn on the bot check" } }} />
              </Section>
              {CATEGORIES.map(([heading, keys]) => {
                const groups = shown.filter((group) => (heading === OTHER ? !listed(group.key) : keys.includes(group.key)));
                return groups.length === 0 ? null : (
                  <Section key={heading} title={heading}>
                    <div className="card-columns">
                      {groups.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)).map((group) => (
                        <GroupBlock key={group.key} group={group} />
                      ))}
                    </div>
                  </Section>
                );
              })}
            </div>
          </Guided>
        )}
      </div>
    </>
  );
}
