import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";

/** Installs the release on show. The password is asked every time. */
export function InstallUpdate({ version, repository, unusual, onStart }: { version: string; repository: string; unusual: boolean; onStart: (password: string) => Promise<string | null> }) {
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(await onStart(password));
    setBusy(false);
    setPassword("");
  };
  return (
    <form onSubmit={(event) => void submit(event)} aria-label="Install the update" className="flex min-w-0 flex-col gap-3">
      <p className="break-anywhere text-fg-muted">
        Installs {version} from {repository}. Your settings, music and your own files stay as they are.
      </p>
      {unusual ? <Notice tone="error">This is not where releases usually come from. Only go on if you set it up that way.</Notice> : null}
      <TextField label="Your Euno password" name="install-password" type="password" autoComplete="current-password" value={password} onChange={(e) => (setProblem(null), setPassword(e.target.value))} />
      {problem === null ? null : <Notice tone="error">{problem}</Notice>}
      <Button type="submit" variant="primary" className="self-start" disabled={busy || password === ""} focusableWhenDisabled>
        Install version {version}
      </Button>
    </form>
  );
}
