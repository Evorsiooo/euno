/**
 * The Modules page with each module's settings form and own admin part. A widget, so the three features
 * behind it do not know each other.
 */
import { useCallback, useEffect, useState } from "react";
import { CLIENT_MODULES } from "../../../modules/client";
import { GroupForm } from "../../features/advanced-settings/ui/group-form";
import { useUploadQueue } from "../../features/library-upload/model/useUploadQueue";
import { ModulesScreen } from "../../features/modules-page/ui/modules-screen";
import { parseFields } from "../../entities/settings/fields";
import type { Described } from "../../entities/settings/useDescribed";
import { send } from "../../entities/http/send";
import { field } from "../../entities/session/json";
import { Button } from "../../shared/ui/button";
import { LoadingRows } from "../../shared/ui/loading";
import { ErrorState } from "../../shared/ui/states";
import { ModuleSlot } from "../module-slot";
import { usesOf } from "./uses";

type Load = "loading" | "error" | "none" | Described;

const ADDS_MUSIC = new Set(CLIENT_MODULES.filter(({ manifest }) => manifest.needs.includes("library.add")).map(({ manifest }) => manifest.id));

/** A module's part that brings music in, handed the Library's own way of adding it. */
function AddingPart({ id }: { id: string }) {
  const { addOne } = useUploadQueue(() => {});
  return <ModuleSlot id="admin.tab" only={id} addTrack={addOne} />;
}

const HAS_PART = new Set(CLIENT_MODULES.filter(({ manifest }) => manifest.uiSlots.some((slot) => slot.slotId === "admin.tab")).map(({ manifest }) => manifest.id));

// Designs are picked under Appearance, so they have no switch here.
const LISTED = CLIENT_MODULES.filter(({ manifest }) => !manifest.uiSlots.some((slot) => slot.slotId === "public.design")).map(({ manifest }) => ({ id: manifest.id, name: manifest.displayName, description: manifest.description, requires: manifest.requires, uses: usesOf(manifest) })).sort((a, b) => a.name.localeCompare(b.name));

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
        setLoad(form === undefined ? "error" : { key: `module-${id}`, fields: parseFields(field(form, "fields")), defaults: field(form, "defaults"), presets: [] });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  if (load === "loading") return <LoadingRows label="Loading modules" rows={1} />;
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

/** The module's own part asks the module's routes, which answer nothing while it is off. Its settings can be set first. */
function Part({ id, on, onSettingsChanged }: { id: string; on: boolean; onSettingsChanged: () => void }) {
  if (!HAS_PART.has(id)) return null;
  if (!on) return <p className="text-fg-muted">Turn the module on and save first.</p>;
  return ADDS_MUSIC.has(id) ? <AddingPart id={id} /> : <ModuleSlot id="admin.tab" only={id} onSettingsChanged={onSettingsChanged} />;
}

function Details({ id, on }: { id: string; on: boolean }) {
  const [saved, setSaved] = useState(0);
  return (
    <>
      <ModuleSettings key={saved} id={id} />
      <Part id={id} on={on} onSettingsChanged={() => setSaved((n) => n + 1)} />
    </>
  );
}

const details = (id: string, on: boolean) => <Details key={id} id={id} on={on} />;

export function ModulesPage() {
  return <ModulesScreen modules={LISTED} details={details} />;
}
