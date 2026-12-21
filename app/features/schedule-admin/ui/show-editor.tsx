import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Notice } from "../../../shared/ui/notice";
import { bodyOf, failureText, formOf, formProblem, newForm, notFilled, type Choice, type Person, type Show, type ShowForm } from "../model/scheduleApi";
import { useChange } from "../model/useSchedule";
import { DeleteShow, type DeleteScope } from "./delete-show";
import { LeaveQuestion } from "./leave-question";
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

/** The show form in the side panel (ux-spec 5.4). A failed save keeps what was typed. */
export function ShowEditor({ target, timeZone, people, playlists, onDone }: Props) {
  const { show, date, time } = target;
  const [saved] = useState<ShowForm>(() => (show === null ? newForm(date, time) : formOf(show)));
  const [form, setForm] = useState<ShowForm>(saved);
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const { pending, run } = useChange();
  const formId = useId();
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

  // Closing with unsaved changes asks first, in the panel's foot.
  const close = () => (dirty ? setLeaving(true) : onDone(null));
  const footer = leaving ? (
    <LeaveQuestion onStay={() => setLeaving(false)} onLeave={() => onDone(null)} />
  ) : (
    <>
      {message === null ? null : <Notice tone="error" className="basis-full">{message}</Notice>}
      {show === null ? null : <DeleteShow title={show.title} repeats={show.repeat !== "none"} date={date} onDelete={remove} />}
      <Button type="submit" form={formId} variant="primary" disabled={pending} focusableWhenDisabled className="ml-auto">
        {pending ? "Saving" : "Save show"}
      </Button>
    </>
  );

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : close())} title={show === null ? "New show" : show.title} closeLabel="Close" footer={footer}>
      <form id={formId} onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4" aria-label="Show details">
        {show !== null && show.repeat !== "none" ? <p className="text-caption break-anywhere text-fg-muted">Changes apply to every airing of this show.</p> : null}
        <AboutFields form={form} problem={problem} people={choicesFor(show, people)} playlists={playlists} onChange={set} />
        <TimeFields form={form} problem={problem} timeZone={timeZone} onChange={set} />
        {warning === null ? null : <Notice tone="warn">{warning}</Notice>}
      </form>
    </Dialog>
  );
}
