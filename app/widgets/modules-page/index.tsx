/**
 * The Modules page with each module's settings form and own admin part. A widget, so the three features
 * behind it do not know each other.
 */
import { useCallback, useEffect, useState } from "react";
import { CLIENT_MODULES } from "../../../modules/client";
import { GroupForm } from "../../features/advanced-settings/ui/group-form";
import { ModulesScreen } from "../../features/modules-page/ui/modules-screen";
import { parseFields } from "../../entities/settings/fields";
import type { Described } from "../../entities/settings/useDescribed";
import { send } from "../../entities/http/send";
import { field } from "../../entities/session/json";
import { Button } from "../../shared/ui/button";
import { Skeleton } from "../../shared/ui/loading";
import { ErrorState } from "../../shared/ui/states";
import { ModuleSlot } from "../module-slot";

type Load = "loading" | "error" | "none" | Described;

const LISTED = CLIENT_MODULES.map(({ manifest }) => ({ id: manifest.id, name: manifest.displayName, description: manifest.description, requires: manifest.requires }));

/** The form of one module's settings. A module with none has no such route, which is not an error. */
function ModuleSettings({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad("loading");
    send("GET", `/api/admin/settings/module-${id}`, undefined, controller.signal)
      .then((reply) => {
        if (reply?.status === 404) return setLoad("none");
        const form = reply?.status === 200 ? field(reply.body, "form") : undefined;
        setLoad(form === undefined ? "error" : { key: `module-${id}`, fields: parseFields(field(form, "fields")), defaults: field(form, "defaults") });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  if (load === "loading") return <Skeleton className="h-touch w-full" />;
  if (load === "error") {
    return (
      <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  const name = LISTED.find((module) => module.id === id)?.name ?? "Module";
  return load === "none" ? null : <GroupForm group={load} title={`${name} settings`} />;
}

function Details({ id }: { id: string }) {
  const [saved, setSaved] = useState(0);
  return (
    <>
      <ModuleSettings key={saved} id={id} />
      <ModuleSlot id="admin.tab" only={id} onSettingsChanged={() => setSaved((n) => n + 1)} />
    </>
  );
}

const details = (id: string) => <Details key={id} id={id} />;

export function ModulesPage() {
  return <ModulesScreen modules={LISTED} details={details} />;
}
