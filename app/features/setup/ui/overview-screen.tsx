import { Explained, Guided } from "../../../entities/guides/guide";
import { useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Icon } from "../../../shared/ui/icons";
import { LoadingRows } from "../../../shared/ui/loading";
import { Section } from "../../../shared/ui/section";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { nextStepId, type SetupItem } from "../model/items";
import { useSetup, type SetupState } from "../model/useSetup";

function go(path: string, navigate: (path: string) => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(path);
  };
}

function Step({ item, next, onNavigate }: { item: SetupItem; next: boolean; onNavigate: (path: string) => void }) {
  return (
    <li className={`flex min-w-0 items-start gap-3 rounded-surface p-3 ${next ? "bg-accent-soft" : ""}`}>
      <span className={`mt-1 flex size-6 shrink-0 items-center justify-center rounded-pill ${item.done ? "bg-synced text-synced-fg" : "border border-line-strong"}`}>
        {item.done ? <Icon name="check" className="size-4" /> : null}
      </span>
      <div className="flex min-w-0 flex-col">
        <a href={item.path} onClick={go(item.path, onNavigate)} className="min-h-touch content-center font-semibold break-anywhere text-fg underline-offset-4 hover:underline">
          {item.label}
          <span className="sr-only">{item.done === null ? "" : item.done ? ", done" : next ? ", next step" : ", not done"}</span>
        </a>
        <span className="text-caption break-anywhere text-fg-muted">{item.hint}</span>
        {item.done === null ? <span className="text-caption font-semibold text-error">Could not check this step.</span> : null}
      </div>
    </li>
  );
}

function Checklist({ items, onNavigate }: { items: readonly SetupItem[]; onNavigate: (path: string) => void }) {
  const next = nextStepId(items);
  return (
    <Section title="Set up your station" description="Follow the steps in order. Each one ticks itself when it is done.">
      <ol aria-label="Setup steps" className="flex min-w-0 flex-col gap-1">
        {items.map((item) => (
          <Step key={item.id} item={item} next={item.id === next} onNavigate={onNavigate} />
        ))}
      </ol>
    </Section>
  );
}

function Body({ state, reload, showDone, onNavigate }: { state: SetupState; reload: () => void; showDone: boolean; onNavigate: (path: string) => void }) {
  if (state.status === "loading") {
    return (
      <LoadingRows label="Loading the setup steps" rows={2} />
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState title="Could not load the setup steps" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  const finished = state.items.every((item) => item.done);
  if (finished && !showDone) return <p role="status" className="min-w-0 text-fg-muted">Setup is complete.</p>;
  return <Checklist items={state.items} onNavigate={onNavigate} />;
}

/** The Admin Overview (ux-spec 5): the setup checklist while it is unfinished, then what the station is doing. */
export function OverviewScreen({ onNavigate, notice, station }: { onNavigate: (path: string) => void; notice?: ReactNode; station?: ReactNode }) {
  const { state, reload } = useSetup();
  const [showDone, setShowDone] = useState(false);
  const finished = state.status === "ready" && state.items.every((item) => item.done);
  return (
    <>
      <TopBar
        title="Overview"
        end={
          finished ? (
            <Button variant="secondary" onClick={() => setShowDone((v) => !v)}>
              {showDone ? "Hide setup checklist" : "Show setup checklist"}
            </Button>
          ) : undefined
        }
      />
      <div className="min-w-0 px-3 py-6 tablet:px-5">
        <Guided>
          <div className="overview-columns w-full max-w-300 min-w-0">
            <Explained name="the setup steps" pieces={[{ title: "Finish the checklist" }]} also={["Set up live voice", "Use your own web address"]}>
              <Body state={state} reload={reload} showDone={showDone} onNavigate={onNavigate} />
            </Explained>
            <div className="flex min-w-0 flex-col gap-7">
              {notice}
              {station}
            </div>
          </div>
        </Guided>
      </div>
    </>
  );
}
