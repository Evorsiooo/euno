import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { useAccountRules } from "../../../entities/session/rules";
import { changePasswordMessage, useChangePassword } from "../model/changePassword";

function Form() {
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
    <form onSubmit={handle} noValidate className="flex min-w-0 flex-col gap-4">
      <TextField label="Current password" name="current-password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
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
      <Button type="submit" variant="primary" disabled={pending} focusableWhenDisabled>
        {pending ? "Changing password" : "Change password"}
      </Button>
    </form>
  );
}

/** "Change password" from the account menu (ux-spec 3.6). The form is rebuilt each time the dialog opens, so nothing typed is kept. */
export function ChangePasswordDialog() {
  return (
    <Dialog trigger={<Button variant="quiet" className="justify-start border border-transparent px-3! font-medium">Change password</Button>} title="Change password" closeLabel="Close">
      <Form />
    </Dialog>
  );
}
