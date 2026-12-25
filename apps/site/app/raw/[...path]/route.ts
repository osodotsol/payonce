import { listedFiles, readEvidence } from "@/lib/evidence";
import { EVIDENCE } from "@/lib/site";

// The evidence files themselves, byte for byte, so that a checksum made of a download matches SHA256SUMS.
export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => [...listedFiles(EVIDENCE).keys(), "SHA256SUMS"].map((name) => ({ path: name.split("/") }));

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const name = (await params).path.join("/");
  const bytes = name === "SHA256SUMS" ? Buffer.from([...listedFiles(EVIDENCE)].map(([file, sum]) => `${sum}  ${file}\n`).join("")) : readEvidence(EVIDENCE, name);
  return new Response(new Uint8Array(bytes), { headers: { "content-type": name.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8" } });
}
