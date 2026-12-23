import { useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Heading } from "../../../shared/ui/heading";
import { Notice } from "../../../shared/ui/notice";
import { Surface } from "../../../shared/ui/surface";
import { rememberSignedIn } from "../../../entities/session/hint";
import { homeFor } from "../../../entities/session/roles";
import { failureMessage, type AuthScreen } from "../model/messages";
import { useAuthForm } from "../model/useAuthForm";
import { rememberReturn, useExternalSignIn } from "../model/useExternalSignIn";

export type AuthScreensProps = {
  readonly screen: AuthScreen;
  readonly stationName: string;
  /** Moves to another address in the app. The screen never touches the address itself. */
  readonly onNavigate: (path: string) => void;
  /** Where to go after signing in, when the person was sent here from a screen. Otherwise the role's home. */
  readonly returnTo?: string | null;
  /** The person came back from an outside provider and was not signed in. */
  readonly externalFailed?: boolean;
  /** The signed token another website handed over. */
  readonly handoffToken?: string | null;
};

/** The plain layout shared by the three screens: the station name (which leads to Home) and no menu (ux-spec 3.6). */
function AuthLayout({ stationName, title, children }: { stationName: string; title: string; children: ReactNode }) {
  return (
    <>
    <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-control focus:border focus:border-line-strong focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold">
      Skip to content
    </a>
    <main id="main" tabIndex={-1} className="flex min-h-dvh min-w-0 items-start justify-center bg-canvas p-4 outline-none tablet:items-center">
      <div className="flex w-full max-w-dialog min-w-0 flex-col gap-4">
        <a href="/" className="inline-flex min-h-touch max-w-full min-w-0 items-center self-start font-display text-title font-semibold break-anywhere text-fg hover:underline">
          {stationName}
        </a>
        <Surface className="flex flex-col gap-4">
          <Heading level={1} size="title">
            {title}
          </Heading>
          {children}
        </Surface>
      </div>
    </main>
    </>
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
    <a href={path} onClick={go} className="inline-flex min-h-touch max-w-full items-center self-center rounded-control px-4 font-semibold break-anywhere text-fg-muted hover:bg-control-hover hover:text-fg motion-press">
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

/**
 * The fields of one form. A required field left empty says so under itself, takes focus, and nothing is sent; a refused
 * answer marks the fields it is about.
 */
function useFields<K extends string>(labels: Readonly<Record<K, string>>) {
  const empty = Object.fromEntries(Object.keys(labels).map((key) => [key, ""])) as Record<K, string>;
  const [values, setValues] = useState(empty);
  const [missing, setMissing] = useState<readonly K[]>([]);
  const inputs = useRef(new Map<K, HTMLInputElement>());
  const field = (key: K, refused: boolean) => ({
    value: values[key],
    error: missing.includes(key) ? labels[key] : undefined,
    ...(refused ? { "aria-invalid": true } : {}),
    ref: (input: HTMLElement | null) => {
      if (input instanceof HTMLInputElement) inputs.current.set(key, input);
    },
    onChange: (event: { target: { value: string } }) => {
      setValues((now) => ({ ...now, [key]: event.target.value }));
      setMissing((now) => now.filter((other) => other !== key));
    },
  });
  const send = (submit: (body: Record<K, string>) => void) => {
    const left = (Object.keys(labels) as K[]).filter((key) => values[key].trim() === "");
    setMissing(left);
    if (left.length === 0) submit(values);
    else inputs.current.get(left[0]!)?.focus();
  };
  return { field, send };
}

type SignInProps = Pick<AuthScreensProps, "onNavigate" | "returnTo" | "externalFailed">;

function SignIn({ onNavigate, returnTo, externalFailed = false }: SignInProps) {
  const external = useExternalSignIn();
  const fields = useFields({ username: "Enter your username.", password: "Enter your password." });
  const form = useAuthForm("/api/auth/sign-in", (outcome) => {
    rememberSignedIn();
    onNavigate(returnTo ?? homeFor(outcome.role));
  });
  const refused = form.failure?.kind === "refused" || form.failure?.kind === "invalid";
  return (
    <>
      {externalFailed && form.failure === null ? <Notice tone="error">Sign-in failed. Try again.</Notice> : null}
      <Form screen="sign-in" onSubmit={() => fields.send(form.submit)} pending={form.pending} failure={form.failure} submitLabel="Sign in" pendingLabel="Signing in">
        <TextField label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required {...fields.field("username", refused)} />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required {...fields.field("password", refused)} />
      </Form>
      {external === null ? null : (
        // A full page load on purpose: the provider is another site.
        <a href="/api/auth/external/start" onClick={() => rememberReturn(returnTo ?? null)} className="inline-flex min-h-touch items-center justify-center rounded-control border border-line-strong px-4 text-center font-semibold break-anywhere text-fg hover:bg-control-hover motion-press">
          Sign in with {external}
        </a>
      )}
      <ScreenLink label="Have a reset code?" path="/sign-in/reset" onNavigate={onNavigate} />
    </>
  );
}

function Reset({ onNavigate }: Pick<AuthScreensProps, "onNavigate">) {
  const fields = useFields({ code: "Enter the reset code.", password: "Enter a new password." });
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
      <Form screen="reset" onSubmit={() => fields.send(form.submit)} pending={form.pending} failure={form.failure} submitLabel="Change password" pendingLabel="Changing password">
        <TextField label="Reset code" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} required {...fields.field("code", form.failure?.kind === "refused")} />
        <TextField label="New password" name="new-password" type="password" autoComplete="new-password" required {...fields.field("password", form.failure?.kind === "invalid")} />
      </Form>
      <ScreenLink label="Back to sign in" path="/sign-in" onNavigate={onNavigate} />
    </>
  );
}

function Setup({ onNavigate }: Pick<AuthScreensProps, "onNavigate">) {
  const fields = useFields({ setupCode: "Enter the setup code.", username: "Enter a username.", password: "Enter a password." });
  const form = useAuthForm("/api/auth/setup", () => {
    rememberSignedIn();
    onNavigate("/admin");
  });
  const invalid = form.failure?.kind === "invalid";
  return (
    <Form screen="setup" onSubmit={() => fields.send(form.submit)} pending={form.pending} failure={form.failure} submitLabel="Create admin" pendingLabel="Creating admin">
      <TextField label="Setup code" name="setup-code" autoComplete="off" autoCapitalize="none" spellCheck={false} required {...fields.field("setupCode", form.failure?.kind === "refused")} />
      <TextField label="Username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required {...fields.field("username", invalid)} />
      <TextField label="Password" name="new-password" type="password" autoComplete="new-password" required {...fields.field("password", invalid)} />
    </Form>
  );
}

/**
 * Arriving from the station owner's other website. The person presses Continue themselves, so a link cannot sign
 * someone in without their noticing.
 */
function HandOff({ onNavigate, returnTo, token }: Pick<AuthScreensProps, "onNavigate" | "returnTo"> & { token: string | null }) {
  const form = useAuthForm("/api/auth/sso", (outcome) => {
    rememberSignedIn();
    onNavigate(returnTo ?? homeFor(outcome.role));
  });
  return (
    <>
      {token === null ? (
        <Notice tone="error">{failureMessage("sso", { kind: "refused" })}</Notice>
      ) : (
        <Form screen="sso" onSubmit={() => form.submit({ token })} pending={form.pending} failure={form.failure} submitLabel="Continue" pendingLabel="Signing in">
          <p className="text-body text-fg-muted">You were sent here to sign in.</p>
        </Form>
      )}
      <ScreenLink label="Sign in with a username instead" path="/sign-in" onNavigate={onNavigate} />
    </>
  );
}

const TITLES: Record<AuthScreen, string> = { "sign-in": "Sign in", reset: "Use a reset code", setup: "Set up your station", sso: "Sign in" };

function Body(props: AuthScreensProps) {
  if (props.screen === "sign-in") return <SignIn {...props} />;
  if (props.screen === "reset") return <Reset {...props} />;
  if (props.screen === "setup") return <Setup {...props} />;
  return <HandOff {...props} token={props.handoffToken ?? null} />;
}

/** The sign-in, reset-code, first-admin and hand-over screens. */
export function AuthScreens(props: AuthScreensProps) {
  return (
    <AuthLayout stationName={props.stationName} title={TITLES[props.screen]}>
      <Body {...props} />
    </AuthLayout>
  );
}
