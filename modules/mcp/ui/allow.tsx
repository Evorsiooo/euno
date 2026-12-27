import { useEffect, useState } from "react";
import { Button } from "../../../app/shared/ui/button";
import { Heading } from "../../../app/shared/ui/heading";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { ask, text } from "./api";

/** The parts of the app's address that are passed on to the server. */
const ASKED = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "resource"];

type State = "loading" | "refused" | "staff" | { readonly app: string; readonly returnsTo: string };

function stateOf(status: number, body: unknown): State {
  if (status === 403) return "staff";
  const app = text(body, "app");
  if (status !== 200 || app === "") return "refused";
  return { app, returnsTo: text(body, "returnsTo") };
}

const Title = () => (
  <Heading level={1} size="title">
    Connect an app
  </Heading>
);

/** Allow or Cancel. The app gets what the account may do; which actions run is approved in the AI app. */
export function Allow({ query }: { query: URLSearchParams }) {
  const [request] = useState(() => Object.fromEntries(ASKED.flatMap((name) => (query.has(name) ? [[name, query.get(name)!]] : []))));
  const [state, setState] = useState<State>("loading");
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
        <p className="text-fg">{state === "staff" ? "Listener accounts cannot connect apps." : "This request cannot be used. Go back to the app and try again."}</p>
      </>
    );
  }
  const answer = (allow: boolean) => {
    setBusy(true);
    setError(false);
    void ask("answer", { request, allow }).then(({ status, body }) => {
      const redirect = text(body, "redirect");
      if (status === 200 && redirect !== "") return window.location.assign(redirect);
      setError(true);
      setBusy(false);
    });
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Title />
      <p className="break-anywhere text-fg">
        <strong>{state.app}</strong> wants to use this station in your name. Afterwards you go back to <strong>{state.returnsTo}</strong>. Only allow it if you started this yourself.
      </p>
      <p className="text-fg-muted">It can do what your account can do, except changes that protect sign-in, security and backups. Your AI app decides which actions it asks you about first.</p>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => answer(true)}>
          Allow
        </Button>
        <Button disabled={busy} onClick={() => answer(false)}>
          Cancel
        </Button>
      </div>
      {error ? <p role="status" className="font-semibold text-fg">That did not work. Go back to the app and try again.</p> : null}
    </div>
  );
}
