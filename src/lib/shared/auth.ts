import { verifyAuth, type AuthenticatedUser } from "../auth-server";
import { ApiError } from "./api-types";

/** 复用C现有登录态校验；已经verifyAuth的调用者直接使用其结果，勿再次调用本函数。 */
export async function requireAuthenticatedUser(): Promise<AuthenticatedUser> {
  const user = await verifyAuth();
  if (!user) throw new ApiError("AUTH_REQUIRED");
  return user;
}
