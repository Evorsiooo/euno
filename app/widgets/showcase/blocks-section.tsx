import { useState } from "react";
import { Button, IconButton, type ButtonVariant } from "../../shared/ui/button";
import { ConfirmDialog, Dialog } from "../../shared/ui/dialog";
import { Drawer } from "../../shared/ui/drawer";
import { TextField } from "../../shared/ui/field";
import { Heading } from "../../shared/ui/heading";
import { Icon, type IconName } from "../../shared/ui/icons";
import { Skeleton, Spinner } from "../../shared/ui/loading";
import { NavGroup, NavItem } from "../../shared/ui/nav-item";
import { Notice } from "../../shared/ui/notice";
import { Pad } from "../../shared/ui/pad";
import { clockText } from "../../shared/ui/time";
import { ProgressBar } from "../../shared/ui/progress";
import { Section } from "../../shared/ui/section";
import { Slider } from "../../shared/ui/slider";
import { EmptyState, ErrorState } from "../../shared/ui/states";
import { StatusBadge } from "../../shared/ui/status-badge";
import { Surface } from "../../shared/ui/surface";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../shared/ui/table";
import { Tabs } from "../../shared/ui/tabs";
import { Checkbox, Switch } from "../../shared/ui/toggle";
import { Tooltip } from "../../shared/ui/tooltip";
import { TopBar } from "../../shared/ui/top-bar";
import { VisuallyHidden } from "../../shared/ui/visually-hidden";
import { Case, Group, Pair } from "./parts";
import { LONG, LONG_UNBROKEN, SHORT } from "./sample-text";

const VARIANTS: readonly ButtonVariant[] = ["primary", "strong", "secondary", "quiet", "danger"];
const ICONS: readonly IconName[] = ["on-air", "synced", "warn", "error", "info", "close", "check", "menu", "play", "pause"];

function Pads() {
  return (
    <Group title="Pad and time display">
      <Case label="Pads: named, long name, playing, empty">
        <ul aria-label="Example pads" className="grid min-w-0 grid-cols-2 gap-2">
          <Pad label={SHORT} progress={null} onPress={() => undefined} />
          <Pad label={LONG} progress={null} onPress={() => undefined} />
          <Pad label={SHORT} progress={40} onPress={() => undefined} />
          <Pad label="Empty" empty progress={null} onPress={() => undefined} />
        </ul>
      </Case>
      <Case label="Times">
        <p className="flex gap-3 tabular-nums">
          {[0, 25_000, 724_000, 3_723_000].map((ms) => (
            <span key={ms}>{clockText(ms)}</span>
          ))}
        </p>
      </Case>
    </Group>
  );
}

function Buttons() {
  return (
    <Group title="Button and icon button">
      <Pair>
        {[SHORT, LONG].map((text) => (
          <Case key={text} label={`Label of ${text.length} characters`}>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {VARIANTS.map((variant) => (
                <Button key={variant} variant={variant}>
                  {text}
                </Button>
              ))}
            </div>
          </Case>
        ))}
      </Pair>
      <Case label="Main action size (48 px), disabled, and icon buttons">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="primary" size="primary">
            {SHORT}
          </Button>
          <Button variant="secondary" disabled>
            {SHORT}
          </Button>
          <IconButton label="Close" icon="close" />
          <IconButton label="Menu" icon="menu" variant="secondary" />
        </div>
      </Case>
      <Case label="Icons">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {ICONS.map((name) => (
            <span key={name} className="flex items-center gap-1 text-caption">
              <Icon name={name} />
              {name}
            </span>
          ))}
        </div>
      </Case>
    </Group>
  );
}

function Forms() {
  const [volume, setVolume] = useState(60);
  return (
    <Group title="Fields, checkbox, switch, slider, progress">
      <Pair>
        {[SHORT, LONG].map((text) => (
          <TextField key={text} label={text} hint={text} defaultValue={text} />
        ))}
        <TextField label={SHORT} defaultValue={LONG_UNBROKEN} error={LONG} />
        <TextField label="Several lines" lines={4} defaultValue={LONG} />
        <TextField label={LONG_UNBROKEN} defaultValue="" hint={LONG_UNBROKEN} />
      </Pair>
      <Pair>
        {[SHORT, LONG, LONG_UNBROKEN].map((text) => (
          <Checkbox key={text} label={text} defaultChecked />
        ))}
        {[SHORT, LONG, LONG_UNBROKEN].map((text) => (
          <Switch key={text} label={text} defaultChecked />
        ))}
      </Pair>
      <Pair>
        <Slider label={SHORT} value={volume} min={0} max={100} step={5} onValueChange={setVolume} />
        <Slider label={LONG} value={volume} min={0} max={100} step={5} onValueChange={setVolume} />
        <ProgressBar label={SHORT} value={42} />
        <ProgressBar label={LONG} value={null} />
      </Pair>
    </Group>
  );
}

function Signals() {
  return (
    <Group title="Status badge, notice, loading">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {[SHORT, LONG, LONG_UNBROKEN].map((text) => (
          <StatusBadge key={text} signal="on-air">
            {text}
          </StatusBadge>
        ))}
        <StatusBadge signal="synced">{SHORT}</StatusBadge>
        <StatusBadge signal="warn">{SHORT}</StatusBadge>
        <StatusBadge signal="error">{SHORT}</StatusBadge>
      </div>
      <Pair>
        <Notice tone="info" title={SHORT}>
          {SHORT}
        </Notice>
        <Notice tone="synced" title={LONG}>
          {LONG}
        </Notice>
        <Notice tone="warn" title={SHORT}>
          {LONG_UNBROKEN}
        </Notice>
        <Notice tone="error" title={LONG}>
          {LONG_UNBROKEN}
        </Notice>
      </Pair>
      <Pair>
        <div className="flex min-w-0 flex-col gap-2">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-2/3" />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Spinner label={SHORT} />
          <Spinner label={LONG} />
        </div>
      </Pair>
    </Group>
  );
}

function EmptyAndError() {
  return (
    <Group title="Empty and error states">
      <Pair>
        <EmptyState title={SHORT} action={<Button variant="primary">{SHORT}</Button>}>
          {SHORT}
        </EmptyState>
        <EmptyState title={LONG} action={<Button variant="primary">{LONG}</Button>}>
          {LONG_UNBROKEN}
        </EmptyState>
        <ErrorState title={SHORT} action={<Button>{SHORT}</Button>}>
          {SHORT}
        </ErrorState>
        <ErrorState title={LONG} action={<Button>{LONG}</Button>}>
          {LONG_UNBROKEN}
        </ErrorState>
      </Pair>
    </Group>
  );
}

function Overlays() {
  return (
    <Group title="Dialogs, drawer, tooltip">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {[SHORT, LONG].map((text) => (
          <Dialog key={text} trigger={<Button>{`Dialog ${text.length}`}</Button>} title={text} description={text} closeLabel="Close">
            <p className="min-w-0 break-anywhere">{LONG_UNBROKEN}</p>
          </Dialog>
        ))}
        {[SHORT, LONG].map((text) => (
          <ConfirmDialog
            key={text}
            trigger={<Button variant="danger">{`Confirm ${text.length}`}</Button>}
            title={text}
            description={text}
            confirmLabel={text}
            cancelLabel={text}
            onConfirm={() => undefined}
          />
        ))}
        <Drawer trigger={<Button>Drawer</Button>} title={LONG} closeLabel="Close">
          <NavItem href="#drawer" current>
            {LONG}
          </NavItem>
        </Drawer>
        <Tooltip trigger={<Button>Tooltip</Button>} text={LONG} />
      </div>
    </Group>
  );
}

function Navigation() {
  return (
    <Group title="Navigation, top bar, section, heading, surface">
      <Pair>
        <nav aria-label="Showcase navigation" className="flex min-w-0 flex-col gap-1 rounded-surface bg-surface-muted p-3">
          <NavGroup label={SHORT} />
          <NavItem href="#nav-current" current>
            {SHORT}
          </NavItem>
          <NavItem href="#nav-long">{LONG}</NavItem>
          <NavItem href="#nav-unbroken">{LONG_UNBROKEN}</NavItem>
        </nav>
        <div className="flex min-w-0 flex-col gap-3">
          <Tabs label="Line tabs" items={[{ id: "a", label: SHORT, content: SHORT }, { id: "b", label: LONG, content: LONG }]} />
          <Tabs label="Segmented tabs" variant="segmented" items={[{ id: "a", label: SHORT }, { id: "b", label: LONG }, { id: "c", label: LONG_UNBROKEN }]} />
        </div>
      </Pair>
      <div className="flex min-w-0 flex-col gap-4 rounded-surface border border-line">
        <TopBar title={SHORT} level={2} tools={<TextField label="Search" hideLabel placeholder="Search" className="w-full" />} end={<Button variant="primary">{SHORT}</Button>} />
        <TopBar title={LONG} level={2} tools={<Tabs label="View" variant="segmented" items={[{ id: "a", label: SHORT }, { id: "b", label: LONG }]} />} end={<Button variant="primary">{LONG}</Button>} />
        <TopBar title={LONG_UNBROKEN} level={2} end={<Button variant="primary">{LONG_UNBROKEN}</Button>} />
      </div>
      <Pair>
        <Section title={SHORT} description={SHORT}>
          <p>{SHORT}</p>
        </Section>
        <Section title={LONG} description={LONG_UNBROKEN}>
          <p>{LONG}</p>
        </Section>
        <Surface>
          <Heading level={3} size="heading">
            {LONG}
          </Heading>
        </Surface>
        <Surface tone="sunken">
          <Heading level={3} size="display">
            {LONG_UNBROKEN}
          </Heading>
        </Surface>
      </Pair>
      <p className="text-caption text-fg-muted">
        Visually hidden text (for screen readers only) follows: <VisuallyHidden>{LONG}</VisuallyHidden>
      </p>
    </Group>
  );
}

function Tables() {
  return (
    <Group title="Table">
      <Table label="Showcase table">
        <TableHead>
          <TableRow>
            <TableHeaderCell>{SHORT}</TableHeaderCell>
            <TableHeaderCell>{LONG}</TableHeaderCell>
            <TableHeaderCell numeric>{SHORT}</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>{SHORT}</TableCell>
            <TableCell>{LONG}</TableCell>
            <TableCell numeric>3:42</TableCell>
          </TableRow>
          <TableRow selected>
            <TableCell>{LONG_UNBROKEN}</TableCell>
            <TableCell>{LONG_UNBROKEN}</TableCell>
            <TableCell numeric>12:05</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Group>
  );
}

export function BlocksSection() {
  return (
    <Section title="Shared blocks" description="Each block with a 3-character and a 60-character text.">
      <Buttons />
      <Pads />
      <Forms />
      <Signals />
      <EmptyAndError />
      <Overlays />
      <Navigation />
      <Tables />
    </Section>
  );
}
