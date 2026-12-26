import { useState } from "react";
import { FilterField } from "../../shared/ui/filter-field";
import { Group as Box, Row, Rows } from "../../shared/ui/group";
import { Icon } from "../../shared/ui/icons";
import { ListItem, PaneHead } from "../../shared/ui/list-detail";
import { NumberField } from "../../shared/ui/number-field";
import { PictureField, type PictureChoice } from "../../shared/ui/picture-field";
import { ResetDefaults } from "../../shared/ui/reset-defaults";
import { ResultNotice } from "../../shared/ui/result-notice";
import { SaveBar, SaveDock } from "../../shared/ui/save-bar";
import { Section } from "../../shared/ui/section";
import { Strip } from "../../shared/ui/strip";
import { Timetable, type TimetableColumn } from "../../shared/ui/timetable";
import { Case, Group, Pair } from "./parts";
import { LONG, LONG_UNBROKEN, SHORT } from "./sample-text";

const nothing = () => undefined;

const block = (key: string, startMin: number, lengthMin: number, title: string, warn = false) => ({
  key,
  startMin,
  endMin: startMin + lengthMin,
  lengthMin,
  title,
  detail: "10:00",
  name: title,
  tone: "accent" as const,
  current: false,
  past: false,
  warn,
  onOpen: nothing,
});

const DAYS: readonly TimetableColumn[] = [
  { key: "mon", heading: "Mon", label: "Monday", today: true, blocks: [block("a", 9 * 60, 120, SHORT), block("b", 12 * 60, 90, SHORT, true)] },
  { key: "tue", heading: "Tue", label: "Tuesday", today: false, blocks: [block("c", 18 * 60, 180, SHORT)] },
];

function Lists() {
  return (
    <Group title="Named groups, list rows and pane head">
      <Box title={LONG_UNBROKEN} action={<ResetDefaults page={SHORT} onReset={nothing} />}>
        <Rows>
          {/* Rows and list items cut what does not fit, on purpose, so they carry short words here. */}
          <Row title={SHORT} detail={SHORT} end="3:42" />
          <Row lead={<Icon name="play" />} title={SHORT} end="12:05" />
        </Rows>
      </Box>
      <Case label="Pane head and picked list items">
        <div className="min-w-0">
          {/* A box of its own size, so the head, which stays in view on real screens, does not slide over the items. */}
          <div>
            <PaneHead>
              <span className="min-w-0 font-semibold break-anywhere">{LONG_UNBROKEN}</span>
            </PaneHead>
          </div>
          <ListItem lead={<Icon name="menu" />} title={SHORT} meta={SHORT} selected onClick={nothing} />
          <ListItem lead={<Icon name="menu" />} title={SHORT} onClick={nothing} />
        </div>
      </Case>
      <Case label="Strips">
        <Strip>{LONG}</Strip>
        <Strip tone="accent">{SHORT}</Strip>
        <Strip tone="warn">{LONG_UNBROKEN}</Strip>
      </Case>
    </Group>
  );
}

function Inputs() {
  const [picture, setPicture] = useState<PictureChoice>(null);
  return (
    <Group title="Filter, number and picture fields, save result and save bar">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <FilterField label={SHORT} defaultValue="" />
        <FilterField label={LONG_UNBROKEN} defaultValue={LONG_UNBROKEN} error={LONG} />
      </div>
      <Pair>
        <NumberField label={SHORT} value="200" range={{ min: 1, max: 500 }} onChange={nothing} />
        <NumberField label={LONG_UNBROKEN} value="900" range={{ min: 1, max: 500 }} checked onChange={nothing} />
      </Pair>
      <PictureField label={LONG_UNBROKEN} url={null} choice={picture} onChange={setPicture} />
      <Case label="Save results">
        <div className="flex min-w-0 flex-col gap-2">
          <ResultNotice result="saved" />
          <ResultNotice result="invalid" />
          <ResultNotice result="failed" />
        </div>
      </Case>
      <Case label="Save bar with a change waiting">
        <div className="min-w-0">
          <SaveBar dirty={false} saving result={null} onDiscard={nothing} />
          <SaveDock />
        </div>
      </Case>
    </Group>
  );
}

export function ListsSection() {
  return (
    <Section title="Lists, forms and timetable" description="The blocks the settings and schedule screens are made of, with long text.">
      <Lists />
      <Inputs />
      <Group title="Timetable">
        {/* A week is a list on a phone, as on the schedule screens. A block cuts long words on purpose (its title has all of them). */}
        <p className="text-caption text-fg-muted tablet:hidden">Shown from tablet width.</p>
        <div className="hidden h-96 min-w-0 flex-col overflow-y-auto tablet:flex">
          <Timetable label="Example week" columns={DAYS} nowMin={10 * 60} />
        </div>
      </Group>
    </Section>
  );
}
