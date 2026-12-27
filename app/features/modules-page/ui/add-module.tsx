import { useId, useRef, useState, type ChangeEvent } from "react";
import type { ModuleFile } from "../../../../core/install/moduleFiles";
import { InstallProgress } from "../../../entities/install/progress";
import { useInstall } from "../../../entities/install/useInstall";
import { Button } from "../../../shared/ui/button";
import { PasswordDialog } from "../../../shared/ui/password-dialog";
import { Section } from "../../../shared/ui/section";
import { readFolder, type Folder } from "../model/folder";

function Picker({ onStart }: { onStart: (password: string, folder: string, files: readonly ModuleFile[]) => Promise<string | null> }) {
  const [folder, setFolder] = useState<Folder | null>(null);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    setFolder(await readFolder([...(event.target.files ?? [])]));
  };
  return (
    <div role="group" aria-label="Add a module" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={id} className="text-label font-semibold">The module's folder, from your computer</label>
        {/* The browser's own picker reads as plain text, so ours opens it. Choosing a whole folder is not in the standard input types. */}
        <input ref={input} id={id} type="file" multiple hidden {...{ webkitdirectory: "" }} onClick={(e) => (e.currentTarget.value = "")} onChange={(event) => void pick(event)} />
        <Button className="self-start" aria-label={`${folder === null ? "Choose folder" : "Change folder"}: the module's folder`} onClick={() => input.current?.click()}>
          {folder === null ? "Choose folder" : "Change folder"}
        </Button>
        {folder === null ? null : (
          <p className="break-anywhere text-fg-muted">
            {folder.name}: {folder.files.length} files
          </p>
        )}
      </div>
      <p className="text-caption break-anywhere text-fg-muted">A module's code runs inside your station. Only add one from someone you trust. A design takes over the whole public page, Play included, once you pick it under Appearance.</p>
      {folder === null ? (
        <Button variant="primary" className="self-start" disabled focusableWhenDisabled>
          Add module
        </Button>
      ) : (
        <PasswordDialog
          trigger={<Button variant="primary" className="self-start">Add module</Button>}
          title={`Add ${folder.name}?`}
          description="Its code runs inside your station."
          confirmLabel="Add it"
          onConfirm={(password) => onStart(password, folder.name, folder.files)}
        />
      )}
    </div>
  );
}

/** Adding a module from Admin, where installing is set up; otherwise where to set it up. */
export function AddModule({ updatesPath }: { updatesPath: string }) {
  const install = useInstall();
  const { load } = install;
  if (load.status !== "ready") return null;
  if (load.kind === null) {
    return (
      <Section className="pt-0" title="Add a module">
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
