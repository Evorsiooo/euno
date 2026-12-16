import { useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Heading } from "../../../shared/ui/heading";
import { Notice } from "../../../shared/ui/notice";
import { Surface } from "../../../shared/ui/surface";
import { rememberSignedIn } from "../../../entities/session/hint";
import { homeFor } from "../../../entities/session/roles";
import { failureMessage, type AuthScreen } from "../model/messages";
import { useAuthForm } from "../model/useAuthForm";

export type AuthScreensProps = {
  readonly screen: AuthScreen;
  readonly stationName: string;
  /** Moves to another address in the app. The screen never touches the address itself. */
  readonly onNavigate: (path: string) => void;
};

/** The plain layout shared by the three screens: only the station name, no menu (ux-spec 3.6). */
function AuthLayout({ stationName, title, children }: { stationName: string; title: string; children: ReactNode }) {
  return (
    <main id="main" className="flex min-h-dvh min-w-0 items-start justify-center bg-canvas p-4 tablet:items-center">
      <div className="flex w-full max-w-dialog min-w-0 flex-col gap-4">
        <p className="min-w-0 text-title font-semibold break-anywhere text-fg">{stationName}</p>
        <Surface className="flex flex-col gap-4">
          <Heading level={1} size="title">
            {title}
          </Heading>
          {children}
        </Surface>
      </div>
    </main>
  );
}

/** A real link (opens in a new tab on Ctrl, Cmd or middle click) that changes screen without reloading otherwise. */
function ScreenLink({ label, path, onNavigate }: { label: string; path: string; onNavigate: (path: string) => void }) {
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(path);
  };
  return (
    <a href={path} onClick={go} className="inline-flex min-h-touch max-w-full items-center self-start rounded-control px-4 font-semibold break-anywhere text-fg-muted hover:bg-control-hover hover:text-fg motion-press">
      {label}
    </a>
  );
}

function Form({ screen, onSubmit, pending, failure, submitLabel, pendingLabel, children }: {
  screen: AuthScreen;
  onSubmit: () => void;
  pending: boolean;
  failure: Parameters<typeof failureMessage>[1] | null;
  submitLabel: string;
  pendingLabel: string;
  children: ReactNode;
}) {
  const handle = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form onSubmit={handle} className="flex min-w-0 flex-col gap-4" noValidate>
      {children}
      {failure === null ? null : <Notice tone="error">{failureMessage(screen, failure)}</Notice>}
      <Button type="submit" variant="primary" size="primary" disabled={pending} focusableWhenDisabled>
        {pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  );
}

function SignIn({ onNavigate }: Pick<AuthScreensProps, "onNavigate">) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const form = useAuthForm("/api/auth/sign-in", (outcome) => {
    rememberSignedIn();
    onNavigate(homeFor(outcome.role));
  });
  return (
    <>
      <Form screen="sign-in" onSubmit={() => form.submit({ username, password })} pending={form.pending} failure={form.failure} submitLabel="Sign in" pendingLabel="Signing in">
        <TextField label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={(e) => setUsername(e.target.value)} />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Form>
      <ScreenLink label="Have a reset code?" path="/sign-in/reset" onNavigate={onNavigate} />
    </>
  );
}

function Reset({ onNavigate }: Pick<AuthScreensProps, "onNavigate">) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const form = useAuthForm("/api/auth/reset", () => setDone(true));
  if (done) {
    return (
      <>
        <Notice tone="synced">Your password was changed. Sign in with the new password.</Notice>
        <Button variant="primary" size="primary" autoFocus onClick={() => onNavigate("/sign-in")}>
          Go to sign in
        </Button>
      </>
    );
  }
  return (
    <>
      <Form screen="reset" onSubmit={() => form.submit({ code, password })} pending={form.pending} failure={form.failure} submitLabel="Change password" pendingLabel="Changing password">
        <TextField label="Reset code" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} required value={code} onChange={(e) => setCode(e.target.value)} />
        <TextField label="New password" name="new-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Form>
      <ScreenLink label="Back to sign in" path="/sign-in" onNavigate={onNavigate} />
    </>
  );
}

function Setup({ onNavigate }: Pick<AuthScreensProps, "onNavigate">) {
  const [setupCode, setSetupCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const form = useAuthForm("/api/auth/setup", () => {
    rememberSignedIn();
    onNavigate("/admin");
  });
  return (
    <Form screen="setup" onSubmit={() => form.submit({ setupCode, username, password })} pending={form.pending} failure={form.failure} submitLabel="Create admin" pendingLabel="Creating admin">
      <TextField label="Setup code" name="setup-code" autoComplete="off" autoCapitalize="none" spellCheck={false} required value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />
      <TextField label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={(e) => setUsername(e.target.value)} />
      <TextField label="Password" name="new-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
    </Form>
  );
}

const TITLES: Record<AuthScreen, string> = { "sign-in": "Sign in", reset: "Use a reset code", setup: "Set up your station" };

/** The sign-in, reset-code and first-admin screens. */
export function AuthScreens({ screen, stationName, onNavigate }: AuthScreensProps) {
  return (
    <AuthLayout stationName={stationName} title={TITLES[screen]}>
      {screen === "sign-in" ? <SignIn onNavigate={onNavigate} /> : screen === "reset" ? <Reset onNavigate={onNavigate} /> : <Setup onNavigate={onNavigate} />}
    </AuthLayout>
  );
}
