import { CreateSchema } from "@/lib/composition/persistence/contracts";
import { endpoint, body, service, validateAssets } from "@/lib/server/compositions/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() { return endpoint(uid => service.list(uid)); }
export async function POST(request: Request) { return endpoint(async (uid) => { const input = await body(request, CreateSchema); await validateAssets(input.snapshot); return service.create(uid, input); }); }
