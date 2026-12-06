import { CommunitySubmissionSchema } from "@/lib/composition/persistence/community";
import { prepareCommunityPayload } from "@/lib/server/compositions/community";
import { body, endpoint, service, validId } from "@/lib/server/compositions/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 只准备当前用户作品的投稿模板；不上传、不写社区表、不改变私人作品状态。 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
    return endpoint(async uid => {
        const saved = await service.get(uid, validId(params.id));
        const input = await body(request, CommunitySubmissionSchema);
        // 先验证作品，客户端随后通过C正式上传接口取得本次成品图的asset.url。
        return prepareCommunityPayload(saved, { uid }, input);
    });
}
