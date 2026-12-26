import { useEffect, useState } from "react";
import { field } from "../../../app/entities/session/json";
import { Button } from "../../../app/shared/ui/button";
import { Heading } from "../../../app/shared/ui/heading";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { Checkbox } from "../../../app/shared/ui/toggle";
import { SCOPE_LABELS, SCOPES } from "../scopes";
import { ask, text } from "./api";

/** The parts of the app's address that are passed on to the server. */
const ASKED = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "scope", "state", "resource"];

type Scope = (typeof SCOPES)[number];
type State = "loading" | "refused" | "staff" | { readonly app: string; readonly returnsTo: string; readonly scopes: readonly Scope[] };

function stateOf(status: number, body: unknown): State {
  if (status === 403) return "staff";
  const scopes = field(body, "scopes");
  if (status !== 200 || !Array.isArray(scopes)) return "refused";
  return { app: text(body, "app"), returnsTo: text(body, "returnsTo"), scopes: SCOPES.filter((scope) => scopes.includes(scope)) };
}

const Title = () => (
  <Heading level={1} size="title">
    Connect an app
  </Heading>
);

/** Allow or Cancel, with each right the app asks for. */
export function Allow({ query }: { query: URLSearchParams }) {
  const [request] = useState(() => Object.fromEntries(ASKED.flatMap((name) => (query.has(name) ? [[name, query.get(name)!]] : []))));
  const [state, setState] = useState<State>("loading");
  // Managing people and settings is left for the person to tick.
  const [left, setLeft] = useState<ReadonlySet<Scope>>(() => new Set<Scope>(["admin:danger"]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void ask(`request?${new URLSearchParams(request).toString()}`, undefined, controller.signal).then(({ status, body }) => {
      if (!controller.signal.aborted) setState(stateOf(status, body));
    });
    return () => controller.abort();
  }, [request]);
  if (state === "loading") return <LoadingRows label="Loading" rows={1} />;
  if (typeof state === "string") {
    return (
      <>
        <Title />
        <p className="text-fg">{state === "staff" ? "Only DJs and admins can connect apps." : "This request cannot be used. Go back to the app and try again."}</p>
      </>
    );
  }
  const chosen = state.scopes.filter((scope) => !left.has(scope));
  const answer = (allow: boolean) => {
    setBusy(true);
    setError(false);
    void ask("answer", { request, allow, scopes: chosen }).then(({ status, body }) => {
      const redirect = text(body, "redirect");
      if (status === 200 && redirect !== "") return window.location.assign(redirect);
      setError(true);
      setBusy(false);
    });
  };
  return (
    <>
      <Title />
      <p className="break-anywhere text-fg">
        <strong>{state.app}</strong> wants to use this station in your name. Afterwards you go back to <strong>{state.returnsTo}</strong>. Only allow it if you started this yourself.
      </p>
      <fieldset className="flex min-w-0 flex-col">
        <legend className="text-label font-semibold text-fg">It may</legend>
        {state.scopes.map((scope) => (
          <Checkbox key={scope} label={SCOPE_LABELS[scope]} checked={!left.has(scope)} onCheckedChange={(on) => setLeft(new Set(on ? [...left].filter((other) => other !== scope) : [...left, scope]))} />
        ))}
      </fieldset>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button variant="primary" disabled={busy || chosen.length === 0} onClick={() => answer(true)}>
          Allow
        </Button>
        <Button disabled={busy} onClick={() => answer(false)}>
          Cancel
        </Button>
      </div>
      {error ? <p role="status" className="font-semibold text-fg">That did not work. Go back to the app and try again.</p> : null}
    </>
  );
}
