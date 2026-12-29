import type { PullReview, PullReviewer } from "@shared/pullReview";
import { ForgeError, isSignInForgeFailure } from "../../forge";

/**
 * GitHub's review state of one pull request, which its REST reading does not
 * carry: `reviewDecision` says whether the branch's rules still wait on an
 * approval (null when no rule asks for one), the open review requests name
 * who was asked - a code owner marked as one - and the newest opinionated
 * review of each person says who asked for changes. `viewerCanMergeAsAdmin`
 * says the signed-in account may merge past the branch's rules, the review
 * among them.
 */
export const REVIEW_QUERY =
  "query Review($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { headRefOid reviewDecision viewerCanMergeAsAdmin reviewRequests(first: 50) { nodes { asCodeOwner requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { slug organization { login } } } } } latestOpinionatedReviews(first: 50) { pageInfo { hasNextPage } nodes { state author { login } commit { oid } } } } } }";

type ReviewAnswer = {
  errors?: unknown[];
  data?: {
    repository?: {
      pullRequest?: {
        headRefOid?: string;
        reviewDecision?: string | null;
        viewerCanMergeAsAdmin?: boolean;
        reviewRequests?: {
          nodes?: ({
            asCodeOwner?: boolean;
            requestedReviewer?: {
              __typename?: string;
              login?: string;
              slug?: string;
              organization?: { login?: string } | null;
            } | null;
          } | null)[];
        } | null;
        latestOpinionatedReviews?: {
          pageInfo?: { hasNextPage?: boolean };
          nodes?:
            | ({
                state?: string;
                author?: { login?: string } | null;
                commit?: { oid?: string } | null;
              } | null)[]
            | null;
        } | null;
      } | null;
    } | null;
  };
} | null;

/**
 * The answer to `REVIEW_QUERY` as the seam's review fact. An answer that
 * names no decision field, or carries errors, is one GitHub did not give:
 * it throws, so the caller reads it as unknown.
 */
export function reviewOfAnswer(
  answer: unknown,
  place: string,
  number: number,
  head: string,
): PullReview {
  const pull = (answer as ReviewAnswer)?.data?.repository?.pullRequest;
  if ((answer as ReviewAnswer)?.errors?.length || !pull || !("reviewDecision" in pull))
    throw new ForgeError("transient", `${place} did not say whether #${number} needs a review`);
  const waitsOn: PullReviewer[] = [];
  for (const node of pull.reviewRequests?.nodes ?? []) {
    const who = node?.requestedReviewer;
    const name =
      who?.__typename === "Team"
        ? who.organization?.login && who.slug
          ? `${who.organization.login}/${who.slug}`
          : undefined
        : who?.login;
    if (!name) continue;
    waitsOn.push({
      name,
      ...(who?.__typename === "Team" ? { team: true as const } : {}),
      ...(node?.asCodeOwner === true ? { codeOwner: true as const } : {}),
    });
  }
  const changesBy: PullReviewer[] = (pull.latestOpinionatedReviews?.nodes ?? []).flatMap((node) =>
    node?.state === "CHANGES_REQUESTED" && node.author?.login ? [{ name: node.author.login }] : [],
  );
  const reviews = pull.latestOpinionatedReviews;
  // The REST and GraphQL reads can straddle a push. An incomplete page also
  // cannot rule out an approval on the current version.
  const commits =
    pull.headRefOid === head &&
    reviews?.pageInfo?.hasNextPage === false &&
    reviews.nodes?.every((node) => node?.state)
      ? reviews.nodes.flatMap((node) =>
          node?.state === "APPROVED" ? [node.commit?.oid || undefined] : [],
        )
      : undefined;
  const approvalCommits = commits?.every((oid) => typeof oid === "string")
    ? [...new Set(commits)].sort()
    : undefined;
  const state =
    pull.reviewDecision === "CHANGES_REQUESTED"
      ? "changes-requested"
      : pull.reviewDecision === "REVIEW_REQUIRED"
        ? "required"
        : pull.reviewDecision === "APPROVED"
          ? "approved"
          : pull.reviewDecision === null
            ? "none"
            : "unknown";
  return {
    state,
    ...(approvalCommits?.length ? { approvalCommits } : {}),
    ...(waitsOn.length ? { waitsOn } : {}),
    ...(changesBy.length ? { changesBy } : {}),
    ...(pull.viewerCanMergeAsAdmin === true ? { signInMaySkip: true as const } : {}),
  };
}

/** An advisory read must not turn a clean pull request into a review or sign-in hold. */
export async function readReview(
  request: () => Promise<unknown>,
  place: string,
  number: number,
  head: string,
  displayOnly: boolean,
): Promise<PullReview> {
  try {
    const review = reviewOfAnswer(await request(), place, number, head);
    if (!displayOnly) return review;
    return {
      state: "none",
      ...(review.approvalCommits ? { approvalCommits: review.approvalCommits } : {}),
    };
  } catch (caught) {
    if (!displayOnly && isSignInForgeFailure(caught)) throw caught;
    return { state: displayOnly ? "none" : "unknown" };
  }
}
