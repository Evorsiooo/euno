import { ErrorState } from "../../../shared/ui/states";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { LoadingRows } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { type SaveResult } from "../../../shared/ui/result-notice";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { Switch } from "../../../shared/ui/toggle";
import { useGroup } from "../../../entities/settings/useGroup";
import { useGroupRules } from "../../../entities/settings/useDescribed";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { updatesGroupFromSettings, type UpdatesGroup, type UpdatesStatus } from "../model/updates";
import { useUpdates, type StatusLoad } from "../model/useUpdates";
import { Markdown } from "../../../entities/markdown/markdown";
import { Guided } from "../../../entities/guides/guide";
import { InstallSetup } from "./install-setup";
import { InstallUpdate } from "./install-update";
import { InstallProgress } from "../../../entities/install/progress";
import { useInstall, type Install } from "../../../entities/install/useInstall";

const LINK = "min-h-touch content-center self-start font-semibold underline underline-offset-4";

function Available({ value }: { value: UpdatesStatus & { update: NonNullable<UpdatesStatus["update"]> } }) {
  const { update, guideUrl } = value;
  return (
    <>
      <Notice tone="info" title="Update available">
        Version {update.version} is out. Your site does not update itself.
      </Notice>
      <p className="font-semibold break-anywhere">{update.name}</p>
      <Markdown text={update.notes} />
      <a href={update.url} target="_blank" rel="noopener noreferrer" className={LINK}>
        View the release
      </a>
      {guideUrl === null ? null : (
        <a href={guideUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
          How to update your site
        </a>
      )}
    </>
  );
}

function StatusBody({ load, again }: { load: StatusLoad; again: () => void }) {
  if (load.status === "loading") {
    return (
      <LoadingRows label="Loading the version check" rows={1} />
    );
  }
  if (load.status === "error") return <ErrorState compact title="Could not check for updates right now." action={<Button onClick={again}>Try again</Button>} />;
  const { current, status, update } = load.value;
  return (
    <>
      <p>You are running version {current}.</p>
      {update === null ? null : <Available value={{ ...load.value, update }} />}
      {update === null && status === "ok" ? <p className="text-fg-muted">No newer release was found.</p> : null}
      {status === "unknown" ? <ErrorState compact title="Could not check for updates right now." action={<Button onClick={again}>Try again</Button>} /> : null}
      {status === "off" ? <p className="text-fg-muted">Update checks are off.</p> : null}
    </>
  );
}

function Form({ initial, defaults, saving, result, onSave, onEdit }: { defaults: UpdatesGroup | null; initial: UpdatesGroup; saving: boolean; result: SaveResult; onSave: (body: unknown) => void; onEdit: () => void }) {
  const [enabled, setEnabled] = useState(initial.checkEnabled);
  const [baseline, setBaseline] = useState(initial.checkEnabled);
  const sent = useRef(initial.checkEnabled);
  useEffect(() => {
    setEnabled(initial.checkEnabled);
    setBaseline(initial.checkEnabled);
  }, [initial]);
  useEffect(() => {
    if (result === "saved") setBaseline(sent.current);
  }, [result]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    sent.current = enabled;
    onSave({ ...initial.raw, checkEnabled: enabled });
  };
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col" aria-label="Update check">
      <Section title="Check" description="Your server asks GitHub for the newest release and free-plan limits. Nothing about your station is sent.">
        <Switch
          label="Check for updates"
          checked={enabled}
          onCheckedChange={(value) => {
            onEdit();
            setEnabled(value);
          }}
        />
        {defaults === null ? null : (
          <ResetDefaults
            page="updates"
            onReset={() => {
              onEdit();
              setEnabled(defaults.checkEnabled);
            }}
          />
        )}
      </Section>
      <SaveBar result={result} dirty={result !== "saved" && enabled !== baseline} saving={saving} onDiscard={() => { onEdit(); setEnabled(baseline); }} />
    </form>
  );
}

/** The button that installs the release on show, the progress of an install, and how to switch installing on. */
function Installing({ install, status, repository, usual }: { install: Install; status: StatusLoad; repository: string; usual: string | null }) {
  const { load } = install;
  if (load.status !== "ready") return null;
  const offered = status.status === "ready" ? status.value.update : null;
  const busy = load.job !== null && load.job.stage !== "failed" && load.job.stage !== "done";
  return (
    <>
      {load.job === null || load.kind === null ? null : <InstallProgress job={load.job} kind={load.kind} onDismiss={() => void install.dismiss()} />}
      {offered === null || load.kind === null || busy ? null : (
        <Section title="Install it">
          <InstallUpdate version={offered.version} repository={repository} unusual={usual !== null && usual !== repository} onStart={(password) => install.startUpdate(password, offered.version, repository)} />
        </Section>
      )}
      <InstallSetup state={load} onChanged={install.reload} />
    </>
  );
}

/** The Admin "Updates" page (ux-spec 6.11): whether a newer release is out, its notes, and the switch for the check. */
export function UpdatesScreen() {
  const { load, reload, saving, result, save, clearResult } = useGroup("updates", updatesGroupFromSettings);
  const rules = useGroupRules("updates");
  // Each successful save asks again, so switching the check on or off shows at once.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (result === "saved") setRound((n) => n + 1);
  }, [result]);
  const status = useUpdates(round);
  const install = useInstall(true);
  return (
    // The guide is about switching installing on, so it is offered only while that is off.
    <SettingsPage title="Updates" load={load} reload={reload}>
      {(value) => (
        <Guided offered={install.load.status === "ready" && install.load.kind === null}>
          <div className="section-columns">
            <Section title="This version">
              <StatusBody load={status} again={() => setRound((n) => n + 1)} />
            </Section>
            <Installing install={install} status={status} repository={value.repository} usual={updatesGroupFromSettings(rules.defaults)?.repository ?? null} />
            <Form initial={value} defaults={updatesGroupFromSettings(rules.defaults)} saving={saving} result={result} onSave={save} onEdit={clearResult} />
          </div>
        </Guided>
      )}
    </SettingsPage>
  );
}
