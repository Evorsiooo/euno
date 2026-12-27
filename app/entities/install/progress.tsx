import type { InstallJob } from "../../../core/install/job";
import { Button } from "../../shared/ui/button";
import { ConfirmDialog } from "../../shared/ui/dialog";
import { Notice } from "../../shared/ui/notice";
import { ProgressBar } from "../../shared/ui/progress";
import { Section } from "../../shared/ui/section";
import { reasonText, STAGES, stageName, type InstallerKind } from "./words";

const LINK = "min-h-touch content-center self-start font-semibold underline underline-offset-4";

const nameOf = (job: InstallJob): string => (job.kind === "update" ? `Update to ${job.target}` : `Adding the ${job.target} module`);

function Steps({ job, kind }: { job: InstallJob; kind: InstallerKind }) {
  const stages = STAGES[kind];
  const at = job.stage === "done" ? stages.length : stages.indexOf(job.stage);
  return (
    <>
      <ProgressBar label={stageName(job.stage, kind)} value={Math.round((at / stages.length) * 100)} />
      <ol className="flex flex-col gap-1">
        {stages.map((stage, i) => (
          <li key={stage} className={i === at ? "font-semibold" : "text-fg-muted"} aria-current={i === at ? "step" : undefined}>
            {i < at ? "✓ " : ""}
            {stageName(stage, kind)}
            {stage === "copying" && i === at && job.total > 0 ? ` (${job.done} of ${job.total})` : ""}
          </li>
        ))}
      </ol>
    </>
  );
}

function Outcome({ job }: { job: InstallJob }) {
  if (job.stage === "done") {
    return (
      <>
        <Notice tone="info" title="Done">
          {job.kind === "update" ? `Your station now runs ${job.target}.` : `The ${job.target} module is in. Reload the page, then switch it on under Modules.`}
        </Notice>
        <Button variant="primary" className="self-start" onClick={() => window.location.reload()}>
          Reload the page
        </Button>
      </>
    );
  }
  return (
    <>
      <Notice tone="error" title="It did not go through">
        {reasonText(job.reason)}
      </Notice>
      {job.files.length === 0 ? null : (
        <ul className="list-disc pl-5 break-anywhere">
          {job.files.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Stopping is only offered while nothing has changed on the site; a finished or waiting one can be cleared. */
function Actions({ job, kind, onDismiss }: { job: InstallJob; kind: InstallerKind; onDismiss: () => void }) {
  const over = job.stage === "done" || job.stage === "failed";
  const waiting = job.stage === "building";
  if (over || (waiting && kind === "github")) {
    return (
      <Button className="self-start" onClick={onDismiss}>
        Clear
      </Button>
    );
  }
  if (waiting || kind !== "github" || job.stage === "merging") return null;
  return (
    <ConfirmDialog
      trigger={<Button className="self-start">Stop</Button>}
      title="Stop this install?"
      description="Nothing on your site has changed yet."
      confirmLabel="Stop it"
      cancelLabel="Keep going"
      onConfirm={onDismiss}
    />
  );
}

/** Where an install is at, with a way to stop an unfinished one or clear a finished one. */
export function InstallProgress({ job, kind, onDismiss }: { job: InstallJob; kind: InstallerKind; onDismiss: () => void }) {
  const over = job.stage === "done" || job.stage === "failed";
  return (
    <Section title={nameOf(job)}>
      <div role="status" className="flex min-w-0 flex-col gap-3">
        {over ? <Outcome job={job} /> : <Steps job={job} kind={kind} />}
      </div>
      {!over && job.stage !== "building" ? <p className="text-caption text-fg-muted">{kind === "github" ? "You can leave this page. If it has not finished when you come back, it carries on." : "You can leave this page. It carries on."}</p> : null}
      {job.link === null ? null : (
        <a href={job.link} target="_blank" rel="noopener noreferrer" className={LINK}>
          See the change on GitHub
        </a>
      )}
      <Actions job={job} kind={kind} onDismiss={onDismiss} />
    </Section>
  );
}
