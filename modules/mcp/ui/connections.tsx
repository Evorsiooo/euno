import { useEffect, useState } from "react";
import { field } from "../../../app/entities/session/json";
import { Button } from "../../../app/shared/ui/button";
import { ConfirmDialog } from "../../../app/shared/ui/dialog";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { SCOPE_LABELS, SCOPES } from "../scopes";
import { ask, text } from "./api";
import { EmptyState, ErrorState } from "../../../app/shared/ui/states";

type Connection = { readonly id: string; readonly app: string; readonly who: string | null; readonly mine: boolean; readonly scopes: readonly string[]; readonly createdAtUtcMs: number };
type List = { readonly address: string; readonly connections: readonly Connection[] };

const isConnection = (value: unknown): value is Connection => typeof field(value, "id") === "string" && typeof field(value, "app") === "string" && Array.isArray(field(value, "scopes"));

function Row({ entry, changed }: { entry: Connection; changed: () => void }) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const rights = SCOPES.filter((scope) => entry.scopes.includes(scope)).map((scope) => SCOPE_LABELS[scope]);
  const when = new Date(entry.createdAtUtcMs).toLocaleDateString(undefined, { dateStyle: "medium" });
  return (
    <li aria-label={entry.app} className="flex min-w-0 flex-col gap-1 border-b border-line py-3">
      <p className="font-semibold break-anywhere text-fg">{entry.app}</p>
      <p className="text-caption break-anywhere text-fg-muted">
        {entry.who === null ? `Connected ${when}` : `Connected ${when} by ${entry.who}`}
      </p>
      <p className="text-caption break-anywhere text-fg-muted">Can: {rights.join(" · ")}</p>
      <Button variant="quiet" className="self-start" onClick={() => setAsking(true)}>
        Disconnect
      </Button>
      {failed ? <p role="status" className="text-caption font-semibold text-fg">That did not work. Try again.</p> : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Disconnect this app?"
        description={`${entry.app} can no longer use the station. It has to ask again.`}
        confirmLabel="Disconnect"
        cancelLabel="Keep"
        onConfirm={() => {
          setFailed(false);
          void ask("disconnect", { id: entry.id }).then((reply) => (reply.status === 200 ? changed() : setFailed(true)));
        }}
      />
    </li>
  );
}

/** The address to give an AI app, and the apps connected now (the Modules page). */
export function Connections() {
  const [list, setList] = useState<List | "loading" | "error">("loading");
  const [round, setRound] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void ask("connections", undefined, controller.signal).then(({ status, body }) => {
      if (controller.signal.aborted) return;
      const connections = field(body, "connections");
      setList(status === 200 && Array.isArray(connections) ? { address: text(body, "address"), connections: connections.filter(isConnection) } : "error");
    });
    return () => controller.abort();
  }, [round]);
  if (list === "loading") return <LoadingRows label="Loading connections" rows={1} />;
  if (list === "error") {
    return (
      <ErrorState compact title="Could not load the connected apps" action={<Button onClick={() => { setList("loading"); setRound((n) => n + 1); }}>Try again</Button>} />
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-fg-muted">In your AI app, add a connector (also called an MCP server) with this address. It works once the module is on.</p>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <code className="min-w-0 break-anywhere text-fg">{list.address}</code>
        <Button onClick={() => void navigator.clipboard.writeText(list.address).then(() => setCopied(true), () => setCopied(false))}>Copy address</Button>
        <span role="status" className="text-caption font-semibold text-fg empty:hidden">{copied ? "Copied." : ""}</span>
      </div>
      {list.connections.length === 0 ? (
        <EmptyState compact title="Nothing is connected." />
      ) : (
        <ul className="flex min-w-0 flex-col">
          {list.connections.map((entry) => (
            <Row key={entry.id} entry={entry} changed={() => setRound((n) => n + 1)} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The same list in the Studio, where a DJ, who has no Admin pages, can take a connection back. It shows nothing
 * until the person has connected an app.
 */
export function MyConnections() {
  const [list, setList] = useState<readonly Connection[]>([]);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void ask("connections", undefined, controller.signal).then(({ status, body }) => {
      const connections = field(body, "connections");
      if (!controller.signal.aborted && status === 200 && Array.isArray(connections)) setList(connections.filter(isConnection).filter((entry) => entry.mine));
    });
    return () => controller.abort();
  }, [round]);
  if (list.length === 0) return <div data-module-empty />;
  return (
    <ul className="flex min-w-0 flex-col">
      {list.map((entry) => (
        <Row key={entry.id} entry={{ ...entry, who: null }} changed={() => setRound((n) => n + 1)} />
      ))}
    </ul>
  );
}
