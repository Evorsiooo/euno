import { Explained, Guided } from "../../../entities/guides/guide";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { Switch } from "../../../shared/ui/toggle";
import { EmptyState } from "../../../shared/ui/states";
import {
  type SaveResult,
} from "../../../shared/ui/result-notice";
import { SettingsPage } from "../../../shared/ui/settings-page";
import {
  draftProblem,
  draftsFrom,
  limitsBody,
  moveItem,
  voiceGroupFromSettings,
  mergeOrder,
  orderProviders,
  providerName,
  providerNote,
  voiceBody,
  type ProviderDraft,
  type ProviderUsage,
  type VoiceGroup,
} from "../model/voice";
import { ConnectionForms } from "../../../entities/connections/connection-forms";
import { useGroupRules, type GroupRules } from "../../../entities/settings/useDescribed";
import { NumberField, numberProblem } from "../../../shared/ui/number-field";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { useVoiceSettings } from "../model/useVoiceSettings";

const number = new Intl.NumberFormat("en");

function ProviderRow({
  draft,
  provider,
  index,
  last,
  onChange,
  onMove,
}: {
  draft: ProviderDraft;
  provider: ProviderUsage | undefined;
  index: number;
  last: boolean;
  onChange: (next: ProviderDraft) => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const name = providerName(draft.id);
  const problem = draftProblem(draft);
  const note = providerNote(draft.id);
  const daily = provider?.window === "day";
  return (
    <li className="flex min-w-0 flex-col gap-3 border-b border-line py-3 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="font-semibold break-anywhere">
            {index + 1}. {name}
          </span>
          <span className="text-caption text-fg-muted">
            Used {daily ? "today" : "this month"}: {number.format(provider?.used ?? 0)} minutes
            (estimated by Euno)
          </span>
          {note === null ? null : <span className="text-caption text-fg-muted break-anywhere">{note}</span>}
        </div>
        <span className="flex gap-2">
          <Button
            variant="secondary"
            aria-label={`Move ${name} up`}
            disabled={index === 0}
            focusableWhenDisabled
            onClick={() => onMove(-1)}
          >
            Up
          </Button>
          <Button
            variant="secondary"
            aria-label={`Move ${name} down`}
            disabled={last}
            focusableWhenDisabled
            onClick={() => onMove(1)}
          >
            Down
          </Button>
        </span>
      </div>
      <div className="grid min-w-0 gap-3 tablet:grid-cols-2">
        <NumberField
          label={`${name} allowance (minutes)`}
          range={{ min: 0 }}
          optional
          value={draft.allowance}
          onChange={(e) => onChange({ ...draft, allowance: e.target.value })}
          hint={`Minutes a ${daily ? "day" : "month"}. Leave empty for no limit.`}
        />
        <NumberField
          label={`${name} switch point (minutes)`}
          range={{ min: 0 }}
          optional
          value={draft.switchAt}
          onChange={(e) => onChange({ ...draft, switchAt: e.target.value })}
          hint="Switch to the next provider at this many minutes. Leave empty to never switch early."
          problem={problem ?? undefined}
        />
      </div>
    </li>
  );
}

function Form({
  rules,
  group,
  providers,
  saving,
  result,
  onEdit,
  onSave,
}: {
  rules: GroupRules;
  group: VoiceGroup;
  providers: readonly ProviderUsage[];
  saving: boolean;
  result: SaveResult;
  onEdit: () => void;
  onSave: ReturnType<typeof useVoiceSettings>["save"];
}) {
  const [order, setOrder] = useState<readonly ProviderDraft[]>(() =>
    orderProviders(group.priority, draftsFrom(providers)),
  );
  const [autoSwitch, setAutoSwitch] = useState(group.autoSwitch);
  const [pause, setPause] = useState(group.pauseListenersWhenExhausted);
  const [percent, setPercent] = useState(String(group.prepareAtPercent));

  // Unsaved changes: the page asks before the tab is closed or reloaded. "Saved" ends it at once; the page then reads the saved values again.
  const baseline = JSON.stringify([orderProviders(group.priority, draftsFrom(providers)), group.autoSwitch, group.pauseListenersWhenExhausted, String(group.prepareAtPercent)]);
  const dirty = result !== "saved" && JSON.stringify([order, autoSwitch, pause, percent]) !== baseline;
  const unsaved = useRef(dirty);
  unsaved.current = dirty;
  // A fresh read (after a save or Try again) replaces the values; typing never does. A service set up further down the
  // page adds or takes away its row and keeps what was being edited.
  useEffect(() => {
    const fresh = orderProviders(group.priority, draftsFrom(providers));
    if (unsaved.current) {
      setOrder((typed) => [...typed.filter((d) => fresh.some((f) => f.id === d.id)), ...fresh.filter((f) => !typed.some((d) => d.id === f.id))]);
      return;
    }
    setOrder(fresh);
    setAutoSwitch(group.autoSwitch);
    setPause(group.pauseListenersWhenExhausted);
    setPercent(String(group.prepareAtPercent));
  }, [group, providers]);

  const range = rules.range("prepareAtPercent") ?? { min: 1, max: 100 };
  const percentError = numberProblem(percent, range, true);
  const valid =
    percentError === undefined && order.every((d) => draftProblem(d) === null);
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      onEdit();
      set(value);
    };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    onSave(
      limitsBody(order, providers),
      voiceBody(group, {
        autoSwitch,
        pauseListenersWhenExhausted: pause,
        prepareAtPercent: Number(percent),
        priority: mergeOrder(group.priority, order.map((d) => d.id)),
      }),
    );
  };

  return (
    <form
      onSubmit={submit}
      className="flex max-w-180 min-w-0 flex-col"
      aria-label="Voice"
    >
      <Section
        title="Providers"
        description="Live voice uses the first provider that still has room. Put them in the order to try them."
      >
        {order.length === 0 ? (
          <EmptyState title="No voice provider yet">
            DJs can talk live once a voice service is set up under Voice services, above.
          </EmptyState>
        ) : (
          <ul aria-label="Voice providers" className="flex min-w-0 flex-col">
            {order.map((draft, index) => (
              <ProviderRow
                key={draft.id}
                draft={draft}
                provider={providers.find((p) => p.id === draft.id)}
                index={index}
                last={index === order.length - 1}
                onChange={(next) =>
                  edit(setOrder)(
                    order.map((d) => (d.id === next.id ? next : d)),
                  )
                }
                onMove={(direction) =>
                  edit(setOrder)(moveItem(order, index, direction))
                }
              />
            ))}
          </ul>
        )}
      </Section>
      <Section
        title="Switching"
        description="What happens as a provider runs low."
      >
        <Switch
          label="Switch automatically"
          checked={autoSwitch}
          onCheckedChange={edit(setAutoSwitch)}
        />
        <NumberField
          label="Prepare backup at (percent)"
          range={range}
          checked
          value={percent}
          onChange={(e) => edit(setPercent)(e.target.value)}
          hint="Get the next provider ready when this share of the allowance is used."
        />
        <Switch
          label="Pause live voice for listeners when the allowance is used up"
          checked={pause}
          onCheckedChange={edit(setPause)}
        />
        <p className="text-caption text-fg-muted">
          Listeners keep the music and see "live voice paused". The DJ is never
          cut off.
        </p>
      </Section>
      {rules.defaults === undefined ? null : (
        <ResetDefaults
          className="mt-4"
          page="voice"
          onReset={() => {
            const shipped = voiceGroupFromSettings(rules.defaults);
            if (shipped === null) return;
            onEdit();
            setOrder(orderProviders(shipped.priority, draftsFrom(providers)));
            setAutoSwitch(shipped.autoSwitch);
            setPause(shipped.pauseListenersWhenExhausted);
            setPercent(String(shipped.prepareAtPercent));
          }}
        />
      )}
      {rules.defaults === undefined ? null : <p className="pt-2 text-caption text-fg-muted">Allowances and switch points stay as they are.</p>}
      <SaveBar result={result}
        dirty={dirty}
        saving={saving}
        blocked={!valid}
        onDiscard={() => {
          onEdit();
          setOrder(orderProviders(group.priority, draftsFrom(providers)));
          setAutoSwitch(group.autoSwitch);
          setPause(group.pauseListenersWhenExhausted);
          setPercent(String(group.prepareAtPercent));
        }}
      />
    </form>
  );
}

const VOICE_GUIDES = {
  voiceCloudflare: { title: "Set up live voice", part: "Cloudflare" },
  voiceDaily: { title: "Set up live voice", part: "Daily (the fewest steps)" },
  voiceLiveKit: { title: "Set up live voice", part: "LiveKit" },
};

/** The Admin "Voice" settings page (ux-spec 6.5): provider order, allowances, switch points and what happens when one runs out. */
export function VoiceScreen() {
  const { load, reload, refresh, saving, result, save, clearResult } =
    useVoiceSettings();
  const rules = useGroupRules("voice");
  return (
    <SettingsPage
      title="Voice"
      load={load.status === "ready" ? { status: "ready", value: load } : load}
      reload={reload}
    >
      {(value) => (
        <Guided>
          <div className="guide-wide max-w-180 min-w-0 border-b border-line pb-4">
            <Explained name="live voice" pieces={[{ title: "Set up live voice", part: "" }]}>
            <Section title="Voice services" description="Set up one or more. Keys are saved encrypted and never shown again.">
              <ConnectionForms ids={["voiceCloudflare", "voiceDaily", "voiceLiveKit"]} guides={VOICE_GUIDES} onChanged={refresh} />
            </Section>
            </Explained>
          </div>
          <Form
            rules={rules}
            group={value.group}
            providers={value.providers}
            saving={saving}
            result={result}
            onEdit={clearResult}
            onSave={save}
          />
        </Guided>
      )}
    </SettingsPage>
  );
}
