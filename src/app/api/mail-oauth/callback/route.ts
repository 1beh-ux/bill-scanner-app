import { NextRequest, NextResponse } from "next/server";
import { google } from "googleapis";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { orgIdOfUser } from "@/lib/org-owner";
import { requireAnyModuleAccess, requireModuleAccess } from "@/lib/module-access";
import { encryptMailToken } from "@/lib/mail-token-crypto";
import { invalidateDriveIdentity } from "@/lib/drive";
import { Prisma } from "@/generated/prisma";

const MAIL_OAUTH_CLIENT_ID = process.env.MAIL_OAUTH_CLIENT_ID;
const MAIL_OAUTH_CLIENT_SECRET = process.env.MAIL_OAUTH_CLIENT_SECRET;

function redirectToEvent(
  origin: string,
  eventId: string,
  purpose: "health" | "mail" | "drive",
  result: "connected" | "error" | "in_use"
): NextResponse {
  // Both Drive and the sender-mailbox picker now live on the event settings page's
  // "Připojení" section (Part 5 of the participants/settings prompt) -- ?tab=pripojeni
  // for both, old ?tab=drive/health links still resolve there via OLD_TAB_MAP.
  const target =
    purpose === "drive"
      ? eventId === "-"
        ? `${origin}/settings?driveConnect=${result}`
        : `${origin}/events/${eventId}?tab=pripojeni&driveConnect=${result}`
      : purpose === "mail"
      ? `${origin}/events/${eventId}/mail?mailConnect=${result}`
      : `${origin}/events/${eventId}?tab=posta&mailConnect=${result}#tpl-schranka`;
  const response = NextResponse.redirect(target);
  response.cookies.delete("mail_oauth_state");
  return response;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (!MAIL_OAUTH_CLIENT_ID || !MAIL_OAUTH_CLIENT_SECRET) {
    return NextResponse.json({ error: "mail_oauth_not_configured" }, { status: 500 });
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const cookieValue = req.cookies.get("mail_oauth_state")?.value;
  if (!code || !state || !cookieValue) {
    return NextResponse.json({ error: "missing_code_or_state" }, { status: 400 });
  }

  const [cookieNonce, eventId, redirectUri, purposeRaw] = cookieValue.split("|");
  if (!cookieNonce || !eventId || !redirectUri || cookieNonce !== state) {
    return NextResponse.json({ error: "state_mismatch" }, { status: 400 });
  }
  const purpose: "health" | "mail" | "drive" =
    purposeRaw === "drive" ? "drive" : purposeRaw === "mail" ? "mail" : "health";
  // Same origin the authorize step actually used (see the cookie comment
  // there) -- req.nextUrl.origin can't be trusted to match it here.
  const origin = new URL(redirectUri).origin;

  const denied =
    purpose === "drive"
      ? eventId === "-"
        ? null
        : await requireModuleAccess(user, eventId, "bills")
      : await requireAnyModuleAccess(user, eventId, ["participants", "health", "mail", "tickets"]);
  if (denied) return denied;

  const oauth2Client = new google.auth.OAuth2(MAIL_OAUTH_CLIENT_ID, MAIL_OAUTH_CLIENT_SECRET, redirectUri);

  try {
    const { tokens } = await oauth2Client.getToken(code);
    if (!tokens.refresh_token) {
      // Shouldn't happen with prompt=consent, but Google can still omit it
      // in edge cases (e.g. re-consenting from an already-fully-granted
      // session) -- fail loudly instead of silently keeping a stale token.
      throw new Error("no_refresh_token_returned");
    }
    oauth2Client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
    const { data } = await oauth2.userinfo.get();
    const email = data.email;
    if (!email) throw new Error("no_email_in_userinfo");

    if (purpose === "drive") {
      // One connection per user: reconnecting replaces THEIR row (and clears a
      // dead-token mark), never anyone else's. The same Google account can't be
      // held by two users at once (email is unique) -- that is reported, not stolen.
      const data = {
        email,
        refreshTokenEncrypted: encryptMailToken(tokens.refresh_token),
        scope: tokens.scope ?? null,
        connectedAt: new Date(),
        tokenInvalidAt: null,
      };
      try {
        await prisma.driveAccount.upsert({
          where: { connectedByUserId: user.id },
          update: data,
          create: { ...data, connectedByUserId: user.id, organizationId: await orgIdOfUser(user) },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          return redirectToEvent(origin, eventId, purpose, "in_use");
        }
        throw err;
      }
      // From an event's Drive tab: become that event's Drive owner only if it has none yet.
      if (eventId !== "-") {
        await prisma.event.updateMany({ where: { id: eventId, driveConfiguredByUserId: null }, data: { driveConfiguredByUserId: user.id } });
      }
      invalidateDriveIdentity();
      return redirectToEvent(origin, eventId, purpose, "connected");
    }

    await prisma.mailSenderAccount.upsert({
      where: { email },
      update: {
        refreshTokenEncrypted: encryptMailToken(tokens.refresh_token),
        connectedByUserId: user.id,
        scope: tokens.scope ?? null,
      },
      create: {
        email,
        refreshTokenEncrypted: encryptMailToken(tokens.refresh_token),
        connectedByUserId: user.id,
        scope: tokens.scope ?? null,
        organizationId: await orgIdOfUser(user),
      },
    });
    await prisma.event.update({ where: { id: eventId }, data: { senderEmail: email } });

    return redirectToEvent(origin, eventId, purpose, "connected");
  } catch (err) {
    console.error("[mail-oauth] callback failed:", err);
    return redirectToEvent(origin, eventId, purpose, "error");
  }
}
