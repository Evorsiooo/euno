import { useSyncExternalStore } from "react";
import { sessionEnded } from "../../entities/session/hint";
import { ConfirmDialog } from "../../shared/ui/dialog";

/**
 * "Your session has ended" on every Studio and Admin screen (ux-spec 3.6). "Stay here" leaves the page as it is, so
 * typed text can still be copied; "Sign in" goes to the sign-in screen, which brings the person back afterwards.
 */
export function SessionEnded({ onSignIn }: { onSignIn: () => void }) {
  const ended = useSyncExternalStore(sessionEnded.subscribe, sessionEnded.get, sessionEnded.get);
  return (
    <ConfirmDialog
      open={ended}
      onOpenChange={(open) => !open && sessionEnded.dismiss()}
      title="Your session has ended"
      description="Sign in again to carry on. Anything you have not saved is still on this page."
      confirmLabel="Sign in"
      cancelLabel="Stay here"
      onConfirm={onSignIn}
      tone="primary"
    />
  );
}
