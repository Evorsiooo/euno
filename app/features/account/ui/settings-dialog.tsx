import { useState, type FormEvent, type ReactNode } from "react";
import { timedFetch } from "../../../entities/session/timedFetch";
import { field } from "../../../entities/session/json";
import { useAccountRules } from "../../../entities/session/rules";
import { removePicture, setPicture } from "../../../entities/picture/picture";
import { chooseOwnTheme, ownThemeChoice, type OwnTheme } from "../../../entities/station/station";
import { Button, IconButton } from "../../../shared/ui/button";
import { ChoiceCard } from "../../../shared/ui/choice-card";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Heading } from "../../../shared/ui/heading";
import { Notice } from "../../../shared/ui/notice";
import { PasswordDialog } from "../../../shared/ui/password-dialog";
import { PictureField, type PictureChoice } from "../../../shared/ui/picture-field";
import { changePasswordMessage, useChangePassword } from "../model/changePassword";
import { refreshSession } from "../model/sessionStore";

/** Who the dialog is for. Without an id and name (signed in from another site) there is only how the site looks. */
export type Account = { readonly id?: string; readonly username: string | null; readonly pictureUrl?: string | null };

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="section-block flex min-w-0 flex-col gap-3">
      <Heading level={3} size="title" className="border-b border-line pb-2">
        {title}
      </Heading>
      {children}
    </section>
  );
}

function PictureForm({ id, url }: { id: string; url: string | null }) {
  const [choice, setChoice] = useState<PictureChoice>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (choice === null || busy) return;
    setBusy(true);
    setProblem(null);
    const signal = new AbortController().signal;
    const outcome = await (choice === "remove" ? removePicture("avatar", id, signal) : setPicture("avatar", id, choice.file, signal)).catch(() => "failed" as const);
    if (outcome === "done") {
      await refreshSession();
      setChoice(null);
    } else setProblem(outcome === "unusable" ? "That file cannot be used as a picture." : "Could not save. Try again.");
    setBusy(false);
  };
  return (
    <form onSubmit={(event) => void save(event)} aria-label="Profile picture" className="flex min-w-0 flex-col gap-3">
      <PictureField label="Profile picture" url={url} choice={choice} onChange={(next) => (setProblem(null), setChoice(next))} />
      {problem === null ? null : <Notice tone="error">{problem}</Notice>}
      {choice === null ? null : (
        <Button type="submit" variant="primary" className="self-start" disabled={busy} focusableWhenDisabled>
          {busy ? "Saving" : "Save picture"}
        </Button>
      )}
    </form>
  );
}

const NAME_WORDS = { saved: "Saved.", invalid: "Check the new name. It may be too short, or use letters that are not allowed.", refused: "Could not change the name. Check your Euno password, or try another name.", failed: "Could not save. Try again." } as const;
type NameResult = keyof typeof NAME_WORDS | null;

async function changeName(username: string, currentPassword: string): Promise<Exclude<NameResult, null>> {
  try {
    const response = await timedFetch("/api/auth/change-name", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, currentPassword }) });
    if (response.ok) return "saved";
    const body: unknown = await response.json().catch(() => null);
    const code = field(body, "error", "code");
    return code === "INVALID_INPUT" ? "invalid" : code === "CHANGE_FAILED" ? "refused" : "failed";
  } catch {
    return "failed";
  }
}

function NameForm({ username }: { username: string }) {
  const [name, setName] = useState(username);
  const [result, setResult] = useState<NameResult>(null);
  const [asking, setAsking] = useState(false);
  const changed = name.trim() !== "" && name !== username;
  const save = async (password: string) => {
    const outcome = await changeName(name, password);
    if (outcome !== "saved") return NAME_WORDS[outcome];
    // As the server keeps it, so the field no longer looks unsaved.
    setName(name.trim().toLowerCase());
    await refreshSession();
    setResult("saved");
    return null;
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) setAsking(true);
      }}
      noValidate
      aria-label="Name"
      className="flex min-w-0 flex-col gap-3"
    >
      <TextField label="Name" name="account-name" autoComplete="username" autoCapitalize="none" spellCheck={false} hint="You sign in with it, and others see it. Letters, numbers, dots, dashes and underscores; capitals become small letters." value={name} onChange={(e) => (setResult(null), setName(e.target.value))} />
      {changed ? (
        <Button type="submit" variant="primary" className="self-start">
          Save name
        </Button>
      ) : null}
      {result === null ? null : <Notice tone="synced">{NAME_WORDS.saved}</Notice>}
      <PasswordDialog open={asking} onOpenChange={setAsking} title="Change your name?" description={`You will sign in as ${name.trim().toLowerCase()}.`} confirmLabel="Change name" onConfirm={save} />
    </form>
  );
}

function PasswordForm() {
  const rules = useAccountRules();
  const minLength = rules?.passwordMinLength ?? null;
  const { pending, outcome, submit } = useChangePassword();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");

  const handle = (event: FormEvent) => {
    event.preventDefault();
    submit(current, next);
  };
  if (outcome === "done") {
    return <Notice tone="synced">Password changed.</Notice>;
  }
  return (
    <form onSubmit={handle} noValidate aria-label="Password" className="flex min-w-0 flex-col gap-3">
      <TextField label="Current Euno password" name="current-password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      <TextField
        label="New password"
        name="new-password"
        type="password"
        autoComplete="new-password"
        required
        hint={minLength === null ? undefined : `At least ${minLength} characters.`}
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      {outcome === null ? null : <Notice tone="error">{changePasswordMessage(outcome, minLength)}</Notice>}
      <Button type="submit" className="self-start" disabled={pending} focusableWhenDisabled>
        {pending ? "Changing password" : "Change password"}
      </Button>
    </form>
  );
}

const THEMES: readonly (readonly [OwnTheme, string, string])[] = [
  [null, "Same as the station", "Follows the choice the station makes for everyone."],
  ["light", "Light", "Always light."],
  ["dark", "Dark", "Always dark."],
];

function DisplayChoice() {
  const [theme, setTheme] = useState(ownThemeChoice);
  return (
    <div role="radiogroup" aria-label="Light or dark" className="grid min-w-0 grid-cols-1 gap-2">
      {THEMES.map(([id, title, about]) => (
        <ChoiceCard key={title} name="own-theme" title={title} about={about} checked={theme === id} onChange={() => (chooseOwnTheme(id), setTheme(id))} />
      ))}
      <p className="text-caption text-fg-muted">Kept on this device.</p>
    </div>
  );
}

/** "Your settings" from the account menu (ux-spec 3.6): picture, name, password and how the site looks on this device. Rebuilt each time it opens, so nothing typed is kept. `labelled` writes it out where an icon alone would not say what it is. */
export function SettingsDialog({ account, labelled = false, extra }: { account: Account; labelled?: boolean; /** What optional modules add about the person's own account. */ extra?: ReactNode }) {
  return (
    <Dialog
      trigger={labelled ? <Button variant="quiet" className="!justify-start !px-3">Your settings</Button> : <IconButton label="Your settings" title="Your settings" icon="settings" className="min-h-8 w-8 min-w-8" />}
      title="Your settings"
      closeLabel="Close"
      place={labelled ? "page" : "menu"}
    >
      {account.username === null ? (
        <Part title="Display">
          <DisplayChoice />
        </Part>
      ) : (
        <div className="section-columns">
          <Part title="Profile">
            {account.id === undefined ? null : <PictureForm id={account.id} url={account.pictureUrl ?? null} />}
            <NameForm username={account.username} />
          </Part>
          <Part title="Password">
            <PasswordForm />
          </Part>
          <Part title="Display">
            <DisplayChoice />
          </Part>
          {extra}
        </div>
      )}
    </Dialog>
  );
}
