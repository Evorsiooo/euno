import { LevelBars } from "../../shared/ui/media";
import { Meter } from "../../shared/ui/meter";
import { SelectField } from "../../shared/ui/select";
import { Case, Group, Pair } from "./parts";
import { LONG, SHORT } from "./sample-text";

/** The level meters and the menu of choices. */
export function LevelsSection() {
  return (
    <Group title="Level meters and menus">
      <Pair>
        {[SHORT, LONG].map((text) => (
          <Case key={text} label={`Label of ${text.length} characters`}>
            <div className="flex min-w-0 flex-col gap-3">
              <Meter label={text} value={60} text="60 of 100" />
              <SelectField
                label={text}
                options={[
                  { value: "a", label: SHORT },
                  { value: "b", label: LONG },
                ]}
              />
            </div>
          </Case>
        ))}
      </Pair>
      <Case label="Level bars: quiet, half, loud">
        <div className="flex gap-4">
          {[0, 50, 100].map((level) => (
            <LevelBars key={level} level={level} />
          ))}
        </div>
      </Case>
    </Group>
  );
}
