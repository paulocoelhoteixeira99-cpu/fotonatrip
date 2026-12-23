"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import {
  ArrowLeft,
  CalendarDays,
  MapPin,
  ImageIcon,
  ScanFace,
  ChevronLeft,
  ChevronRight,
  X,
  ShoppingCart,
  Check,
  User,
  ZoomIn,
  Film,
  Play,
  Clock,
} from "lucide-react";
import { useCart, formatPrice } from "@/lib/cart";
import { getPhotoUrl } from "@/lib/photos";
import { formatDuration } from "@/lib/video";

interface Event {
  id: string;
  photographer_id: string;
  title: string;
  description: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  event_date: string | null;
  event_date_end: string | null;
  photo_count: number;
  status: string;
  scheduled_at: string | null;
}

interface Photo {
  id: string;
  storage_path: string;
  watermark_path: string | null;
  price_cents: number;
  status: string;
  photographer_id?: string;
}

interface Video {
  id: string;
  watermark_path: string | null;
  thumbnail_path: string | null;
  price_cents: number;
  status: string;
  duration_ms: number | null;
  photographer_id?: string;
}

interface Photographer {
  full_name: string;
  business_name: string | null;
}

function EventCountdown({ scheduledAt, onExpired }: { scheduledAt: string; onExpired: () => void }) {
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, expired: false });

  useEffect(() => {
    function update() {
      const diff = new Date(scheduledAt).getTime() - Date.now();
      if (diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, expired: true });
        onExpired();
        return;
      }
      setTimeLeft({
        days: Math.floor(diff / 86400000),
        hours: Math.floor((diff % 86400000) / 3600000),
        minutes: Math.floor((diff % 3600000) / 60000),
        seconds: Math.floor((diff % 60000) / 1000),
        expired: false,
      });
    }
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [scheduledAt, onExpired]);

  if (timeLeft.expired) {
    return (
      <div className="glass rounded-2xl p-10 text-center">
        <div className="w-12 h-12 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-foreground font-medium">Liberando fotos...</p>
      </div>
    );
  }

  const blocks = [
    { value: timeLeft.days, label: "dias" },
    { value: timeLeft.hours, label: "horas" },
    { value: timeLeft.minutes, label: "min" },
    { value: timeLeft.seconds, label: "seg" },
  ];

  return (
    <div className="glass rounded-2xl p-8 md:p-12 text-center max-w-2xl mx-auto">
      <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-6">
        <Clock className="w-8 h-8 text-primary" />
      </div>
      <h2 className="text-xl md:text-2xl font-bold mb-2">Fotos em breve!</h2>
      <p className="text-muted text-sm mb-8">
        As fotos deste evento serão liberadas em:
      </p>
      <div className="flex items-center justify-center gap-3 md:gap-4 mb-8">
        {blocks.map((b) => (
          <div key={b.label} className="flex flex-col items-center">
            <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-1.5">
              <span className="text-2xl md:text-3xl font-bold text-primary">
                {String(b.value).padStart(2, "0")}
              </span>
            </div>
            <span className="text-[11px] text-muted uppercase tracking-wider">{b.label}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        A página será atualizada automaticamente quando as fotos forem liberadas.
      </p>
    </div>
  );
}

const PHOTOS_PER_PAGE = 20;

export default function EventoPublicPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [event, setEvent] = useState<Event | null>(null);
  const [photographer, setPhotographer] = useState<Photographer | null>(null);
  const [photographerNames, setPhotographerNames] = useState<Map<string, string>>(new Map());
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [unidentifiedPhotos, setUnidentifiedPhotos] = useState<Photo[]>([]);
  const [showUnidentified, setShowUnidentified] = useState(false);
  const [loadingUnidentified, setLoadingUnidentified] = useState(false);
  const [activeGalleryTab, setActiveGalleryTab] = useState<"photos" | "unidentified" | "videos">("photos");
  const { addItem, isInCart } = useCart();
  const supabase = createClient();
  const pendingNavRef = useRef<"first" | "last" | null>(null);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const [videos, setVideos] = useState<Video[]>([]);
  const [totalVideos, setTotalVideos] = useState(0);
  const [playingVideo, setPlayingVideo] = useState<Video | null>(null);

  useEffect(() => {
    loadEvent();
  }, [id]);

  const isScheduled = event?.status === "scheduled";

  useEffect(() => {
    if (event && !isScheduled) loadPhotos();
  }, [event, page]);

  // Auto-open "sem rosto" tab if URL has ?tab=sem-rosto
  useEffect(() => {
    if (event && !isScheduled && searchParams.get("tab") === "sem-rosto") {
      setActiveGalleryTab("unidentified");
      loadUnidentifiedPhotos();
    }
  }, [event]);

  useEffect(() => {
    if (event && !isScheduled) loadVideos();
  }, [event]);

  async function loadEvent() {
    // Auto-activate scheduled events that have passed
    await supabase.rpc("activate_scheduled_events");

    const { data } = await supabase
      .from("events")
      .select("*")
      .eq("id", id)
      .in("status", ["active", "scheduled"])
      .single();

    if (data) {
      setEvent(data);

      // Load photographer info
      const { data: profileData } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", data.photographer_id)
        .single();

      const { data: photographerData } = await supabase
        .from("photographers")
        .select("business_name")
        .eq("id", data.photographer_id)
        .single();

      if (profileData) {
        setPhotographer({
          full_name: profileData.full_name,
          business_name: photographerData?.business_name || null,
        });
      }
    }

    setLoading(false);
  }

  async function loadPhotos() {
    const { data, count } = await supabase
      .from("photos")
      .select("id, storage_path, watermark_path, price_cents, status, photographer_id", { count: "exact" })
      .eq("event_id", id)
      .eq("status", "ready")
      .order("created_at", { ascending: false })
      .range(page * PHOTOS_PER_PAGE, (page + 1) * PHOTOS_PER_PAGE - 1);

    setPhotos(data || []);
    setTotalPhotos(count || 0);

    // Load photographer names for all photos (supports shared events with multiple photographers)
    if (data && data.length > 0) {
      const uniquePhotographerIds = [...new Set(data.map((p) => p.photographer_id).filter(Boolean))];
      if (uniquePhotographerIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", uniquePhotographerIds);
        const { data: photographers } = await supabase
          .from("photographers")
          .select("id, business_name")
          .in("id", uniquePhotographerIds);

        const nameMap = new Map<string, string>();
        for (const pid of uniquePhotographerIds) {
          const profile = (profiles || []).find((p) => p.id === pid);
          const photog = (photographers || []).find((p) => p.id === pid);
          nameMap.set(pid, photog?.business_name || profile?.full_name || "Fotógrafo");
        }
        setPhotographerNames(nameMap);
      }
    }

    // Handle pending lightbox navigation (cross-page arrow nav)
    if (pendingNavRef.current && data && data.length > 0) {
      setSelectedPhoto(pendingNavRef.current === "first" ? data[0] : data[data.length - 1]);
      pendingNavRef.current = null;
    }
  }

  async function loadVideos() {
    const { data, count } = await supabase
      .from("videos")
      .select("id, watermark_path, thumbnail_path, price_cents, status, duration_ms, photographer_id", { count: "exact" })
      .eq("event_id", id)
      .eq("status", "ready")
      .order("created_at", { ascending: false });

    setVideos(data || []);
    setTotalVideos(count || 0);
  }

  async function loadUnidentifiedPhotos() {
    if (unidentifiedPhotos.length > 0) {
      setShowUnidentified(true);
      return;
    }
    setLoadingUnidentified(true);

    // Step 1: Get IDs of photos that HAVE embeddings (paginated, 1 row per photo via !inner)
    const withEmbeddings = new Set<string>();
    let embOffset = 0;
    while (true) {
      const { data } = await supabase
        .from("photos")
        .select("id, face_embeddings!inner(photo_id)")
        .eq("event_id", id)
        .eq("status", "ready")
        .range(embOffset, embOffset + 999);
      if (!data || data.length === 0) break;
      data.forEach((p) => withEmbeddings.add(p.id));
      if (data.length < 1000) break;
      embOffset += 1000;
    }

    // Step 2: Get ALL photos (paginated) and filter out the ones with embeddings
    const unidentified: Photo[] = [];
    let photoOffset = 0;
    while (true) {
      const { data } = await supabase
        .from("photos")
        .select("id, storage_path, watermark_path, price_cents, status, photographer_id")
        .eq("event_id", id)
        .eq("status", "ready")
        .order("created_at", { ascending: false })
        .range(photoOffset, photoOffset + 999);
      if (!data || data.length === 0) break;
      for (const p of data) {
        if (!withEmbeddings.has(p.id)) unidentified.push(p as Photo);
      }
      if (data.length < 1000) break;
      photoOffset += 1000;
    }

    setUnidentifiedPhotos(unidentified);
    setShowUnidentified(true);
    setLoadingUnidentified(false);
  }

  // Open/close lightbox with browser history support
  function openPhoto(photo: Photo) {
    setSelectedPhoto(photo);
    window.history.pushState({ lightbox: true }, "");
  }

  function closePhoto() {
    setSelectedPhoto(null);
  }

  // Browser back button closes lightbox
  useEffect(() => {
    function handlePopState() {
      if (selectedPhoto) {
        setSelectedPhoto(null);
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [selectedPhoto]);

  const totalPages = Math.ceil(totalPhotos / PHOTOS_PER_PAGE);

  // Lightbox navigation (supports both tabs + cross-page)
  const navigateLightbox = useCallback((direction: "prev" | "next") => {
    if (!selectedPhoto) return;
    const currentList = showUnidentified ? unidentifiedPhotos : photos;
    const idx = currentList.findIndex((p) => p.id === selectedPhoto.id);

    if (direction === "next") {
      if (idx < currentList.length - 1) {
        setSelectedPhoto(currentList[idx + 1]);
      } else if (!showUnidentified && page < totalPages - 1) {
        pendingNavRef.current = "first";
        setPage(page + 1);
      }
    } else {
      if (idx > 0) {
        setSelectedPhoto(currentList[idx - 1]);
      } else if (!showUnidentified && page > 0) {
        pendingNavRef.current = "last";
        setPage(page - 1);
      }
    }
  }, [selectedPhoto, showUnidentified, unidentifiedPhotos, photos, page, totalPages]);

  // Keyboard nav for lightbox
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (!selectedPhoto) return;
      if (e.key === "Escape") window.history.back();
      if (e.key === "ArrowRight") navigateLightbox("next");
      if (e.key === "ArrowLeft") navigateLightbox("prev");
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedPhoto, navigateLightbox]);

  if (loading) {
    return (
      <>
        <Header />
        <main className="min-h-screen flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </main>
      </>
    );
  }

  if (!event) {
    return (
      <>
        <Header />
        <main className="min-h-screen flex items-center justify-center">
          <div className="text-center">
            <p className="text-muted text-lg mb-4">Evento não encontrado.</p>
            <Link
              href="/eventos"
              className="text-primary hover:text-primary-light transition-colors"
            >
              Ver todos os eventos
            </Link>
          </div>
        </main>
      </>
    );
  }

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header />
      <div className="pt-28 pb-24">
        <div className="max-w-7xl mx-auto px-6">
          {/* Back */}
          <Link
            href="/eventos"
            className="flex items-center gap-2 text-sm text-muted hover:text-foreground transition-colors mb-8"
          >
            <ArrowLeft className="w-4 h-4" />
            Todos os eventos
          </Link>

          {/* Event header */}
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 mb-10">
            <div>
              <h1 className="text-3xl md:text-4xl font-bold mb-3">
                {event.title}
              </h1>
              <div className="space-y-1.5 text-sm text-muted">
                {event.location && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 shrink-0" />
                    {event.location}
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-4">
                  {photographer && (
                    <span className="flex items-center gap-1.5">
                      <User className="w-4 h-4" />
                      {photographer.business_name || photographer.full_name}
                    </span>
                  )}
                  {(event.city || event.state) && (
                    <span className="flex items-center gap-1.5">
                      <MapPin className="w-4 h-4" />
                      {event.city}{event.city && event.state && " - "}{event.state}
                    </span>
                  )}
                  {event.event_date && (
                    <span className="flex items-center gap-1.5">
                      <CalendarDays className="w-4 h-4" />
                      {new Date(event.event_date + "T00:00:00").toLocaleDateString("pt-BR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      {event.event_date_end && ` a ${new Date(event.event_date_end + "T00:00:00").toLocaleDateString("pt-BR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}`}
                    </span>
                  )}
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4" />
                    {totalPhotos} fotos
                  </span>
                  {totalVideos > 0 && (
                    <span className="flex items-center gap-1.5">
                      <Film className="w-4 h-4" />
                      {totalVideos} {totalVideos === 1 ? "vídeo" : "vídeos"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {!isScheduled && (
              <Link
                href={`/buscar?evento=${event.id}`}
                className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-6 py-3 rounded-xl font-medium transition-colors glow-green hover:scale-105 whitespace-nowrap w-fit"
              >
                <ScanFace className="w-5 h-5" />
                Encontrar minhas fotos
              </Link>
            )}
          </div>

          {/* Countdown for scheduled events */}
          {isScheduled && event.scheduled_at && (
            <EventCountdown
              scheduledAt={event.scheduled_at}
              onExpired={() => window.location.reload()}
            />
          )}

          {/* Filter tabs */}
          {!isScheduled && (<><div className="flex flex-col gap-2 mb-8">
            <div className="flex items-center gap-2 overflow-x-auto">
              <button
                onClick={() => { setShowUnidentified(false); setActiveGalleryTab("photos"); setPage(0); }}
                className={`flex items-center gap-2 text-sm px-5 py-2.5 rounded-xl font-medium transition-colors ${
                  activeGalleryTab === "photos"
                    ? "bg-primary text-white"
                    : "glass hover:bg-white/10 text-muted"
                }`}
              >
                <ImageIcon className="w-4 h-4" />
                Todas as fotos
                <span className={`text-xs px-1.5 py-0.5 rounded-full ${activeGalleryTab === "photos" ? "bg-white/20" : "bg-white/5"}`}>
                  {totalPhotos}
                </span>
              </button>
              <button
                onClick={() => { setActiveGalleryTab("unidentified"); loadUnidentifiedPhotos(); }}
                disabled={loadingUnidentified}
                className={`flex items-center gap-2 text-sm px-5 py-2.5 rounded-xl font-medium transition-colors ${
                  activeGalleryTab === "unidentified"
                    ? "bg-primary text-white"
                    : "glass hover:bg-white/10 text-muted"
                }`}
              >
                {loadingUnidentified ? (
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ScanFace className="w-4 h-4" />
                )}
                Sem rosto identificado
                {unidentifiedPhotos.length > 0 && (
                  <span className={`text-xs px-1.5 py-0.5 rounded-full ${activeGalleryTab === "unidentified" ? "bg-white/20" : "bg-white/5"}`}>
                    {unidentifiedPhotos.length}
                  </span>
                )}
              </button>
            </div>
            {totalVideos > 0 && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { setActiveGalleryTab("videos"); setShowUnidentified(false); }}
                  className={`flex items-center gap-2 text-sm px-5 py-2.5 rounded-xl font-medium transition-colors ${
                    activeGalleryTab === "videos"
                      ? "bg-primary text-white"
                      : "glass hover:bg-white/10 text-muted"
                  }`}
                >
                  <Film className="w-4 h-4" />
                  Vídeos
                  <span className={`text-xs px-1.5 py-0.5 rounded-full ${activeGalleryTab === "videos" ? "bg-white/20" : "bg-white/5"}`}>
                    {totalVideos}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Tab content */}
          {activeGalleryTab === "unidentified" ? (
            unidentifiedPhotos.length === 0 ? (
              <div className="glass rounded-2xl p-10 text-center">
                <ImageIcon className="w-12 h-12 text-muted/30 mx-auto mb-4" />
                <p className="text-muted text-sm">Todas as fotos deste evento possuem rostos identificados.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {unidentifiedPhotos.map((photo) => {
                  const displayPath = photo.watermark_path || photo.storage_path;
                  const url = getPhotoUrl(displayPath);

                  return (
                    <div
                      key={photo.id}
                      className="group glass rounded-2xl overflow-hidden hover:-translate-y-1 transition-all"
                    >
                      <div
                        className="aspect-[3/4] overflow-hidden relative cursor-pointer"
                        onClick={() => openPhoto(photo)}
                      >
                        <img
                          src={url}
                          alt=""
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity md:flex hidden">
                          <ZoomIn className="w-6 h-6 text-white" />
                        </div>
                      </div>
                      <div className="p-3">
                        {photographerNames.size > 1 && photo.photographer_id && (
                          <p className="text-[10px] text-muted mb-1 truncate">
                            Foto por {photographerNames.get(photo.photographer_id) || "Fotógrafo"}
                          </p>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold">
                            {formatPrice(photo.price_cents)}
                          </span>
                          {isInCart(photo.id) ? (
                            <span className="flex items-center gap-1 text-[11px] text-primary bg-primary/10 px-2.5 py-1 rounded-full">
                              <Check className="w-3 h-3" />
                              No carrinho
                            </span>
                          ) : (
                            <button
                              onClick={() => {
                                const photogId = photo.photographer_id || event!.photographer_id;
                                const photogName = (photo.photographer_id && photographerNames.get(photo.photographer_id))
                                  || photographer?.business_name || photographer?.full_name || "";
                                addItem({
                                  photo_id: photo.id,
                                  event_id: event!.id,
                                  event_title: event!.title,
                                  photographer_name: photogName,
                                  photographer_id: photogId,
                                  price_cents: photo.price_cents,
                                  watermark_url: url,
                                });
                              }}
                              className="flex items-center gap-1 text-[11px] text-foreground bg-white/10 hover:bg-primary hover:text-white px-2.5 py-1 rounded-full transition-colors"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              Adicionar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : activeGalleryTab === "videos" ? (
            /* Videos grid */
            videos.length === 0 ? (
              <div className="glass rounded-2xl p-10 text-center">
                <Film className="w-12 h-12 text-muted/30 mx-auto mb-4" />
                <p className="text-muted text-sm">Nenhum vídeo disponível neste evento.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {videos.map((video) => {
                  const thumbUrl = video.thumbnail_path ? getPhotoUrl(video.thumbnail_path) : "";
                  const inCart = isInCart(video.id);

                  return (
                    <div
                      key={video.id}
                      className="group glass rounded-2xl overflow-hidden hover:-translate-y-1 transition-all"
                    >
                      <div
                        className="aspect-video overflow-hidden relative cursor-pointer"
                        onClick={() => setPlayingVideo(video)}
                      >
                        {thumbUrl && (
                          <img
                            src={thumbUrl}
                            alt=""
                            className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                          />
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/40 transition-colors">
                          <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center group-hover:scale-110 transition-transform">
                            <Play className="w-6 h-6 text-white ml-0.5" />
                          </div>
                        </div>
                        {video.duration_ms && (
                          <span className="absolute bottom-2 right-2 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                            {formatDuration(video.duration_ms)}
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        {photographerNames.size > 1 && video.photographer_id && (
                          <p className="text-[10px] text-muted mb-1 truncate">
                            Vídeo por {photographerNames.get(video.photographer_id) || "Fotógrafo"}
                          </p>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold">
                            {formatPrice(video.price_cents)}
                          </span>
                          {inCart ? (
                            <span className="flex items-center gap-1 text-[11px] text-primary bg-primary/10 px-2.5 py-1 rounded-full">
                              <Check className="w-3 h-3" />
                              No carrinho
                            </span>
                          ) : (
                            <button
                              onClick={() => {
                                const photogId = video.photographer_id || event!.photographer_id;
                                const photogName = (video.photographer_id && photographerNames.get(video.photographer_id))
                                  || photographer?.business_name || photographer?.full_name || "";
                                addItem({
                                  photo_id: video.id,
                                  event_id: event!.id,
                                  event_title: event!.title,
                                  photographer_name: photogName,
                                  photographer_id: photogId,
                                  price_cents: video.price_cents,
                                  watermark_url: thumbUrl,
                                  is_video: true,
                                });
                              }}
                              className="flex items-center gap-1 text-[11px] text-foreground bg-white/10 hover:bg-primary hover:text-white px-2.5 py-1 rounded-full transition-colors"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              Adicionar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : /* Photos grid */
          photos.length === 0 ? (
            <div className="glass rounded-2xl p-10 text-center">
              <ImageIcon className="w-12 h-12 text-muted/30 mx-auto mb-4" />
              <p className="text-muted mb-1">As fotos deste evento estão sendo processadas.</p>
              <p className="text-muted text-sm">Volte em breve para conferir!</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {photos.map((photo) => {
                  const displayPath = photo.watermark_path || photo.storage_path;
                  const url = getPhotoUrl(displayPath);

                  return (
                    <div
                      key={photo.id}
                      className="group glass rounded-2xl overflow-hidden hover:-translate-y-1 transition-all"
                    >
                      <div
                        className="aspect-[3/4] overflow-hidden relative cursor-pointer"
                        onClick={() => openPhoto(photo)}
                      >
                        <img
                          src={url}
                          alt=""
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity md:flex hidden">
                          <ZoomIn className="w-6 h-6 text-white" />
                        </div>
                      </div>
                      <div className="p-3">
                        {photographerNames.size > 1 && photo.photographer_id && (
                          <p className="text-[10px] text-muted mb-1 truncate">
                            Foto por {photographerNames.get(photo.photographer_id) || "Fotógrafo"}
                          </p>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold">
                            {formatPrice(photo.price_cents)}
                          </span>
                          {isInCart(photo.id) ? (
                            <span className="flex items-center gap-1 text-[11px] text-primary bg-primary/10 px-2.5 py-1 rounded-full">
                              <Check className="w-3 h-3" />
                              No carrinho
                            </span>
                          ) : (
                            <button
                              onClick={() => {
                                const photogId = photo.photographer_id || event!.photographer_id;
                                const photogName = (photo.photographer_id && photographerNames.get(photo.photographer_id))
                                  || photographer?.business_name || photographer?.full_name || "";
                                addItem({
                                  photo_id: photo.id,
                                  event_id: event!.id,
                                  event_title: event!.title,
                                  photographer_name: photogName,
                                  photographer_id: photogId,
                                  price_cents: photo.price_cents,
                                  watermark_url: url,
                                });
                              }}
                              className="flex items-center gap-1 text-[11px] text-foreground bg-white/10 hover:bg-primary hover:text-white px-2.5 py-1 rounded-full transition-colors"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              Adicionar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-1.5 sm:gap-2 mt-10 px-2">
                  <button
                    onClick={() => {
                      setPage((p) => Math.max(0, p - 1));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    disabled={page === 0}
                    className="flex items-center gap-1 px-2.5 sm:px-4 py-2 rounded-xl text-sm glass hover:bg-white/10 transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">Anterior</span>
                  </button>

                  <div className="flex items-center gap-1 overflow-x-auto">
                    {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                      let pageNum: number;
                      if (totalPages <= 5) {
                        pageNum = i;
                      } else if (page < 2) {
                        pageNum = i;
                      } else if (page > totalPages - 3) {
                        pageNum = totalPages - 5 + i;
                      } else {
                        pageNum = page - 2 + i;
                      }

                      return (
                        <button
                          key={pageNum}
                          onClick={() => {
                            setPage(pageNum);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl text-sm font-medium transition-colors shrink-0 ${
                            pageNum === page
                              ? "bg-primary text-white"
                              : "glass hover:bg-white/10 text-muted"
                          }`}
                        >
                          {pageNum + 1}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => {
                      setPage((p) => Math.min(totalPages - 1, p + 1));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    disabled={page >= totalPages - 1}
                    className="flex items-center gap-1 px-2.5 sm:px-4 py-2 rounded-xl text-sm glass hover:bg-white/10 transition-colors disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                  >
                    <span className="hidden sm:inline">Próximo</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}
          </>)}

        </div>
      </div>

      {/* Lightbox */}
      {selectedPhoto && (() => {
        const currentList = showUnidentified ? unidentifiedPhotos : photos;
        const currentIdx = currentList.findIndex((p) => p.id === selectedPhoto.id);
        const photoUrl = getPhotoUrl(selectedPhoto.watermark_path || selectedPhoto.storage_path);
        const hasPrev = currentIdx > 0 || (!showUnidentified && page > 0);
        const hasNext = currentIdx < currentList.length - 1 || (!showUnidentified && page < totalPages - 1);

        return (
          <div
            className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => window.history.back()}
          >
            <button
              onClick={(e) => { e.stopPropagation(); window.history.back(); }}
              className="absolute top-4 right-4 p-2 text-white/70 hover:text-white transition-colors z-10"
            >
              <X className="w-6 h-6" />
            </button>

            {/* Prev arrow */}
            {hasPrev && (
              <button
                onClick={(e) => { e.stopPropagation(); navigateLightbox("prev"); }}
                className="absolute left-2 md:left-4 top-[38%] -translate-y-1/2 p-2 md:p-3 rounded-full bg-black/50 text-white/70 hover:text-white hover:bg-black/70 transition-all z-10"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            {/* Next arrow */}
            {hasNext && (
              <button
                onClick={(e) => { e.stopPropagation(); navigateLightbox("next"); }}
                className="absolute right-2 md:right-4 top-[38%] -translate-y-1/2 p-2 md:p-3 rounded-full bg-black/50 text-white/70 hover:text-white hover:bg-black/70 transition-all z-10"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}

            <div
              className="relative max-w-2xl w-full"
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => {
                touchStartX.current = e.touches[0].clientX;
                touchStartY.current = e.touches[0].clientY;
              }}
              onTouchEnd={(e) => {
                const dx = e.changedTouches[0].clientX - touchStartX.current;
                const dy = e.changedTouches[0].clientY - touchStartY.current;
                if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
                  if (dx < 0) navigateLightbox("next");
                  else navigateLightbox("prev");
                }
              }}
            >
              <img
                src={photoUrl}
                alt=""
                className="w-full max-h-[80vh] object-contain rounded-xl"
              />
              {(() => {
                const displayName = (selectedPhoto.photographer_id && photographerNames.get(selectedPhoto.photographer_id))
                  || photographer?.business_name || photographer?.full_name || null;
                return displayName ? (
                  <p className="text-xs text-muted mt-2 px-1">Foto por <span className="text-foreground font-medium">{displayName}</span> — Após a compra, você terá acesso à imagem em alta resolução.</p>
                ) : null;
              })()}

              {/* Info bar */}
              <div className="mt-2 flex items-center justify-between glass rounded-xl p-3">
                <p className="text-sm font-semibold">
                  {formatPrice(selectedPhoto.price_cents)}
                </p>
                {isInCart(selectedPhoto.id) ? (
                  <span className="flex items-center gap-1.5 text-sm text-primary bg-primary/10 px-4 py-2 rounded-xl">
                    <Check className="w-4 h-4" />
                    No carrinho
                  </span>
                ) : (
                  <button
                    onClick={() => {
                      const photoPhotogId = selectedPhoto.photographer_id || event.photographer_id;
                      const photoPhotogName = (selectedPhoto.photographer_id && photographerNames.get(selectedPhoto.photographer_id))
                        || photographer?.business_name || photographer?.full_name || "";
                      addItem({
                        photo_id: selectedPhoto.id,
                        event_id: event.id,
                        event_title: event.title,
                        photographer_name: photoPhotogName,
                        photographer_id: photoPhotogId,
                        price_cents: selectedPhoto.price_cents,
                        watermark_url: photoUrl,
                      });
                    }}
                    className="flex items-center gap-1.5 text-sm bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-xl transition-colors"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    Adicionar
                  </button>
                )}
              </div>

              {/* Pagination indicator */}
              <div className="flex items-center justify-center gap-3 mt-2 text-xs text-muted">
                <span>{showUnidentified
                  ? `${currentIdx + 1} de ${currentList.length}`
                  : `${page * PHOTOS_PER_PAGE + currentIdx + 1} de ${totalPhotos}`
                }</span>
                {!showUnidentified && totalPages > 1 && (
                  <span className="flex items-center gap-1.5">
                    <span className="text-muted/50">·</span>
                    <button
                      disabled={page === 0}
                      onClick={() => { pendingNavRef.current = "last"; setPage(page - 1); }}
                      className="text-muted hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span>Pág {page + 1}/{totalPages}</span>
                    <button
                      disabled={page >= totalPages - 1}
                      onClick={() => { pendingNavRef.current = "first"; setPage(page + 1); }}
                      className="text-muted hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </span>
                )}
              </div>

            </div>
          </div>
        );
      })()}

      {/* Video player modal with navigation */}
      {playingVideo && (() => {
        const videoIdx = videos.findIndex((v) => v.id === playingVideo.id);
        const hasPrevVideo = videoIdx > 0;
        const hasNextVideo = videoIdx < videos.length - 1;
        const goVideo = (dir: "prev" | "next") => {
          const next = dir === "prev" ? videos[videoIdx - 1] : videos[videoIdx + 1];
          if (next) setPlayingVideo(next);
        };

        return (
          <div
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center"
            onClick={() => setPlayingVideo(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" && hasPrevVideo) goVideo("prev");
              if (e.key === "ArrowRight" && hasNextVideo) goVideo("next");
              if (e.key === "Escape") setPlayingVideo(null);
            }}
            tabIndex={0}
            ref={(el) => el?.focus()}
          >
            <button
              onClick={() => setPlayingVideo(null)}
              className="absolute top-4 right-4 z-10 text-white/60 hover:text-white transition-colors"
            >
              <X className="w-8 h-8" />
            </button>

            {/* Prev arrow */}
            {hasPrevVideo && (
              <button
                onClick={(e) => { e.stopPropagation(); goVideo("prev"); }}
                className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-10 p-2 sm:p-3 rounded-full bg-black/50 hover:bg-black/70 text-white/70 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
            )}

            {/* Next arrow */}
            {hasNextVideo && (
              <button
                onClick={(e) => { e.stopPropagation(); goVideo("next"); }}
                className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-10 p-2 sm:p-3 rounded-full bg-black/50 hover:bg-black/70 text-white/70 hover:text-white transition-colors"
              >
                <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
            )}

            <div
              className="w-full max-w-4xl mx-12 sm:mx-16"
              onClick={(e) => e.stopPropagation()}
            >
              <video
                key={playingVideo.id}
                src={playingVideo.watermark_path ? getPhotoUrl(playingVideo.watermark_path) : ""}
                poster={playingVideo.thumbnail_path ? getPhotoUrl(playingVideo.thumbnail_path) : ""}
                controls
                autoPlay
                className="w-full max-h-[80vh] rounded-xl"
              />
              <div className="flex items-center justify-between mt-4">
                <div className="flex items-center gap-3">
                  <span className="text-white font-semibold text-lg">
                    {formatPrice(playingVideo.price_cents)}
                  </span>
                  <span className="text-white/40 text-xs">
                    {videoIdx + 1} / {videos.length}
                  </span>
                </div>
                {!isInCart(playingVideo.id) ? (
                  <button
                    onClick={() => {
                      const photogId = playingVideo.photographer_id || event!.photographer_id;
                      const photogName = (playingVideo.photographer_id && photographerNames.get(playingVideo.photographer_id))
                        || photographer?.business_name || photographer?.full_name || "";
                      addItem({
                        photo_id: playingVideo.id,
                        event_id: event!.id,
                        event_title: event!.title,
                        photographer_name: photogName,
                        photographer_id: photogId,
                        price_cents: playingVideo.price_cents,
                        watermark_url: playingVideo.thumbnail_path ? getPhotoUrl(playingVideo.thumbnail_path) : "",
                        is_video: true,
                      });
                    }}
                    className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-colors"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    Adicionar ao carrinho
                  </button>
                ) : (
                  <span className="flex items-center gap-2 text-sm text-primary bg-primary/10 px-4 py-2 rounded-xl">
                    <Check className="w-4 h-4" />
                    No carrinho
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <Footer />
    </div>
  );
}
