import { useState, type ChangeEvent, type FormEvent } from "react";
import type { ModuleFile } from "../../../../core/install/moduleFiles";
import { InstallProgress } from "../../../entities/install/progress";
import { useInstall } from "../../../entities/install/useInstall";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import { readFolder, type Folder } from "../model/folder";

function Picker({ onStart }: { onStart: (password: string, folder: string, files: readonly ModuleFile[]) => Promise<string | null> }) {
  const [folder, setFolder] = useState<Folder | null>(null);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    setProblem(null);
    setFolder(await readFolder([...(event.target.files ?? [])]));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (folder === null) return;
    setBusy(true);
    setProblem(await onStart(password, folder.name, folder.files));
    setBusy(false);
    setPassword("");
  };
  return (
    <form onSubmit={(event) => void submit(event)} aria-label="Add a module" className="flex min-w-0 flex-col gap-3">
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-label font-semibold">The module's folder, from your computer</span>
        {/* Choosing a whole folder is not in the standard input types. */}
        <input type="file" multiple {...{ webkitdirectory: "" }} className="min-h-touch w-full min-w-0 text-body" onChange={(event) => void pick(event)} />
      </label>
      {folder === null ? null : (
        <p className="break-anywhere text-fg-muted">
          {folder.name}: {folder.files.length} files
        </p>
      )}
      <p className="text-caption break-anywhere text-fg-muted">A module's code runs inside your station. Only add one from someone you trust.</p>
      <TextField label="Your password" name="module-password" type="password" autoComplete="current-password" value={password} onChange={(e) => (setProblem(null), setPassword(e.target.value))} />
      {problem === null ? null : <Notice tone="error">{problem}</Notice>}
      <Button type="submit" variant="primary" className="self-start" disabled={busy || folder === null || password === ""} focusableWhenDisabled>
        Add module
      </Button>
    </form>
  );
}

/** Adding a module from Admin, where installing is set up; otherwise where to set it up. */
export function AddModule({ updatesPath }: { updatesPath: string }) {
  const install = useInstall();
  const { load } = install;
  if (load.status !== "ready") return null;
  if (load.kind === null) {
    return (
      <Section title="Add a module">
        <p>
          To add modules from here, first set up installing on the{" "}
          <a href={updatesPath} className="underline underline-offset-4">
            Updates page
          </a>
          .
        </p>
      </Section>
    );
  }
  const busy = load.job !== null && load.job.stage !== "failed" && load.job.stage !== "done";
  return (
    <>
      {load.job === null ? null : <InstallProgress job={load.job} kind={load.kind} onDismiss={() => void install.dismiss()} />}
      {busy ? null : (
        <Section title="Add a module" description="A module with the same name is replaced.">
          <Picker onStart={install.startModule} />
        </Section>
      )}
    </>
  );
}
