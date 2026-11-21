import { error, fail, redirect } from "@sveltejs/kit";
import { ORIGIN } from "$app/env/private";
import { and, asc, eq, sql } from "drizzle-orm";
import { isApprover } from "#lib/server/auth.ts";
import { db } from "#lib/server/db/index.ts";
import { account, user } from "#lib/server/db/schema.ts";
import { sendApprovedEmail } from "#lib/server/email.ts";
import { text } from "#lib/server/form.ts";
import type { Actions, PageServerLoad } from "./$types";

/** Only the approver gets this page; everyone else sees a plain 404. */
function guard(locals: App.Locals) {
  if (!locals.user && !locals.pendingUser) redirect(303, "/login?next=/signups");
  if (!isApprover(locals.user)) error(404, "Not found");
}

export const load: PageServerLoad = async ({ locals }) => {
  guard(locals);
  const pending = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      via: sql<string>`coalesce(string_agg(distinct ${account.providerId}, ', '), '')`,
    })
    .from(user)
    .leftJoin(account, eq(account.userId, user.id))
    .where(eq(user.approved, false))
    .groupBy(user.id)
    .orderBy(asc(user.createdAt));
  return { pending };
};

export const actions: Actions = {
  approve: async ({ request, locals }) => {
    guard(locals);
    const id = text(await request.formData(), "id");
    const [approved] = await db
      .update(user)
      .set({ approved: true })
      .where(and(eq(user.id, id), eq(user.approved, false)))
      .returning({ email: user.email });
    if (!approved) return fail(404, { error: "That sign-up is gone or already approved." });
    try {
      await sendApprovedEmail(approved.email, ORIGIN);
    } catch (err) {
      console.error("Couldn't email an approved user:", err);
      return { notice: `Approved ${approved.email}, but the email to them failed.` };
    }
    return { notice: `Approved ${approved.email}.` };
  },

  deny: async ({ request, locals }) => {
    guard(locals);
    const id = text(await request.formData(), "id");
    // Deleting the account also ends its sessions. They can sign up again.
    const [denied] = await db
      .delete(user)
      .where(and(eq(user.id, id), eq(user.approved, false)))
      .returning({ email: user.email });
    if (!denied) return fail(404, { error: "That sign-up is gone or already approved." });
    return { notice: `Denied ${denied.email}.` };
  },
};
