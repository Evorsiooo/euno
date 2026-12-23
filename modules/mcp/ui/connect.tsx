import { useState } from "react";
import { Allow } from "./allow";
import { Picture } from "./picture";

/** The screen an AI app sends a person to: to allow it in, or to add a picture it asked for. */
export function Connect() {
  const [query] = useState(() => new URLSearchParams(window.location.search));
  const code = query.get("picture");
  return code === null ? <Allow query={query} /> : <Picture code={code} />;
}
