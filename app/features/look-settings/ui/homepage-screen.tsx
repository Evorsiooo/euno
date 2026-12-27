import { useEffect, useRef, useState, type FormEvent } from "react";
import type { HomeBlockSetting, HomeLink } from "../../../../core";
import { useGroupRules } from "../../../entities/settings/useDescribed";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Section } from "../../../shared/ui/section";
import { Switch } from "../../../shared/ui/toggle";
import { BLOCK_LABELS, MAX_HOME_LINKS, MAX_LINK_LABEL, MAX_LINK_URL, homepageFromSettings, linksForSave, linksLookValid, moveBlock, placeBlock, type Homepage } from "../model/homepage";
import { useGroup, type SaveResult } from "../../../entities/settings/useGroup";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { EmptyState } from "../../../shared/ui/states";

type Drag = { readonly onStart: () => void; readonly onDropHere: () => void; readonly onEnd: () => void; readonly dragging: boolean };

function BlockRow({ block, index, last, drag, onChange, onMove }: { block: HomeBlockSetting; index: number; last: boolean; drag: Drag; onChange: (enabled: boolean) => void; onMove: (direction: -1 | 1) => void }) {
  const name = BLOCK_LABELS[block.id];
  return (
    // Dragging is a shortcut for a mouse; Up and Down do the same from the keyboard.
    <li
      draggable
      onDragStart={(event) => {
        // Firefox does not start a drag without data.
        event.dataTransfer.setData("text/plain", block.id);
        drag.onStart();
      }}
      onDragOver={(event) => drag.dragging && event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        drag.onDropHere();
      }}
      onDragEnd={drag.onEnd}
      className="flex min-w-0 cursor-grab flex-wrap items-center justify-between gap-2 border-b border-line py-1 last:border-b-0"
    >
      <Switch label={name} checked={block.enabled} onCheckedChange={onChange} />
      <span className="flex gap-2">
        <Button variant="secondary" aria-label={`Move ${name} up`} disabled={index === 0} focusableWhenDisabled onClick={() => onMove(-1)}>
          Up
        </Button>
        <Button variant="secondary" aria-label={`Move ${name} down`} disabled={last} focusableWhenDisabled onClick={() => onMove(1)}>
          Down
        </Button>
      </span>
    </li>
  );
}

function LinkRow({ link, index, onChange, onRemove }: { link: HomeLink; index: number; onChange: (next: HomeLink) => void; onRemove: () => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 border-b border-line py-3 last:border-b-0">
      <TextField label={`Link ${index + 1} label`} maxLength={MAX_LINK_LABEL} value={link.label} onChange={(e) => onChange({ ...link, label: e.target.value })} />
      <TextField label={`Link ${index + 1} address`} type="url" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={MAX_LINK_URL} value={link.url} onChange={(e) => onChange({ ...link, url: e.target.value })} />
      <Button variant="secondary" aria-label={`Remove link ${index + 1}`} onClick={onRemove} className="self-start">
        Remove
      </Button>
    </li>
  );
}

function Form({ initial, defaults, saving, result, onSave, onEdit }: { defaults: Homepage | null; initial: Homepage; saving: boolean; result: SaveResult; onSave: (value: Homepage) => void; onEdit: () => void }) {
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial]);
  const edit = (next: Partial<Homepage>) => {
    onEdit();
    setDraft({ ...draft, ...next });
  };
  // Link rows are keyed by place, so after Remove the focused button would belong to the next row: focus goes to "Add a link" instead.
  const addRef = useRef<HTMLButtonElement>(null);
  const [removed, setRemoved] = useState(0);
  useEffect(() => {
    if (removed > 0) addRef.current?.focus();
  }, [removed]);
  const valid = linksLookValid(draft.links);
  const saved = useBaseline(initial, result);
  const [dragged, setDragged] = useState<number | null>(null);
  const dragFor = (index: number): Drag => ({
    dragging: dragged !== null,
    onStart: () => setDragged(index),
    onDropHere: () => {
      if (dragged !== null && dragged !== index) edit({ blocks: placeBlock(draft.blocks, dragged, index) });
      setDragged(null);
    },
    onEnd: () => setDragged(null),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    saved.sending(draft);
    onSave({ blocks: draft.blocks, links: linksForSave(draft.links) });
  };
  return (
    <form onSubmit={submit} className="flex max-w-180 min-w-0 flex-col" aria-label="Homepage">
      <Section title="Blocks" description="Switch a block on or off and put them in the order visitors see.">
        <ul aria-label="Homepage blocks" className="flex max-w-120 min-w-0 flex-col">
          {draft.blocks.map((block, index) => (
            <BlockRow
              key={block.id}
              block={block}
              index={index}
              last={index === draft.blocks.length - 1}
              drag={dragFor(index)}
              onChange={(enabled) => edit({ blocks: draft.blocks.map((b) => (b.id === block.id ? { ...b, enabled } : b)) })}
              onMove={(direction) => edit({ blocks: moveBlock(draft.blocks, index, direction) })}
            />
          ))}
        </ul>
      </Section>
      <Section title="Custom links" description="Links shown in the Custom links block. Use web addresses that start with https:// or http://.">
        {draft.links.length === 0 ? <EmptyState compact title="No links yet." /> : null}
        <ul aria-label="Custom links" className="flex min-w-0 flex-col">
          {draft.links.map((link, index) => (
            <LinkRow
              key={index}
              link={link}
              index={index}
              onChange={(next) => edit({ links: draft.links.map((l, i) => (i === index ? next : l)) })}
              onRemove={() => {
                edit({ links: draft.links.filter((_, i) => i !== index) });
                setRemoved((n) => n + 1);
              }}
            />
          ))}
        </ul>
        <Button ref={addRef} variant="secondary" disabled={draft.links.length >= MAX_HOME_LINKS} focusableWhenDisabled onClick={() => edit({ links: [...draft.links, { label: "", url: "" }] })} className="self-start">
          Add a link
        </Button>
        {valid ? null : <p role="status" className="text-caption break-anywhere text-error">Each link needs a label and a web address that starts with https:// or http://.</p>}
      </Section>
      {defaults === null ? null : <ResetDefaults className="mt-4" page="homepage" onReset={() => edit(defaults)} />}
      <SaveBar result={result} dirty={saved.dirty(draft)} saving={saving} blocked={!valid} onDiscard={() => edit(saved.baseline)} />
    </form>
  );
}

/** The Admin "Homepage" settings page (ux-spec 6.3): which blocks the Home shows, in what order, and the custom links. */
export function HomepageScreen() {
  const { load, reload, saving, result, save, clearResult } = useGroup("homepage", homepageFromSettings);
  const rules = useGroupRules("homepage");
  return (
    <SettingsPage title="Homepage" load={load} reload={reload}>
      {(value) => <Form initial={value} defaults={homepageFromSettings(rules.defaults)} saving={saving} result={result} onSave={save} onEdit={clearResult} />}
    </SettingsPage>
  );
}
