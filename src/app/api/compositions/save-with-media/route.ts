import { mediaHandlers } from "@/lib/server/compositions/media-http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handlers = mediaHandlers();
export const POST = handlers.save;
export const GET = handlers.status;
