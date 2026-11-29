import { useState } from "react";
import { defaultModuleRegistry } from "../modules/registry";
import type { ChannelSummary } from "./entities/channel";
import { useStationStatus } from "./features/station-status/model/useStationStatus";
import { StationStatusCard } from "./features/station-status/ui/StationStatusCard";
import { buildTopLevelNav, type NavItem } from "./navigation/registry";
import { BaseShell } from "./shells/BaseShell";

interface StressFixture {
  readonly brand: string;
  readonly channelName: string;
  readonly tagline: string;
  readonly navLabelSuffix: string;
}

function getStressFixture(): StressFixture {
  if (typeof window === "undefined") {
    return {
      brand: "euno",
      channelName: "euno Primary Channel",
      tagline: "Serverless browser-mixed webradio",
      navLabelSuffix: "",
    };
  }

  const mode = new URLSearchParams(window.location.search).get("stress");
  if (mode === "short") {
    return {
      brand: "FM1",
      channelName: "Mix",
      tagline: "Air",
      navLabelSuffix: "",
    };
  }

  if (mode === "long") {
    const unbroken60 = "SupercalifragilisticexpialidociousRadioStreamChannel1234567890";
    return {
      brand: unbroken60,
      channelName: unbroken60,
      tagline: unbroken60,
      navLabelSuffix: "X",
    };
  }

  return {
    brand: "euno",
    channelName: "euno Primary Channel",
    tagline: "Serverless browser-mixed webradio",
    navLabelSuffix: "",
  };
}

function applyNavStress(items: readonly NavItem[], suffix: string): readonly NavItem[] {
  if (suffix === "") {
    return items;
  }
  return items.map((item) => ({
    ...item,
    label:
      item.id === "listen"
        ? "WebradioContinuousUnbrokenNavigationStressLabel0123456789AB"
        : item.label,
  }));
}

export function App() {
  const fixture = getStressFixture();
  const navItems = applyNavStress(
    buildTopLevelNav("public", defaultModuleRegistry),
    fixture.navLabelSuffix,
  );
  const [activePath, setActivePath] = useState<`/${string}`>("/");
  const { state, refresh } = useStationStatus("default");

  const channel: ChannelSummary = {
    id: "default",
    name: fixture.channelName,
    tagline: fixture.tagline,
    mode: "auto-dj",
  };

  return (
    <BaseShell
      stationTitle={fixture.brand}
      navItems={navItems}
      activePath={activePath}
      onSelectPath={setActivePath}
    >
      <StationStatusCard
        channel={channel}
        state={state}
        onRetry={() => {
          void refresh();
        }}
      />
    </BaseShell>
  );
}
