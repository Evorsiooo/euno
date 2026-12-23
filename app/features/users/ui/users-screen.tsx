import { dateText } from "../../../shared/ui/time";
import { useState } from "react";
import { useSeek, withQuery, type Addressed } from "../../../shared/ui/address";
import { Button } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { Avatar } from "../../../shared/ui/media";
import { Icon } from "../../../shared/ui/icons";
import { ErrorState, EmptyState } from "../../../shared/ui/states";
import { Skeleton } from "../../../shared/ui/loading";
import { isRowClick, PHONE_HIDDEN, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { Tabs } from "../../../shared/ui/tabs";
import { TopBar } from "../../../shared/ui/top-bar";
import type { RoleFilter, UserRow } from "../model/usersApi";
import { useUserList, type UserListState } from "../model/useUsers";
import { CreateUserDialog } from "./create-user-dialog";
import { ManageUserDialog } from "./manage-user-dialog";
import { ROLE_LABEL } from "./roles";

const FILTERS = [
  { id: "all", label: "Everyone" },
  { id: "listener", label: "Listeners" },
  { id: "dj", label: "DJs" },
  { id: "admin", label: "Admins" },
] as const;

/** Who it is: their initial and name. The name opens what can be done with the account, as a press anywhere on the row does. */
function Person({ user, onManage }: { user: UserRow; onManage: (user: UserRow) => void }) {
  const words = (
    <>
      <Avatar small name={user.username} />
      <span className="min-w-0 font-semibold break-anywhere">
        {user.username}
        {user.you ? <span className="font-normal text-fg-muted"> (you)</span> : null}
      </span>
    </>
  );
  const box = "flex min-h-touch w-full min-w-0 items-center gap-3 text-left";
  if (user.you) return <span className={box}>{words}</span>;
  return (
    <button type="button" aria-label={`Manage ${user.username}`} className={box} onClick={() => onManage(user)}>
      {words}
    </button>
  );
}

function Rows({ users, onManage }: { users: readonly UserRow[]; onManage: (user: UserRow) => void }) {
  return (
    <Table label="DJs and users" columns="fixed">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell>Username</TableHeaderCell>
          <TableHeaderCell className="w-24">Role</TableHeaderCell>
          <TableHeaderCell className={cx("w-32", PHONE_HIDDEN)}>Created</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {users.map((user) => (
          <TableRow key={user.username} {...(user.you ? {} : { className: "cursor-pointer", onClick: (e) => isRowClick(e.target) && onManage(user) })}>
            <TableCell>
              <Person user={user} onManage={onManage} />
            </TableCell>
            <TableCell truncate>{ROLE_LABEL[user.role]}</TableCell>
            <TableCell className={cx("text-fg-muted", PHONE_HIDDEN)}>{dateText(user.createdAtUtcMs)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Body({ state, filter, reload, more, onManage }: { state: UserListState; filter: RoleFilter; reload: () => void; more: () => void; onManage: (user: UserRow) => void }) {
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading users" className="flex flex-col gap-2 p-3">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState className="m-3" title="Could not load users" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.users.length === 0) {
    return <EmptyState className="m-3" title={filter === "all" ? "No people yet" : "No people with this role."}>{filter === "all" ? "Use New user to add someone." : "Choose another filter to see everyone."}</EmptyState>;
  }
  return (
    <div className="flex min-w-0 flex-col">
      <Rows users={state.users} onManage={onManage} />
      {state.moreFailed ? <ErrorState title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null ? null : (
        <Button variant="secondary" onClick={more} disabled={state.loadingMore} focusableWhenDisabled className="m-3 self-start">
          {state.loadingMore ? "Loading" : "Show more"}
        </Button>
      )}
    </div>
  );
}

const canFetchMore = (state: UserListState): boolean => state.status === "ready" && state.next !== null && !state.loadingMore && !state.moreFailed;

/** The Admin "DJs and users" screen (ux-spec 5.5): who can do what. */
export function UsersScreen({ search, onNavigate }: Addressed) {
  const query = new URLSearchParams(search);
  const filter = FILTERS.find((item) => item.id === query.get("role"))?.id ?? "all";
  const name = query.get("user");
  const go = (role: string, user: string | null) => onNavigate(withQuery("/admin/users", { role: role === "all" ? null : role, user }), { keepScroll: true });
  const { state, reload, more } = useUserList(filter);
  const [creating, setCreating] = useState(false);
  const [opened, setOpened] = useState<UserRow | null>(null);
  // The row as last loaded. If a change makes it leave the filtered list, the dialog stays open on the row as it was
  // opened, so the person still reads "Role saved." instead of the dialog vanishing.
  const managing = name === null ? null : ((state.status === "ready" ? state.users.find((u) => u.username === name) : undefined) ?? (opened?.username === name ? opened : null));
  useSeek(name !== null && managing === null, canFetchMore(state) ? more : null);
  return (
    <>
      <TopBar
        title="DJs and users"
        tools={
          <div className="min-w-0 basis-full *:w-full tablet:basis-auto">
            <Tabs variant="segmented" label="Filter by role" items={FILTERS} value={filter} onValueChange={(id) => go(id, null)} />
          </div>
        }
        end={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Icon name="plus" />
            New user
          </Button>
        }
      />
      <div className="min-w-0 flex-1 bg-surface">
        <Body state={state} filter={filter} reload={reload} more={more} onManage={(row) => {
          setOpened(row);
          go(filter, row.username);
        }} />
      </div>
      <CreateUserDialog open={creating} onOpenChange={setCreating} onCreated={reload} />
      <ManageUserDialog user={managing} onClose={() => go(filter, null)} onChanged={reload} />
    </>
  );
}
