import { useState } from "react";
import { useSeek, withQuery, type Addressed } from "../../../shared/ui/address";
import { Button, IconButton } from "../../../shared/ui/button";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { LeaveQuestion } from "../../../shared/ui/leave-question";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { dateTimeText } from "../../../shared/ui/time";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { useUnsavedForm } from "../../../shared/ui/unsaved";
import { useReplayList, type ReplayEdit, type ReplayLimits, type ReplayRow } from "../model/replays";
import { ShowMore } from "../../../shared/ui/show-more";

const nameOf = (replay: ReplayRow): string => (replay.title === "" ? "Untitled show" : replay.title);

function facts(replay: ReplayRow): string {
  const minutes = replay.endedAtUtcMs === null ? null : Math.max(1, Math.round((replay.endedAtUtcMs - replay.startedAtUtcMs) / 60_000));
  const state = minutes === null ? "On air" : replay.published ? "Published" : "Draft";
  return [dateTimeText(replay.startedAtUtcMs), ...(minutes === null ? [] : [`${minutes} min`]), replay.hostName, state].filter((part) => part !== "").join(" · ");
}

/** Title, description and jumping, in the side panel. The typed text stays when saving fails, and closing asks first. */
function EditReplay({ replay, limits, save, open, setOpen }: { replay: ReplayRow; limits: ReplayLimits; save: (edit: ReplayEdit) => Promise<boolean>; open: boolean; setOpen: (open: boolean) => void }) {
  const [draft, setDraft] = useState({ title: replay.title, description: replay.description, allowJumping: replay.allowJumping });
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const change = (part: Partial<typeof draft>) => setDraft((held) => ({ ...held, ...part }));
  const dirty = open && (draft.title !== replay.title || draft.description !== replay.description || draft.allowJumping !== replay.allowJumping);
  useUnsavedForm(dirty);
  const close = () => {
    setLeaving(false);
    setFailed(false);
    setOpen(false);
  };
  const submit = async () => {
    const saved = await save(draft);
    setFailed(!saved);
    if (saved) setOpen(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) return dirty ? setLeaving(true) : close();
        setDraft({ title: replay.title, description: replay.description, allowJumping: replay.allowJumping });
        setFailed(false);
        setOpen(true);
      }}
      trigger={<Button aria-label={`Edit ${nameOf(replay)}`}>Edit</Button>}
      title="Edit replay"
      closeLabel="Close"
      footer={
        leaving ? (
          <LeaveQuestion onStay={() => setLeaving(false)} onLeave={close} />
        ) : (
          <Button variant="primary" onClick={() => void submit()}>
            Save changes
          </Button>
        )
      }
    >
      {failed ? <Notice tone="error">Could not save. Try again.</Notice> : null}
      <TextField label="Title" name="title" value={draft.title} onChange={(event) => change({ title: event.target.value })} autoComplete="off" maxLength={limits.title} />
      <TextField label="Description" name="description" lines={6} maxLength={limits.description} value={draft.description} onChange={(event) => change({ description: event.target.value })} autoComplete="off" />
      <Switch label="Listeners can jump between tracks" checked={draft.allowJumping} onCheckedChange={(allowJumping) => change({ allowJumping })} />
    </Dialog>
  );
}

function Row({ replay, limits, edit, remove, open, setOpen }: { replay: ReplayRow; limits: ReplayLimits; edit: (change: ReplayEdit) => Promise<boolean>; remove: () => void; open: boolean; setOpen: (open: boolean) => void }) {
  const running = replay.endedAtUtcMs === null;
  const name = nameOf(replay);
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-3 p-3">
        <div className="flex min-w-0 flex-1 basis-48 flex-col">
          <span className="font-semibold break-anywhere">{name}</span>
          <span className="text-caption break-anywhere text-fg-muted tabular-nums">{facts(replay)}</span>
        </div>
        {running ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={replay.published ? "secondary" : "strong"} aria-label={`${replay.published ? "Unpublish" : "Publish"} ${name}`} onClick={() => void edit({ published: !replay.published })}>
              {replay.published ? "Unpublish" : "Publish"}
            </Button>
            <EditReplay replay={replay} limits={limits} save={edit} open={open} setOpen={setOpen} />
            <ConfirmDialog
              trigger={<IconButton icon="trash" label={`Delete ${name}`} />}
              title={`Delete '${name}'?`}
              description="This cannot be undone."
              confirmLabel="Delete"
              cancelLabel="Keep it"
              onConfirm={remove}
            />
          </div>
        )}
    </li>
  );
}

/** A replay named in the address may be among the older ones. */
function useSeekReplay(asked: string | null, { page, loadingOlder, olderFailed, older }: ReturnType<typeof useReplayList>): void {
  const missing = asked !== null && page !== null && !page.replays.some((replay) => replay.id === asked);
  useSeek(missing, page?.next != null && !loadingOlder && !olderFailed ? older : null);
}

/** The recordings of live shows, newest first, each with its own actions. */
export function PastShows({ path, search, onNavigate }: Addressed & { path: string }) {
  const asked = new URLSearchParams(search).get("replay");
  const list = useReplayList();
  const { page } = list;
  useSeekReplay(asked, list);
  return (
    <>
      {list.refused ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      {list.failed ? (
        <ErrorState title="Could not load replays" action={<Button onClick={list.retry}>Try again</Button>}>
          Check your connection and try again.
        </ErrorState>
      ) : page === null ? (
        <div role="status" aria-label="Loading replays">
          <Skeleton className="h-16" />
        </div>
      ) : page.replays.length === 0 ? (
        <EmptyState title="No replays yet.">Live broadcasts are recorded here.</EmptyState>
      ) : (
        <section aria-label="Past shows" className="flex min-w-0 flex-col gap-2">
          <h2 className="flex items-baseline gap-2 text-body font-semibold">
            Past shows
            <span className="text-caption font-normal text-fg-muted tabular-nums">{page.next === null ? page.replays.length : `${page.replays.length}+`}</span>
          </h2>
          <ul aria-label="Replays" className="flex min-w-0 flex-col divide-y divide-line rounded-surface border border-line bg-surface">
            {page.replays.map((replay) => (
              <Row
                key={replay.id}
                replay={replay}
                limits={page.limits}
                edit={(change) => list.edit(replay.id, change)}
                remove={() => void list.remove(replay.id)}
                open={asked === replay.id}
                // The panel asks about its own unsaved text before it closes, so closing is not asked about twice.
                setOpen={(open) => onNavigate(withQuery(path, { replay: open ? replay.id : null }), { keepScroll: true, force: !open })}
              />
            ))}
          </ul>
        </section>
      )}
      {page === null || page.next === null ? null : (
        <div className="flex flex-col items-start gap-2">
          {list.olderFailed ? <ErrorState compact title="Could not load older replays.">Try again in a moment.</ErrorState> : null}
          <ShowMore busy={list.loadingOlder} onClick={list.older} className="self-start" />
        </div>
      )}
    </>
  );
}

/** The Studio's Replays page: publish, edit or remove the recordings of live shows. */
export function ReplaysScreen(address: Addressed) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <TopBar title="Replays" />
      <div className="mx-auto flex w-full max-w-180 min-w-0 flex-col gap-3 px-3 py-6 tablet:px-6">
        <PastShows path="/studio/replays" {...address} />
      </div>
    </div>
  );
}
