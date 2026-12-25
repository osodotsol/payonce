import { searchIndex } from "@/lib/evidence";
import { reports } from "@/lib/site";

export const dynamic = "force-static";
export const GET = () => Response.json(searchIndex(reports));
