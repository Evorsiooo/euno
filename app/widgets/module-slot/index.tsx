/**
 * Where optional modules appear on a screen (ux-spec 9). A slot with nothing switched on draws nothing.
 * A module's code is fetched only when its slot is on screen.
 */
import { Component, Fragment, lazy, Suspense, useEffect, useRef, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { CLIENT_MODULES } from "../../../modules/client";
import type { ClientModule, ModuleSlotProps } from "../../../modules/clientTypes";
import { activeModules, slotItems } from "../../../modules/registry";
import type { UiSlotId } from "../../../modules/types";
import { useStation } from "../../entities/station/station";
import { Skeleton } from "../../shared/ui/loading";
import { Section } from "../../shared/ui/section";

/** A module that cannot load or draw must not take the screen with it. */
class Contain extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <p className="text-fg-muted">Could not load this. Reload the page to try again.</p> : this.props.children;
  }
}

const loaded = new Map<string, LazyExoticComponent<ComponentType<ModuleSlotProps>>>();

function componentOf(modules: readonly ClientModule[], moduleId: string, componentId: string) {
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
  const { modules } = useStation();
  return new Set(activeModules(CLIENT_MODULES, modules).flatMap((module) => module.manifest.uiSlots.map((slot) => slot.slotId)));
}

/** Tells the switched-on modules that ask that a player wants sound (`ClientModule.listening`). */
export function useModuleListening(wantsSound: boolean, heard: boolean): void {
  const { modules } = useStation();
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
  const { modules: switchedOn } = useStation();
  const shown = only === undefined ? activeModules(CLIENT_MODULES, switchedOn) : CLIENT_MODULES.filter((module) => module.manifest.id === only);
  const items = slotItems(shown, id);
  if (items.length === 0) return <>{empty}</>;
  return (
    <>
      {items.map((item) => {
        const Part = componentOf(shown, item.moduleId, item.componentId);
        if (Part === null) return null;
        const key = `${item.moduleId}/${item.componentId}`;
        const part = (
          <Contain>
            <Suspense fallback={<Skeleton className="h-touch w-full" />}>
              <Part {...props} />
            </Suspense>
          </Contain>
        );
        // A part with nothing to show marks itself `data-module-empty`, and its heading goes with it.
        return bare ? (
          <Fragment key={key}>{part}</Fragment>
        ) : (
          <Section key={key} title={item.title} className="has-data-module-empty:hidden">
            {part}
          </Section>
        );
      })}
    </>
  );
}
