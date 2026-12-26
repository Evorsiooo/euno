import { useState, type FormEvent, type ReactNode } from "react";
import { useGroup } from "../../../entities/settings/useGroup";
import { field } from "../../../entities/session/json";
import { Button } from "../../../shared/ui/button";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { Fold } from "../../../shared/ui/fold";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { EmptyState } from "../../../shared/ui/states";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { switchModule, type ListedModule } from "../model/switching";
import { AddModule } from "./add-module";

function parse(settings: unknown): readonly string[] | null {
  const enabled = field(settings, "enabled");
  return Array.isArray(enabled) ? enabled.filter((id): id is string => typeof id === "string") : null;
}

/** `on` is the saved switch: a module answers nothing until it is saved as on. */
type Details = (id: string, on: boolean) => ReactNode;

function ModuleRow({ module, modules, on, savedOn, onChange, details }: { module: ListedModule; modules: readonly ListedModule[]; on: boolean; savedOn: boolean; onChange: (on: boolean) => void; details: Details }) {
  const [opened, setOpened] = useState(false);
  const needs = modules.filter((other) => module.requires.includes(other.id)).map((other) => other.name);
  return (
    <li className="section-block flex min-w-0 flex-col gap-1 border-b border-line py-4">
      <div className="section-head">
        <Switch label={module.name} className="text-title font-semibold" checked={on} onCheckedChange={onChange} />
      </div>
      <p className="break-anywhere text-fg-muted">
        {module.description}
        {needs.length === 0 ? "" : ` Also turns on ${needs.join(" and ")}.`}
      </p>
      {module.uses === undefined ? null : <p className="text-caption break-anywhere text-fg-muted">{module.uses}</p>}
      <Fold title={`${module.name} settings`} onToggle={(open) => { if (open) setOpened(true); }}>
        {opened ? details(module.id, savedOn) : null}
      </Fold>
    </li>
  );
}

function Form({ initial, modules, saver, details }: { initial: readonly string[]; modules: readonly ListedModule[]; saver: ReturnType<typeof useGroup<readonly string[]>>; details: Details }) {
  const saved = useBaseline(initial, saver.result);
  const [draft, setDraft] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    saved.sending(draft);
    saver.save({ enabled: draft });
  };
  const change = (id: string, on: boolean) => {
    saver.clearResult();
    setDraft((current) => switchModule(modules, current, id, on));
  };
  return (
    <div className="flex max-w-180 min-w-0 flex-col">
      {/* Each module's own settings are a form of their own, so this one holds only its Save bar. */}
      <ul className="flex min-w-0 flex-col">
        {modules.map((module) => (
          <ModuleRow key={module.id} module={module} modules={modules} on={draft.includes(module.id)} savedOn={saved.baseline.includes(module.id)} onChange={(on) => change(module.id, on)} details={details} />
        ))}
      </ul>
      {/* Every module starts switched off; the reset is saved like any other change. */}
      <Button className="mt-3 self-start" disabled={draft.length === 0 || saver.saving} focusableWhenDisabled onClick={() => { saver.clearResult(); setDraft([]); }}>
        Reset modules to defaults
      </Button>
      <form onSubmit={submit} aria-label="Modules">
        <SaveBar
          result={saver.result}
          dirty={saved.dirty(draft)}
          saving={saver.saving}
          onDiscard={() => {
            saver.clearResult();
            setDraft(saved.baseline);
          }}
        />
      </form>
    </div>
  );
}

function List({ modules, details }: { modules: readonly ListedModule[]; details: Details }) {
  const saver = useGroup("modules", parse);
  return (
    <SettingsPage title="Modules" load={saver.load} reload={saver.reload}>
      {(enabled) => (
        <>
          <Form initial={enabled} modules={modules} saver={saver} details={details} />
          <div className="mt-4 flex max-w-180 min-w-0 flex-col">
            <AddModule updatesPath="/admin/settings/updates" />
          </div>
        </>
      )}
    </SettingsPage>
  );
}

/** The Admin "Modules" settings page (ux-spec 9.1): every module in this version, its switch and its settings. */
export function ModulesScreen({ modules, details }: { modules: readonly ListedModule[]; details: Details }) {
  if (modules.length > 0) return <List modules={modules} details={details} />;
  return (
    <>
      <TopBar title="Modules" />
      <div className="min-w-0 p-3 tablet:p-6">
        <EmptyState title="No modules yet" className="max-w-180">
          Modules add extra features to the station. None are available in this version.
        </EmptyState>
      </div>
    </>
  );
}
