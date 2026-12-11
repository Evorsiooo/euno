/**
 * The visitor's address as the Node host sees it: the first value of the deployer's trusted proxy
 * header when one is named and present, otherwise the connection's own address. Never read from a
 * header the visitor can choose (the caller overwrites `x-euno-client-address` with this result).
 */
export function visitorAddress(
  headers: Headers,
  socket: { readonly remoteAddress?: string | undefined },
  trustedHeader: string | null,
): string {
  if (trustedHeader !== null) {
    const forwarded = headers.get(trustedHeader)?.split(",")[0]?.trim();
    if (forwarded !== undefined && forwarded.length > 0) {
      return forwarded;
    }
  }
  return socket.remoteAddress ?? "";
}
