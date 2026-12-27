import { ConnectionForms } from "../../../entities/connections/connection-forms";
import { Guided } from "../../../entities/guides/guide";
import type { InstallState } from "../../../entities/install/useInstall";
import { reasonText } from "../../../entities/install/words";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import type { InstallReason } from "../../../../core/install/job";

const PART = "Install updates and modules from Admin";
const FIELD_GUIDES = { EUNO_STATION_REPOSITORY: { title: PART, part: "The repository" }, EUNO_STATION_KEY: { title: PART, part: "The key" } };

function Ready({ ready }: { ready: string | null }) {
  if (ready === null) return null;
  if (ready === "ok") return <Notice tone="info">The key works.</Notice>;
  return <Notice tone="error">{reasonText(ready as InstallReason)}</Notice>;
}

/** How installing from Admin is switched on: nothing to do on a server that builds itself. */
export function InstallSetup({ state, onChanged }: { state: InstallState; onChanged: () => void }) {
  if (state.kind === "server") {
    return (
      <Section title="Installing from Admin">
        <p>This server installs updates and modules by itself. No GitHub account or key is needed.</p>
      </Section>
    );
  }
  if (state.kind === "github") {
    return (
      <Section title="Installing from Admin" description="On. This page installs updates and modules into your station's repository.">
        <Ready ready={state.ready} />
        <ConnectionForms ids={["stationRepository"]} onChanged={onChanged} />
      </Section>
    );
  }
  return (
    <div className="mb-4 min-w-0 border-b border-line pt-4">
    <Guided>
      <Section title="Installing from Admin" description="Off until you add a key. It lets this page install updates and modules into your station's repository.">
        <ConnectionForms ids={["stationRepository"]} fieldGuides={FIELD_GUIDES} unfolded onChanged={onChanged} />
      </Section>
    </Guided>
    </div>
  );
}
