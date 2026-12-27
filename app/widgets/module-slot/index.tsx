/**
 * Where optional modules appear on a screen (ux-spec 9). A slot with nothing switched on draws nothing.
 * A module's code is fetched only when its slot is on screen.
 */
import { Component, Fragment, lazy, Suspense, useEffect, useRef, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { CLIENT_MODULES } from "../../../modules/client";
import type { ClientModule, ModuleSlotProps } from "../../../modules/clientTypes";
import { activeModules, slotItems } from "../../../modules/registry";
import type { ModuleNeed, UiSlotId } from "../../../modules/types";
import { answerOf, saveAnswer } from "../../entities/consent/consent";
import { useStation } from "../../entities/station/station";
import { Button } from "../../shared/ui/button";
import { Group } from "../../shared/ui/group";
import { Skeleton } from "../../shared/ui/loading";
import { Section } from "../../shared/ui/section";
import { ErrorState } from "../../shared/ui/states";

/**
 * The way out when a module gets in the way: open any page with `?modules=off` and no module draws or runs on screen
 * until the next full load, so Admin and the switches are always reachable.
 */
const SAFE_MODE = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("modules") === "off";
const NONE: readonly string[] = [];

function useSwitchedOn(): readonly string[] {
  const { modules } = useStation();
  return SAFE_MODE ? NONE : modules;
}

/** A module that cannot load or draw must not take the screen with it. */
export class Contain extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback ?? <ErrorState compact title="Could not load this.">Reload the page to try again.</ErrorState>;
  }
}

const loaded = new Map<string, LazyExoticComponent<ComponentType<ModuleSlotProps>>>();

export function componentOf(modules: readonly ClientModule[], moduleId: string, componentId: string) {
  const load = modules.find((module) => module.manifest.id === moduleId)?.components[componentId];
  if (load === undefined) return null;
  const key = `${moduleId}/${componentId}`;
  let component = loaded.get(key);
  if (component === undefined) {
    component = lazy(async () => ({ default: await load() }));
    loaded.set(key, component);
  }
  return component;
}

/** The slots that have something in them now: the menu shows a screen only when it has something on it. */
export function useFilledSlots(): ReadonlySet<UiSlotId> {
  const modules = useSwitchedOn();
  return new Set(activeModules(CLIENT_MODULES, modules).flatMap((module) => module.manifest.uiSlots.map((slot) => slot.slotId)));
}

/** False when the page was opened with `?modules=off`. */
export const modulesAllowed = !SAFE_MODE;

/** Whether a switched-on module says it can do this. */
export function useModuleCan(need: ModuleNeed): boolean {
  const modules = useSwitchedOn();
  return activeModules(CLIENT_MODULES, modules).some((module) => module.manifest.needs.includes(need));
}

/** Tells the switched-on modules that ask that a player wants sound (`ClientModule.listening`). */
export function useModuleListening(wantsSound: boolean, heard: boolean): void {
  const modules = useSwitchedOn();
  const now = useRef(heard);
  now.current = heard;
  const ids = activeModules(CLIENT_MODULES, modules)
    .filter((module) => module.listening !== undefined)
    .map((module) => module.manifest.id)
    .join(",");
  useEffect(() => {
    if (!wantsSound || ids === "") return;
    let stopped = false;
    const stops: (() => void)[] = [];
    for (const module of CLIENT_MODULES.filter((entry) => ids.split(",").includes(entry.manifest.id))) {
      module.listening?.().then(
        (start) => {
          if (!stopped) stops.push(start(() => now.current));
        },
        // A module that cannot load must not disturb the music.
        () => undefined,
      );
    }
    return () => {
      stopped = true;
      stops.forEach((stop) => stop());
    };
  }, [wantsSound, ids]);
}

/** The switched-on modules whose question the visitor has not answered yet. */
export function unanswered(modules: readonly ClientModule[], answered: (id: string) => boolean): readonly { readonly id: string; readonly text: string }[] {
  return modules.flatMap((module) => (module.consent === undefined || answered(module.manifest.id) ? [] : [{ id: module.manifest.id, text: module.consent }]));
}

/** Asks before a module keeps something on the visitor's device. Draws nothing when no module needs to. */
export function ConsentQuestion() {
  const modules = useSwitchedOn();
  const [, setAnswers] = useState(0);
  const [next] = unanswered(activeModules(CLIENT_MODULES, modules), (id) => answerOf(id) !== null);
  if (next === undefined) return null;
  const answer = (value: "yes" | "no") => {
    saveAnswer(next.id, value);
    setAnswers((n) => n + 1);
  };
  return (
    <section aria-label="Your choice" className="flex min-w-0 flex-wrap items-center gap-2 border-t border-line bg-surface p-3">
      <p className="min-w-0 flex-1 basis-48 break-anywhere">{next.text}</p>
      <Button onClick={() => answer("no")}>No thanks</Button>
      <Button onClick={() => answer("yes")}>Allow</Button>
    </section>
  );
}

type Props = ModuleSlotProps & {
  readonly id: UiSlotId;
  /** Only this module's part (the Modules page shows one module at a time, switched on or not). */
  readonly only?: string;
  /** Without a heading of its own: the part draws the whole screen. */
  readonly bare?: boolean;
  /** What shows when nothing fills the slot. */
  readonly empty?: ReactNode;
};

export function ModuleSlot({ id, only, bare = false, empty = null, ...props }: Props) {
  // Home is a column of named groups; other screens with slots are divided blocks.
  const Frame = id === "station.homeBlock" ? Group : Section;
  const switchedOn = useSwitchedOn();
  const one = SAFE_MODE ? [] : CLIENT_MODULES.filter((module) => module.manifest.id === only);
  const shown = only === undefined ? activeModules(CLIENT_MODULES, switchedOn) : one;
  const items = slotItems(shown, id);
  if (items.length === 0) return <>{empty}</>;
  return (
    <>
      {items.map((item) => {
        const Part = componentOf(shown, item.moduleId, item.componentId);
        if (Part === null) return null;
        const key = `${item.moduleId}/${item.componentId}`;
        // The box keeps whatever a module draws inside its own place: it cannot be laid over the app's controls.
        const part = (
          <div className="module-box">
            <Contain>
              <Suspense fallback={<Skeleton className="h-touch w-full" />}>
                <Part {...props} />
              </Suspense>
            </Contain>
          </div>
        );
        // A part with nothing to show marks itself `data-module-empty`, and its heading goes with it.
        return bare ? (
          <Fragment key={key}>{part}</Fragment>
        ) : (
          // "Your settings" already spaces its parts.
          <Frame key={key} title={item.title} className={id === "account.settings" ? "pt-0 has-data-module-empty:hidden" : "has-data-module-empty:hidden"}>
            {part}
          </Frame>
        );
      })}
    </>
  );
}
