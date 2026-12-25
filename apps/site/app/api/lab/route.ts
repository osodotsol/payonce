import { describeLab } from "@/lib/lab/handle";

export const dynamic = "force-dynamic";
export const GET = () => describeLab({ env: process.env });
