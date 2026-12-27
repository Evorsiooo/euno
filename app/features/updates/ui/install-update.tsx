import { Button } from "../../../shared/ui/button";
import { Notice } from "../../../shared/ui/notice";
import { PasswordDialog } from "../../../shared/ui/password-dialog";

/** Installs the release on show. The password is asked every time. */
export function InstallUpdate({ version, repository, unusual, onStart }: { version: string; repository: string; unusual: boolean; onStart: (password: string) => Promise<string | null> }) {
  const about = `Installs ${version} from ${repository}. Your settings, music and your own files stay as they are.`;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="break-anywhere text-fg-muted">{about}</p>
      {unusual ? <Notice tone="error">This is not where releases usually come from. Only go on if you set it up that way.</Notice> : null}
      <PasswordDialog trigger={<Button variant="primary" className="self-start">Install version {version}</Button>} title={`Install version ${version}?`} description={about} confirmLabel="Install it" onConfirm={onStart} />
    </div>
  );
}
