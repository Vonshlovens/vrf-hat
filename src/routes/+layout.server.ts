import { isApprover } from "#lib/server/auth.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = ({ locals }) => ({
  user: locals.user
    ? { id: locals.user.id, name: locals.user.name, email: locals.user.email }
    : null,
  pending: locals.pendingUser ? { email: locals.pendingUser.email } : null,
  approver: isApprover(locals.user),
});
