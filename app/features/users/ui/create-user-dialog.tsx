import { useState, type FormEvent } from "react";
import { useAccountRules } from "../../../entities/session/rules";
import type { UserRole } from "../../../entities/session/roles";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { SelectField } from "../../../shared/ui/select";
import { createMessage } from "../model/messages";
import { useUserAction } from "../model/useUsers";
import { ROLE_OPTIONS } from "./roles";

function Form({ onCreated }: { onCreated: () => void }) {
  const rules = useAccountRules();
  const action = useUserAction();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("listener");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run("POST", "/api/admin/users", { username, password, role }).then((result) => {
      if (result?.kind === "ok") onCreated();
    });
  };

  if (action.outcome?.kind === "ok") {
    return <Notice tone="synced">User created. They can sign in with the username and password you chose.</Notice>;
  }
  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4">
      <TextField
        label="Username"
        name="new-username"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        hint={rules === null ? undefined : `${rules.usernameMinLength} to ${rules.usernameMaxLength} characters: letters, numbers, dots, dashes and underscores.`}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <TextField
        label="Password"
        name="new-user-password"
        type="password"
        autoComplete="new-password"
        required
        hint={rules === null ? undefined : `At least ${rules.passwordMinLength} characters.`}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <SelectField label="Role" name="role" options={ROLE_OPTIONS} value={role} onChange={(e) => setRole(e.target.value as UserRole)} />
      {action.outcome === null ? null : <Notice tone="error">{createMessage(action.outcome, rules)}</Notice>}
      <Button type="submit" variant="primary" disabled={action.pending} focusableWhenDisabled>
        {action.pending ? "Creating user" : "Create user"}
      </Button>
    </form>
  );
}

/** "New user" (ux-spec 5.5). The form is rebuilt each time the dialog opens, so nothing typed is kept. */
export function CreateUserDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New user" closeLabel="Close">
      <Form onCreated={onCreated} />
    </Dialog>
  );
}
