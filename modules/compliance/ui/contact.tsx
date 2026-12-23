/** The home page block telling rights holders where to write. Draws nothing until the station fills it in. */
import { useEffect, useState } from "react";
import { send } from "../../../app/entities/http/send";
import { complianceManifest } from "../manifest";
import { contactOf } from "./parse";

export function CopyrightContact() {
  const [contact, setContact] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    send("GET", `${complianceManifest.apiPrefix}/public-info`, undefined, controller.signal).then(
      (reply) => setContact(reply?.status === 200 ? contactOf(reply.body) : ""),
      () => undefined,
    );
    return () => controller.abort();
  }, []);
  if (contact === "") return <p data-module-empty hidden />;
  return <p className="break-anywhere whitespace-pre-line text-fg-muted">{contact}</p>;
}
