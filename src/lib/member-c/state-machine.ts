import type { AppealStatus, PostStatus, ReportStatus } from "./types";

const ALLOWED_POST_TRANSITIONS: Record<PostStatus, readonly PostStatus[]> = {
  pending_review: ["published", "rejected", "removed", "deleted"],
  published: ["pending_review", "hidden", "removed", "deleted"],
  rejected: ["pending_review", "published", "deleted"],
  hidden: ["published", "pending_review", "removed", "deleted"],
  removed: ["published", "deleted"],
  deleted: [],
};

export function canTransitionPostStatus(from: PostStatus, to: PostStatus): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_POST_TRANSITIONS[from].includes(to);
}

export function assertPostTransition(from: PostStatus, to: PostStatus): void {
  if (!canTransitionPostStatus(from, to)) {
    throw new Error(`INVALID_POST_STATUS_TRANSITION:${from}->${to}`);
  }
}

export function isPostPubliclyVisible(status: PostStatus): boolean {
  return status === "published";
}

export function canAuthorViewPost(status: PostStatus): boolean {
  return status !== "deleted";
}

export function canTransitionReportStatus(from: ReportStatus, to: ReportStatus): boolean {
  if (from !== "open") {
    return false;
  }
  return to === "dismissed" || to === "actioned";
}

export function canTransitionAppealStatus(from: AppealStatus, to: AppealStatus): boolean {
  if (from !== "open") {
    return false;
  }
  return to === "approved" || to === "rejected";
}
