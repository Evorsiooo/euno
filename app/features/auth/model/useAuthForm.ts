import { useCallback, useEffect, useRef, useState } from "react";
import { useStation } from "../../../entities/station/station";
import { postAuth, type AuthEndpoint, type AuthOutcome } from "./authRequest";

export type AuthFormState = {
  readonly pending: boolean;
  /** The last answer that was not a success. Cleared when the person submits again. */
  readonly failure: Exclude<AuthOutcome, { kind: "ok" }> | null;
  readonly submit: (body: Readonly<Record<string, string>>) => void;
};

/**
 * One auth form's request. A second press while the first is still running does nothing, and leaving the screen
 * cancels the request, so a late answer never changes a screen the person has left.
 */
export function useAuthForm(endpoint: AuthEndpoint, onSuccess: (outcome: Extract<AuthOutcome, { kind: "ok" }>) => void): AuthFormState {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AuthFormState["failure"]>(null);
  const running = useRef<AbortController | null>(null);
  const { requestTimeoutSeconds } = useStation();
  const successRef = useRef(onSuccess);
  successRef.current = onSuccess;

  useEffect(() => () => running.current?.abort(), []);

  const submit = useCallback(
    (body: Readonly<Record<string, string>>) => {
      if (running.current !== null) return;
      const controller = new AbortController();
      running.current = controller;
      setPending(true);
      setFailure(null);
      postAuth(endpoint, body, controller.signal, requestTimeoutSeconds).then(
        (outcome) => {
          // The screen was left while the answer was being read: ignore it completely.
          if (controller.signal.aborted) return;
          running.current = null;
          setPending(false);
          if (outcome.kind === "ok") successRef.current(outcome);
          else setFailure(outcome);
        },
        () => {
          // Cancelled because the screen closed: nothing to show.
          running.current = null;
        },
      );
    },
    [endpoint, requestTimeoutSeconds],
  );

  return { pending, failure, submit };
}
