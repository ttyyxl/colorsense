import { mediaHandlers } from "@/lib/server/compositions/media-http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handlers = mediaHandlers();
export async function GET(request: Request, { params }: { params: { id: string; role: string } }) {
    return handlers.read(request, params.id, params.role);
}
