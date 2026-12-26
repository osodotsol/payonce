/** Addresses from before the app had a shell of its own. JUDGES.md and other people's links use them. */
export const REDIRECTS = [
  ["/lab", "/app/live/"],
  ["/explorer", "/app/runs/"],
  ["/explorer/check", "/app/check/"],
  ["/explorer/:run", "/app/runs/:run/"],
  ["/explorer/:run/:scenario", "/app/runs/:run/:scenario/"],
].map(([source, destination]) => ({ source: source as string, destination: destination as string, permanent: false }));
