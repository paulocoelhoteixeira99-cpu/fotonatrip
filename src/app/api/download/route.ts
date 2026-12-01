import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const CDN_URL = process.env.NEXT_PUBLIC_CDN_URL || "";

export async function GET(request: NextRequest) {
  const photoId = request.nextUrl.searchParams.get("photo_id");
  const videoId = request.nextUrl.searchParams.get("video_id");

  if (!photoId && !videoId) {
    return NextResponse.json({ error: "photo_id or video_id required" }, { status: 400 });
  }

  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let storagePath: string;
  let filename: string;
  let contentType: string;
  let photographerId: string;
  let eventPhotographerId: string;

  if (videoId) {
    const { data: video } = await supabase
      .from("videos")
      .select("storage_path, original_filename, photographer_id, event_id, events!inner(photographer_id)")
      .eq("id", videoId)
      .single();

    if (!video) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 });
    }

    storagePath = video.storage_path;
    filename = video.original_filename || `fotonatrip-${videoId.slice(0, 8)}.mp4`;
    contentType = "video/mp4";
    photographerId = video.photographer_id;
    eventPhotographerId = (video.events as unknown as { photographer_id: string }).photographer_id;
  } else {
    const { data: photo } = await supabase
      .from("photos")
      .select("storage_path, original_filename, photographer_id, event_id, events!inner(photographer_id)")
      .eq("id", photoId!)
      .single();

    if (!photo) {
      return NextResponse.json({ error: "Photo not found" }, { status: 404 });
    }

    storagePath = photo.storage_path;
    filename = photo.original_filename || `fotonatrip-${photoId!.slice(0, 8)}.jpg`;
    contentType = photo.storage_path.endsWith(".png") ? "image/png" : "image/jpeg";
    photographerId = photo.photographer_id;
    eventPhotographerId = (photo.events as unknown as { photographer_id: string }).photographer_id;
  }

  // Check permissions
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  const isAdmin = profile?.role === "admin";
  const isPhotographer = photographerId === user.id;
  const isEventOwner = eventPhotographerId === user.id;

  let orderItem: { id: string } | null = null;

  if (!isAdmin && !isPhotographer && !isEventOwner) {
    // Check for paid order containing this item
    const query = videoId
      ? supabase.from("order_items").select("id, orders!inner(id, client_id, status)").eq("video_id", videoId)
      : supabase.from("order_items").select("id, orders!inner(id, client_id, status)").eq("photo_id", photoId!);

    const { data: item } = await query
      .eq("orders.client_id", user.id)
      .eq("orders.status", "paid")
      .limit(1)
      .single();

    if (!item) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    orderItem = item;
  }

  // Fetch file from CDN
  const fileUrl = `${CDN_URL}/${storagePath}`;
  const res = await fetch(fileUrl);

  if (!res.ok) {
    return NextResponse.json({ error: "Failed to fetch file" }, { status: 502 });
  }

  const blob = await res.blob();

  // Track download
  if (orderItem) {
    await supabase
      .from("order_items")
      .update({ downloaded_at: new Date().toISOString() })
      .eq("id", orderItem.id);
  }

  return new NextResponse(blob, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(blob.size),
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-cache",
    },
  });
}
