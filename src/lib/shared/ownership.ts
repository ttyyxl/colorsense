import { ApiError } from "./api-types";
import type { AuthenticatedUser } from "../auth-server";

/** 调用者必须传服务端verifyAuth结果；不是前端body.userId。 */
export function assertResourceOwner(
  user: Pick<AuthenticatedUser, "uid">,
  ownerUserId: string,
): void {
  if (!user.uid || !ownerUserId || user.uid !== ownerUserId) throw new ApiError("FORBIDDEN");
}
