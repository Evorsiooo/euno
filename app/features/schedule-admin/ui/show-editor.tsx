import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Notice } from "../../../shared/ui/notice";
import { TopBar } from "../../../shared/ui/top-bar";
import { bodyOf, failureText, formOf, formProblem, newForm, notFilled, type Choice, type Person, type Show, type ShowForm } from "../model/scheduleApi";
import { useChange } from "../model/useSchedule";
import { DeleteShow, type DeleteScope } from "./delete-show";
import { AboutFields, TimeFields, type SetField } from "./show-fields";

/** What the editor was opened for: a new show on a date, or an airing of a saved one. */
export type Target = { readonly show: Show | null; readonly date: string; readonly time?: string };

type Props = {
  readonly target: Target;
  readonly timeZone: string;
  readonly people: readonly Person[];
  readonly playlists: readonly Choice[];
  readonly onDone: (message: string | null) => void;
};

/** Hosts already on the show stay listed even when their role changed, so they can be taken off. */
function choicesFor(show: Show | null, people: readonly Person[]): readonly Person[] {
  const missing = (show?.djs ?? []).filter((dj) => people.every((p) => p.id !== dj.id));
  return [...people, ...missing];
}

function useLeaveGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return undefined;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
}

/** The show form (ux-spec 5.4). A failed save keeps what was typed. */
export function ShowEditor({ target, timeZone, people, playlists, onDone }: Props) {
  const { show, date, time } = target;
  const [saved] = useState<ShowForm>(() => (show === null ? newForm(date, time) : formOf(show)));
  const [form, setForm] = useState<ShowForm>(saved);
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const { pending, run } = useChange();
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const problem = tried ? formProblem(form) : null;
  useLeaveGuard(dirty);
  const warning = notFilled(form.playlistId, Number(form.length), playlists);

  const set: SetField = (key, value) => setForm((now) => ({ ...now, [key]: value }));
  const change = (path: string, body: unknown, done: string) => {
    setMessage(null);
    void run(path, body).then((result) => {
      if (result === null) return;
      if (result.failure === null) onDone(done);
      else setMessage(failureText(result.failure, timeZone));
    });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (formProblem(form) === null) change("/api/admin/schedule/save", bodyOf(form, show?.id ?? null), "Saved.");
  };
  const remove = (scope: DeleteScope) => show !== null && change("/api/admin/schedule/delete", { id: show.id, scope, ...(scope === "all" ? {} : { date }) }, "Removed.");

  return (
    <>
      <TopBar
        title={show === null ? "New show" : show.title}
        end={
          <Button variant="secondary" onClick={() => (dirty ? setLeaving(true) : onDone(null))}>
            Back to schedule
          </Button>
        }
      />
      <div className="min-w-0 p-4 tablet:p-6">
        <Dialog open={leaving} onOpenChange={setLeaving} title="Leave without saving?" description="Your changes to this show are not saved." closeLabel="Keep editing">
          <Button variant="danger" onClick={() => onDone(null)} className="self-start">
            Leave without saving
          </Button>
        </Dialog>
        <form onSubmit={submit} noValidate className="flex max-w-dialog min-w-0 flex-col gap-4" aria-label="Show details">
          {show !== null && show.repeat !== "none" ? <p className="text-caption break-anywhere text-fg-muted">Changes apply to every airing of this show.</p> : null}
          <AboutFields form={form} problem={problem} people={choicesFor(show, people)} playlists={playlists} onChange={set} />
          <TimeFields form={form} problem={problem} timeZone={timeZone} onChange={set} />
          {warning === null ? null : <Notice tone="warn">{warning}</Notice>}
          {message === null ? null : <Notice tone="error">{message}</Notice>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary" disabled={pending} focusableWhenDisabled>
              {pending ? "Saving" : "Save show"}
            </Button>
            {show === null ? null : <DeleteShow title={show.title} repeats={show.repeat !== "none"} date={date} onDelete={remove} />}
          </div>
        </form>
      </div>
    </>
  );
}
