import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient } from "@supabase/supabase-js";
import { sendRecoveryEmail } from "@/lib/email";
import { NextResponse } from "next/server";

async function verifyAdmin() {
  const authClient = await createServerClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();
  if (!user) return null;

  const { data: profile } = await authClient
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || profile.role !== "admin") return null;
  return user;
}

function getServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

// POST: send recovery emails
// Body: { campaign: "VOLTA50-1226", coupon_code: "VOLTA50", test_email?: string }
export async function POST(req: Request) {
  const admin = await verifyAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { campaign, coupon_code, test_email } = await req.json();

  if (!campaign || !coupon_code) {
    return NextResponse.json(
      { error: "campaign and coupon_code are required" },
      { status: 400 },
    );
  }

  const supabase = getServiceClient();

  // Get candidates via RPC
  const { data: candidates, error: rpcError } = await supabase.rpc(
    "get_recovery_candidates",
    {
      p_campaign: campaign,
      p_test_email: test_email || null,
    },
  );

  if (rpcError) {
    return NextResponse.json({ error: rpcError.message }, { status: 500 });
  }

  if (!candidates || candidates.length === 0) {
    return NextResponse.json({ sent: 0, message: "No candidates found" });
  }

  let sent = 0;
  let failed = 0;
  const results: { email: string; event: string; status: string }[] = [];

  for (const c of candidates) {
    try {
      await sendRecoveryEmail({
        email: c.email,
        firstName: c.first_name,
        eventName: c.event_name,
        eventId: c.event_id,
        couponCode: coupon_code,
      });

      // Log to recovery_emails
      await supabase.from("recovery_emails").insert({
        client_id: c.client_id,
        event_id: c.event_id,
        coupon_code: coupon_code,
        email: c.email,
        first_name: c.first_name,
        event_name: c.event_name,
        campaign,
      });

      sent++;
      results.push({ email: c.email, event: c.event_name, status: "sent" });
    } catch (err) {
      failed++;
      results.push({
        email: c.email,
        event: c.event_name,
        status: `error: ${err instanceof Error ? err.message : "unknown"}`,
      });
    }
  }

  return NextResponse.json({ sent, failed, total: candidates.length, results });
}

// GET: preview candidates (dry run)
export async function GET(req: Request) {
  const admin = await verifyAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const campaign = url.searchParams.get("campaign") || "VOLTA50-1226";
  const test_email = url.searchParams.get("test_email");

  const supabase = getServiceClient();

  const { data: candidates, error } = await supabase.rpc(
    "get_recovery_candidates",
    {
      p_campaign: campaign,
      p_test_email: test_email || null,
    },
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    candidates: candidates || [],
    count: candidates?.length || 0,
  });
}
