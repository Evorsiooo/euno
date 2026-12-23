import { dateTimeText } from "../../../shared/ui/time";
import { useState } from "react";
import type { UserRole } from "../../../entities/session/roles";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Notice } from "../../../shared/ui/notice";
import { SelectField } from "../../../shared/ui/select";
import { changeMessage } from "../model/messages";
import { resetCodeFromAnswer, type UserRow } from "../model/usersApi";
import { useUserAction } from "../model/useUsers";
import { ROLE_OPTIONS } from "./roles";

function RoleSection({ user, onChanged }: { user: UserRow; onChanged: () => void }) {
  const action = useUserAction();
  const [role, setRole] = useState<UserRole>(user.role);
  // The role as last saved here, so the button is right even when the row has left a filtered list.
  const [saved, setSaved] = useState<UserRole>(user.role);
  const save = () => {
    void action.run("POST", "/api/admin/users/role", { username: user.username, role }).then((result) => {
      if (result?.kind !== "ok") return;
      setSaved(role);
      onChanged();
    });
  };
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SelectField label="Role" name="role" options={ROLE_OPTIONS} value={role} onChange={(e) => setRole(e.target.value as UserRole)} />
      {action.outcome === null ? null : action.outcome.kind === "ok" ? <Notice tone="synced">Role saved.</Notice> : <Notice tone="error">{changeMessage(action.outcome)}</Notice>}
      <Button variant="secondary" onClick={save} disabled={action.pending || role === saved} focusableWhenDisabled className="self-start">
        {action.pending ? "Saving role" : "Save role"}
      </Button>
    </section>
  );
}

function ResetSection({ user }: { user: UserRow }) {
  const action = useUserAction();
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const issued = action.outcome?.kind === "ok" ? resetCodeFromAnswer(action.outcome.body) : null;
  const copy = (code: string) => {
    setCopyFailed(false);
    // The clipboard is missing outside secure pages and some in-app browsers, and then the call throws at once.
    new Promise<void>((resolve, reject) => {
      navigator.clipboard.writeText(code).then(resolve, reject);
    }).then(
      () => setCopied(true),
      () => setCopyFailed(true),
    );
  };
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <p className="text-caption font-semibold text-fg">Reset code</p>
      {issued === null ? (
        <>
          <p className="text-body text-fg-muted">Use this when someone is locked out. You read the code to them; it is never sent anywhere.</p>
          {action.outcome === null || action.outcome.kind === "ok" ? null : <Notice tone="error">{changeMessage(action.outcome)}</Notice>}
          <Button variant="secondary" onClick={() => void action.run("POST", "/api/admin/accounts/reset-code", { username: user.username })} disabled={action.pending} focusableWhenDisabled className="self-start">
            {action.pending ? "Issuing code" : "Issue reset code"}
          </Button>
        </>
      ) : (
        <>
          <p className="min-w-0 rounded-control bg-surface-muted p-3 font-mono text-heading break-anywhere text-fg select-all">{issued.code}</p>
          <p className="text-body text-fg-muted">This code is shown once. It works one time and expires at {dateTimeText(issued.expiresAtUtcMs)}.</p>
          {copied ? <Notice tone="synced">Code copied.</Notice> : null}
          {copyFailed ? <Notice tone="warn">Could not copy. Select the code and copy it by hand.</Notice> : null}
          <Button variant="secondary" onClick={() => copy(issued.code)} className="self-start">
            Copy code
          </Button>
        </>
      )}
    </section>
  );
}

function DeleteSection({ user, onDeleted }: { user: UserRow; onDeleted: () => void }) {
  const action = useUserAction();
  const [confirming, setConfirming] = useState(false);
  const remove = () => {
    void action.run("POST", "/api/admin/users/delete", { username: user.username }).then((result) => {
      if (result?.kind === "ok") onDeleted();
    });
  };
  const failure = action.outcome === null || action.outcome.kind === "ok" ? null : changeMessage(action.outcome);
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <p className="text-caption font-semibold text-fg">Delete account</p>
      {confirming ? (
        <>
          <p className="min-w-0 text-body break-anywhere text-fg">Delete {user.username}? Their account is removed and they are signed out at once. This cannot be undone.</p>
          {failure === null ? null : <Notice tone="error">{failure}</Notice>}
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" autoFocus onClick={() => setConfirming(false)}>
              Keep account
            </Button>
            <Button variant="danger" onClick={remove} disabled={action.pending} focusableWhenDisabled>
              {action.pending ? "Deleting account" : "Delete account"}
            </Button>
          </div>
        </>
      ) : (
        <Button variant="danger" onClick={() => setConfirming(true)} className="self-start">
          Delete account
        </Button>
      )}
    </section>
  );
}

/** One dialog for one person: change the role, issue a reset code, delete the account (ux-spec 5.5). */
export function ManageUserDialog({ user, onClose, onChanged }: { user: UserRow | null; onClose: () => void; onChanged: () => void }) {
  return (
    <Dialog open={user !== null} onOpenChange={(open) => !open && onClose()} title={user === null ? "Manage user" : `Manage ${user.username}`} closeLabel="Close">
      {user === null ? null : (
        <div key={user.username} className="flex min-w-0 flex-col gap-6">
          <RoleSection user={user} onChanged={onChanged} />
          <ResetSection user={user} />
          <DeleteSection
            user={user}
            onDeleted={() => {
              onChanged();
              onClose();
            }}
          />
        </div>
      )}
    </Dialog>
  );
}
