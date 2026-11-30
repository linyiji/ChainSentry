// Use the accessible Blockscout viewer for Base without rewriting the archived evidence.
export function explorerHref(url: string): string {
  return url.replace(
    /^https:\/\/sepolia\.basescan\.org\//,
    "https://base-sepolia.blockscout.com/",
  );
}
