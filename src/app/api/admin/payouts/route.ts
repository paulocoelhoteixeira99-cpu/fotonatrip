import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { notifyPayout } from "@/lib/email";

function getServiceSupabase() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

// Supabase project max rows is 1000 — paginate with .range()
async function fetchAllPages<T>(
  buildQuery: (start: number, end: number) => any,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let page = 0;
  while (true) {
    const start = page * pageSize;
    const { data, error } = await buildQuery(start, start + pageSize - 1);
    if (error) break;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    page++;
  }
  return all;
}

export async function GET() {
  const supabase = await createClient();

  // Check auth + admin role
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    return NextResponse.json({ error: "Sem permissao" }, { status: 403 });
  }

  const supa = getServiceSupabase();

  // Fetch payout batches
  const { data: rawBatches } = await supa
    .from("payout_batches")
    .select("*, photographers(id, business_name, pix_key, pix_key_type)")
    .order("created_at", { ascending: false })
    .limit(100);

  // Enrich batches with profile first name fallback
  const batchPhotographerIds = [...new Set((rawBatches || []).map((b: any) => b.photographer_id).filter(Boolean))];
  const { data: batchProfiles } = batchPhotographerIds.length > 0
    ? await supa.from("profiles").select("id, full_name").in("id", batchPhotographerIds)
    : { data: [] };
  const batchProfileMap = new Map((batchProfiles || []).map((p: any) => [p.id, p]));

  const batches = (rawBatches || []).map((b: any) => {
    if (!b.photographers?.business_name) {
      const prof = batchProfileMap.get(b.photographer_id);
      const firstName = prof?.full_name?.split(" ")[0] || null;
      return { ...b, photographers: { ...b.photographers, business_name: firstName } };
    }
    return b;
  });

  // Summary stats — only count payouts from PAID orders (paginated)
  const pendingPayouts = await fetchAllPages<any>((start, end) =>
    supa
      .from("payouts")
      .select("amount_cents, photographer_id, type, order_items!inner(orders!inner(status))")
      .eq("status", "pending")
      .eq("order_items.orders.status", "paid")
      .range(start, end)
  );

  const validPending = pendingPayouts as { amount_cents: number; photographer_id: string; type: string }[];
  const totalPending = validPending.reduce((s, p) => s + p.amount_cents, 0);

  // Breakdown by photographer (descending by amount), with type split
  const byPhotographer = new Map<string, { total: number; own_photos: number; commission: number; collaborator: number; count: number }>();
  for (const p of validPending) {
    if (!byPhotographer.has(p.photographer_id)) {
      byPhotographer.set(p.photographer_id, { total: 0, own_photos: 0, commission: 0, collaborator: 0, count: 0 });
    }
    const group = byPhotographer.get(p.photographer_id)!;
    group.total += p.amount_cents;
    group.count++;
    if (p.type === "host_own_photos") group.own_photos += p.amount_cents;
    else if (p.type === "host_commission") group.commission += p.amount_cents;
    else if (p.type === "collaborator_payout") group.collaborator += p.amount_cents;
  }

  const photographerIds = [...byPhotographer.keys()];
  const { data: photographerRows } = photographerIds.length > 0
    ? await supa
        .from("photographers")
        .select("id, business_name, pix_key, pix_key_type")
        .in("id", photographerIds)
    : { data: [] };

  // Fallback: fetch first name from profiles for photographers without business_name
  const { data: profileRows } = photographerIds.length > 0
    ? await supa
        .from("profiles")
        .select("id, full_name")
        .in("id", photographerIds)
    : { data: [] };

  const photographerMap = new Map((photographerRows || []).map((p: any) => [p.id, p]));
  const profileMap = new Map((profileRows || []).map((p: any) => [p.id, p]));

  const pending_breakdown = [...byPhotographer.entries()]
    .map(([id, group]) => {
      const ph = photographerMap.get(id);
      const profile = profileMap.get(id);
      const firstName = profile?.full_name?.split(" ")[0] || null;
      return {
        photographer_id: id,
        business_name: ph?.business_name || firstName || "Fotografo",
        pix_key: ph?.pix_key || null,
        pix_key_type: ph?.pix_key_type || null,
        amount_cents: group.total,
        own_photos_cents: group.own_photos,
        commission_cents: group.commission,
        collaborator_cents: group.collaborator,
        items_count: group.count,
      };
    })
    .sort((a, b) => b.amount_cents - a.amount_cents);

  const paidBatches = await fetchAllPages<any>((start, end) =>
    supa
      .from("payout_batches")
      .select("total_cents")
      .eq("status", "paid")
      .range(start, end)
  );

  const totalPaid = paidBatches.reduce((s: number, b: any) => s + b.total_cents, 0);

  return NextResponse.json({
    batches: batches || [],
    total_pending_cents: totalPending,
    total_paid_cents: totalPaid,
    pending_breakdown,
  });
}

export async function POST(req: NextRequest) {
  const supabase = await createClient();

  // Check auth + admin role
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    return NextResponse.json({ error: "Sem permissao" }, { status: 403 });
  }

  const supa = getServiceSupabase();
  const body = await req.json();
  const { action, batch_id } = body as { action: string; batch_id: string };

  if (action === "mark_paid" && batch_id) {
    // Get batch details to know the photographer
    const { data: batch } = await supa
      .from("payout_batches")
      .select("id, photographer_id, items_count")
      .eq("id", batch_id)
      .single();

    if (!batch) {
      return NextResponse.json({ error: "Lote nao encontrado" }, { status: 404 });
    }

    const now = new Date().toISOString();

    // Update batch status
    await supa
      .from("payout_batches")
      .update({ status: "paid", paid_at: now })
      .eq("id", batch_id);

    // Update linked payouts
    const { data: linked } = await supa
      .from("payouts")
      .update({ status: "paid", paid_at: now })
      .eq("payout_batch_id", batch_id)
      .select("id");

    const linkedCount = linked?.length ?? 0;

    // If fewer payouts updated than expected, find orphaned pending payouts for this photographer
    // This handles cases where generate_batches failed to link payouts to the batch
    if (linkedCount < batch.items_count) {
      const { data: orphaned } = await supa
        .from("payouts")
        .select("id, order_items!inner(orders!inner(status))")
        .eq("photographer_id", batch.photographer_id)
        .eq("status", "pending")
        .is("payout_batch_id", null)
        .eq("order_items.orders.status", "paid");

      if (orphaned && orphaned.length > 0) {
        const orphanIds = orphaned.map((p: any) => p.id);
        await supa
          .from("payouts")
          .update({ status: "paid", paid_at: now, payout_batch_id: batch_id })
          .in("id", orphanIds);
      }
    }

    // Fire-and-forget email notification
    notifyPayout(batch_id).catch(() => {});

    return NextResponse.json({ success: true, linked: linkedCount, orphaned_fixed: linkedCount < batch.items_count });
  }

  if (action === "generate_batches") {
    // Only batch payouts from PAID orders (paginated)
    const pendingPayouts = await fetchAllPages<any>((start, end) =>
      supa
        .from("payouts")
        .select("id, photographer_id, amount_cents, order_items!inner(orders!inner(status))")
        .eq("status", "pending")
        .is("payout_batch_id", null)
        .eq("order_items.orders.status", "paid")
        .range(start, end)
    );

    if (pendingPayouts.length === 0) {
      return NextResponse.json({ message: "Nenhum payout pendente", batches_created: 0 });
    }

    // Group by photographer
    const byPhotographer = new Map<string, { ids: string[]; total: number }>();
    for (const p of pendingPayouts) {
      if (!byPhotographer.has(p.photographer_id)) {
        byPhotographer.set(p.photographer_id, { ids: [], total: 0 });
      }
      const group = byPhotographer.get(p.photographer_id)!;
      group.ids.push(p.id);
      group.total += p.amount_cents;
    }

    let batchesCreated = 0;

    for (const [photographerId, group] of byPhotographer) {
      if (group.total < 100) continue; // Mínimo R$1,00

      const { data: photographer } = await supa
        .from("photographers")
        .select("pix_key, pix_key_type")
        .eq("id", photographerId)
        .single();

      if (!photographer?.pix_key || !photographer?.pix_key_type) continue;

      const { data: batch } = await supa
        .from("payout_batches")
        .insert({
          photographer_id: photographerId,
          total_cents: group.total,
          items_count: group.ids.length,
          pix_key: photographer.pix_key,
          pix_key_type: photographer.pix_key_type,
        })
        .select("id")
        .single();

      if (batch) {
        const { error: linkError } = await supa
          .from("payouts")
          .update({ payout_batch_id: batch.id })
          .in("id", group.ids);

        if (linkError) {
          console.error("Failed to link payouts to batch:", linkError, { batchId: batch.id, payoutIds: group.ids });
        }

        batchesCreated++;
      }
    }

    return NextResponse.json({ success: true, batches_created: batchesCreated });
  }

  // Fix all pending payouts: mark as paid based on photographer_id from body, or all from paid batches
  if (action === "fix_orphans") {
    const { photographer_id: targetId } = body as { photographer_id?: string };
    const now = new Date().toISOString();
    let fixed = 0;

    // Get all pending payouts (optionally filtered by photographer)
    const query = supa
      .from("payouts")
      .select("id, photographer_id, payout_batch_id, status")
      .eq("status", "pending");

    if (targetId) {
      query.eq("photographer_id", targetId);
    }

    const { data: pendingPayouts } = await query;

    if (pendingPayouts && pendingPayouts.length > 0) {
      // Find or get the latest paid batch for each photographer to link orphans
      const photographerIds = [...new Set(pendingPayouts.map((p: any) => p.photographer_id))];
      const { data: batches } = await supa
        .from("payout_batches")
        .select("id, photographer_id")
        .in("photographer_id", photographerIds)
        .order("created_at", { ascending: false });

      const batchMap = new Map<string, string>();
      for (const b of batches || []) {
        if (!batchMap.has(b.photographer_id)) {
          batchMap.set(b.photographer_id, b.id);
        }
      }

      const ids = pendingPayouts.map((p: any) => p.id);
      // Update all pending payouts to paid
      await supa
        .from("payouts")
        .update({ status: "paid", paid_at: now })
        .in("id", ids);

      // Link orphans (no batch_id) to their photographer's latest batch
      const orphanIds = pendingPayouts
        .filter((p: any) => !p.payout_batch_id && batchMap.has(p.photographer_id))
        .map((p: any) => p.id);

      if (orphanIds.length > 0) {
        for (const [phId, batchId] of batchMap) {
          const idsForPh = pendingPayouts
            .filter((p: any) => p.photographer_id === phId && !p.payout_batch_id)
            .map((p: any) => p.id);
          if (idsForPh.length > 0) {
            await supa
              .from("payouts")
              .update({ payout_batch_id: batchId })
              .in("id", idsForPh);
          }
        }
      }

      fixed = ids.length;
    }

    return NextResponse.json({ success: true, fixed });
  }

  return NextResponse.json({ error: "Acao invalida" }, { status: 400 });
}
